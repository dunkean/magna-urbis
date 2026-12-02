/**
 * Bakes ground tiles on the GPU straight into the live ground pages (groundLayer.ts), with the same addresses, gutters
 * and planes as the material layout (glsl/planes.glsl). A family is a pass graph (assemble.ts): its world passes draw
 * once per bake context into world textures; per tile, each intermediate pass draws its named outputs into pooled
 * scratch targets of the tile's size and the final pass draws the three planes into the page layers
 * (framebufferTextureLayer, MRT). Every program of a family compiles and links asynchronously
 * (KHR_parallel_shader_compile); the family bakes only once all of them are ready, the layer drawing its stand-ins
 * meanwhile. A tile pass may be skipped by its rule (GroundPass.skip). Every pass draw is timed on the GPU
 * (EXT_disjoint_timer_query_webgl2; work slices run outside the compositor's frame query): results arrive frames later
 * as `ground-bake:pass` and `ground-bake:tile` marks and drive the per-slice tile count; without the extension the
 * count is conservative.
 * Nothing is read back here (the ground layer reads one root plane per revision for the miniature).
 */
import { assembleFamily, outputSampler, type AssembledPass, type GroundFamily, type GroundOutput, type GroundTargetFormat } from './assemble';
import { GroundInputs } from './inputs';
import type { AnyGroundBakeContext, AnyGroundModule, GroundUniformValue } from './module';

const VERTEX = '#version 300 es\nvoid main() {\n  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);\n  gl_Position = vec4(c * 2.0 - 1.0, 0.0, 1.0);\n}\n';

/** GPU milliseconds a work slice may spend on bakes, moving and at rest, and the tile caps. */
const MOVING_MS = 4;
const REST_MS = 10;
const MOVING_CAP = 6;
const REST_CAP = 16;
/** Tiles per slice before any timing arrives, or without the timer extension. */
const MOVING_TILES = 2;
const REST_TILES = 4;

/** Where a tile lands: three layers of a ground page, plane p at `layer + p * stride`. */
export interface BakeTarget {
  page: WebGLTexture;
  layer: number;
  stride: number;
}

/** A tile on its tier's pixel grid: origin pixel (x * pixels - gutter, y * pixels - gutter) at level `level`. */
export interface BakeAddress {
  level: number;
  x: number;
  y: number;
  pixels: number;
  gutter: number;
}

interface ActiveUniform {
  location: WebGLUniformLocation;
  type: number;
  size: number;
}

interface PassProgram {
  pass: AssembledPass;
  handle: WebGLProgram;
  unchecked?: { vertex: WebGLShader; fragment: WebGLShader };
  failed?: boolean;
  uniforms: Map<string, ActiveUniform>;
  /** GroundInputs.revision whose values this program holds. */
  bound: number;
  /** Drawn once against its real target formats (`warm`). */
  warmed?: boolean;
}

interface FamilyPrograms {
  family: GroundFamily;
  passes: PassProgram[];
  modules: readonly AnyGroundModule[];
  state: 'compiling' | 'ready' | 'failed';
  /** World outputs by sampler name and their rectangle uniforms, baked for `worldRevision` (GroundInputs.revision). */
  world: Map<string, WebGLTexture>;
  worldUniforms: Record<string, GroundUniformValue>;
  worldRevision: number;
}

/** Texel range of a world output side: large worlds get coarser texels, small ones keep a usable grid. */
const WORLD_MIN_SIDE = 256;
const WORLD_MAX_SIDE = 2048;

interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

export type BakeReadiness = 'ready' | 'compiling' | 'failed';

/** GPU time of one tile's pass draws as their results arrive; pending -1: dropped (disjoint). */
interface TimedTile {
  level: number;
  x: number;
  y: number;
  ms: number;
  pending: number;
}

export class GroundBaker {
  private readonly inputs: GroundInputs;
  private readonly families = new Map<string, FamilyPrograms>();
  private readonly parallel: { COMPLETION_STATUS_KHR: number } | null;
  private readonly timer: TimerExtension | null;
  private framebuffer?: WebGLFramebuffer;
  /** Tile intermediates by sampler name, `poolSide` texels a side. */
  private readonly pool = new Map<string, { texture: WebGLTexture; format: GroundTargetFormat }>();
  private poolSide = 0;
  /** Programs hold uniforms bound for one (inputs revision, world bake) pair, counted here. */
  private bindings = 0;
  private bound?: { inputs: number; world: number };
  /** Timed pass draws in submission order; `tile` collects a tile's passes into one total. */
  private readonly queries: { query: WebGLQuery; family: string; pass: string; tile?: TimedTile }[] = [];
  /** The tile whose passes the next draws time. */
  private timing?: TimedTile;
  /** GPU milliseconds per tile, all its passes (moving average); undefined until a tile's results arrive. */
  private tileMs?: number;

  /** Created before a context loss: every GL object it holds is dead. */
  get lost(): boolean {
    return this.generation !== contextGeneration(this.gl);
  }
  private readonly generation: number;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.generation = contextGeneration(gl);
    this.inputs = new GroundInputs(gl);
    this.parallel = gl.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  }

  /** Uploads what changed and advances the programs; never waits for the driver when the parallel extension exists. */
  prepare(context: AnyGroundBakeContext, family: GroundFamily): BakeReadiness {
    const state = this.link(family),
      programs = this.families.get(family.name)!;
    if (state !== 'ready') return state;
    // Module textures still being fetched: the family is not ready yet, its stand-ins show.
    if (!this.inputs.update(this.view(context, family), programs.modules)) return 'compiling';
    if (programs.worldRevision !== this.inputs.revision) this.bakeWorld(this.view(context, family), programs);
    return programs.state;
  }

  /** The context as the family's modules see it (GroundFamily.context), the same object for the same context. */
  private readonly views = new WeakMap<AnyGroundBakeContext, AnyGroundBakeContext>();
  private view(context: AnyGroundBakeContext, family: GroundFamily): AnyGroundBakeContext {
    if (!family.context) return context;
    let view = this.views.get(context);
    if (!view) this.views.set(context, (view = family.context(context)));
    return view;
  }

  /** Starts the family's programs (no context needed) and reports whether they have all linked. */
  link(family: GroundFamily): BakeReadiness {
    const programs = this.programs(family);
    if (programs.state === 'compiling') {
      const states = programs.passes.map(p => this.settle(p));
      programs.state = states.includes('failed') ? 'failed' : states.every(state => state === 'done') ? 'ready' : 'compiling';
    }
    return programs.state;
  }

  /**
   * ANGLE D3D11 and the driver finish a program's pixel shader at its first draw, not at link: up to 1.6 s per pass on
   * a cold cache (land-ground, land-cover; measured with a first-draw probe), serialised in the GPU process. One linked
   * pass per call is drawn once against 1x1 targets of its real output formats, as a strip whose vertices 4..6 lie
   * above the clip volume: the pipeline is completed and no fragment runs. True once every pass is warm.
   */
  warm(family: GroundFamily): boolean {
    const programs = this.families.get(family.name);
    if (programs?.state !== 'ready') return false;
    const program = programs.passes.find(p => !p.warmed);
    if (!program) return true;
    const started = performance.now();
    const targets = (program.pass.final ? (['rgba8', 'rgba8', 'rgba8'] as const) : program.pass.outputs.map(o => o.format)).map(format => ({ texture: this.warmTarget(format), layer: -1 }));
    this.draw(programs, program, targets, 1, 1, [0, 0], 4, 3);
    this.unbind();
    program.warmed = true;
    performance.mark('ground-bake:warm', { detail: { family: family.name, pass: program.pass.pass, cpuMs: performance.now() - started } });
    return programs.passes.every(p => p.warmed);
  }

  /** Tiles the next slice may bake. */
  tilesAllowed(moving: boolean): number {
    this.poll();
    if (this.tileMs === undefined) return moving ? MOVING_TILES : REST_TILES;
    return Math.max(1, Math.min(moving ? MOVING_CAP : REST_CAP, Math.floor((moving ? MOVING_MS : REST_MS) / this.tileMs)));
  }

  /** Starts a batch of bakes in a work slice; `end` leaves the GL state clean for the compositor. */
  begin(): void {
    this.poll();
  }

  end(): void {
    this.unbind();
  }

  /** Leaves no framebuffer or bake texture bound for the compositor. */
  private unbind(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (let unit = 0; unit < 16; unit++) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Bakes one tile of a ready family into the page layers. */
  bake(context: AnyGroundBakeContext, family: GroundFamily, target: BakeTarget, address: BakeAddress): void {
    const programs = this.families.get(family.name);
    if (programs?.state !== 'ready') throw new Error(`Ground family '${family.name}' is not ready`);
    const side = address.pixels + 2 * address.gutter;
    const metres = Math.fround(context.source.height.width / (2 ** address.level * address.pixels));
    const pixel = [address.x * address.pixels - address.gutter, address.y * address.pixels - address.gutter] as const;
    this.timing = this.timer ? { level: address.level, x: address.x, y: address.y, ms: 0, pending: 0 } : undefined;
    for (const program of programs.passes) {
      if (program.pass.kind !== 'tile') continue;
      const targets = program.pass.final ? [0, 1, 2].map(plane => ({ texture: target.page, layer: target.layer + plane * target.stride })) : program.pass.outputs.map(output => ({ texture: this.intermediate(output, side), layer: -1 }));
      // A skipped pass still leaves allocated targets behind for its readers' samplers.
      if (programs.family.passes[program.pass.index].skip?.(this.view(context, family), metres)) continue;
      this.draw(programs, program, targets, side, metres, pixel);
    }
    this.timing = undefined;
  }

  /** One full-target draw of a pass into its attachments (layer -1: a 2D texture). */
  private draw(programs: FamilyPrograms, program: PassProgram, targets: readonly { texture: WebGLTexture; layer: number }[], side: number, metres: number, pixel: readonly [number, number], first = 0, count = 4): void {
    const gl = this.gl;
    this.framebuffer ??= gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true);
    gl.bindVertexArray(null);
    const attachments: number[] = [];
    for (const [i, { texture, layer }] of targets.entries()) {
      if (layer < 0) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
      else gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, texture, 0, layer);
      attachments.push(gl.COLOR_ATTACHMENT0 + i);
    }
    gl.drawBuffers(attachments);
    gl.viewport(0, 0, side, side);
    gl.useProgram(program.handle);
    const binding = this.bindingOf(programs);
    if (program.bound !== binding) {
      for (const [name, value] of Object.entries(this.inputs.uniforms())) this.uniform(program, name, value);
      for (const [name, value] of Object.entries(programs.worldUniforms)) this.uniform(program, name, value);
      program.pass.samplers.forEach((name, unit) => {
        const sampler = program.uniforms.get(name);
        if (sampler) gl.uniform1i(sampler.location, unit);
      });
      program.bound = binding;
    }
    this.uniform(program, 'uBakeMetres', metres);
    const at = program.uniforms.get('uBakePixel');
    if (at) gl.uniform2i(at.location, pixel[0], pixel[1]);
    program.pass.samplers.forEach((name, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      // A sampler the compiler dropped gets nothing: it may name a target this very draw writes.
      gl.bindTexture(gl.TEXTURE_2D, program.uniforms.has(name) ? (programs.world.get(name) ?? this.pool.get(name)?.texture ?? this.inputs.texture(name) ?? null) : null);
    });
    const query = this.timer ? gl.createQuery() : null;
    if (query) gl.beginQuery(this.timer!.TIME_ELAPSED_EXT, query);
    gl.drawArrays(gl.TRIANGLE_STRIP, first, count);
    if (query) {
      gl.endQuery(this.timer!.TIME_ELAPSED_EXT);
      if (this.timing) this.timing.pending++;
      this.queries.push({ query, family: programs.family.name, pass: program.pass.pass, tile: this.timing });
    }
    // Detach so no target stays attached while the compositor or a later pass samples it.
    for (let i = 0; i < targets.length; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, null, 0);
  }

  private bindingOf(programs: FamilyPrograms): number {
    if (this.bound?.inputs !== this.inputs.revision || this.bound.world !== programs.worldRevision) {
      this.bound = { inputs: this.inputs.revision, world: programs.worldRevision };
      this.bindings++;
    }
    return this.bindings;
  }

  /** Draws the family's world passes over the height rectangle, once per bake context, in pass order. */
  private bakeWorld(context: AnyGroundBakeContext, programs: FamilyPrograms): void {
    const gl = this.gl,
      { x, y, width, n } = context.source.height;
    for (const texture of programs.world.values()) gl.deleteTexture(texture);
    programs.world.clear();
    programs.worldUniforms = {};
    let written = 0;
    for (const program of programs.passes) {
      if (program.pass.kind !== 'world') continue;
      const declared = programs.family.passes[program.pass.index];
      const side = Math.max(WORLD_MIN_SIDE, Math.min(declared.maxSide ?? WORLD_MAX_SIDE, Math.ceil(width / (declared.metres ?? width / n))));
      const rect = [Math.fround(x), Math.fround(y), Math.fround(width), 0];
      programs.worldUniforms[`u${declared.name[0].toUpperCase()}${declared.name.slice(1)}Rect`] = rect;
      const targets = program.pass.outputs.map(output => {
        const texture = this.target(output.format, side, output.format !== 'rgba32ui');
        programs.world.set(outputSampler(output.name), texture);
        programs.worldUniforms[`${outputSampler(output.name)}Rect`] = rect;
        return { texture, layer: -1 };
      });
      // A distinct value per world pass: a later world pass re-binds to see the rectangles written before it.
      programs.worldRevision = -1 - written++;
      this.draw(programs, program, targets, side, Math.fround(width / side), [0, 0]);
    }
    programs.worldRevision = this.inputs.revision;
    if (written) this.unbind();
    if (written) performance.mark('ground-bake:world', { detail: { family: programs.family.name, outputs: programs.world.size } });
  }

  /** The 1x1 targets of the warm-up draws, deleted with the baker. */
  private readonly warmTargets: WebGLTexture[] = [];
  private warmTarget(format: GroundTargetFormat): WebGLTexture {
    const texture = this.target(format, 1);
    this.warmTargets.push(texture);
    return texture;
  }

  /** `linear`: world fields modules sample with texture() (half floats filter in core WebGL2). */
  private target(format: GroundTargetFormat, side: number, linear = false): WebGLTexture {
    const gl = this.gl,
      texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format === 'rgba8' ? gl.RGBA8 : format === 'rgba16f' ? gl.RGBA16F : gl.RGBA32UI, side, side);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return texture;
  }

  /** The pooled scratch target of a tile output, sized to the largest tile side seen. */
  private intermediate(output: GroundOutput, side: number): WebGLTexture {
    if (side > this.poolSide) {
      for (const { texture } of this.pool.values()) this.gl.deleteTexture(texture);
      this.pool.clear();
      this.poolSide = side;
    }
    const name = outputSampler(output.name);
    let held = this.pool.get(name);
    if (!held || held.format !== output.format) {
      if (held) this.gl.deleteTexture(held.texture);
      held = { texture: this.target(output.format, this.poolSide), format: output.format };
      this.pool.set(name, held);
    }
    return held.texture;
  }

  dispose(): void {
    const gl = this.gl;
    if (!gl.isContextLost()) {
      for (const { passes } of this.families.values()) for (const p of passes) if (!p.failed) gl.deleteProgram(p.handle);
      if (this.framebuffer) gl.deleteFramebuffer(this.framebuffer);
      for (const { texture } of this.pool.values()) gl.deleteTexture(texture);
      for (const texture of this.warmTargets) gl.deleteTexture(texture);
      for (const programs of this.families.values()) for (const texture of programs.world.values()) gl.deleteTexture(texture);
      for (const { query } of this.queries) gl.deleteQuery(query);
    }
    this.families.clear();
    this.pool.clear();
    this.inputs.dispose();
    this.queries.length = 0;
  }

  private programs(family: GroundFamily): FamilyPrograms {
    let programs = this.families.get(family.name);
    if (programs) return programs;
    const passes = assembleFamily(family).map(pass => this.start(pass));
    // Half-float targets need EXT_color_buffer_float; without it the family cannot bake and the map shows the error.
    const renderable = !passes.some(p => p.pass.outputs.some(o => o.format === 'rgba16f')) || !!this.gl.getExtension('EXT_color_buffer_float');
    programs = { family, passes, modules: [...new Set(passes.flatMap(p => p.pass.modules))], state: renderable ? 'compiling' : 'failed', world: new Map(), worldUniforms: {}, worldRevision: -1 };
    this.families.set(family.name, programs);
    return programs;
  }

  /** Compile and link started, nothing read back. */
  private start(pass: AssembledPass): PassProgram {
    const gl = this.gl;
    const vertex = gl.createShader(gl.VERTEX_SHADER)!,
      fragment = gl.createShader(gl.FRAGMENT_SHADER)!,
      handle = gl.createProgram()!;
    gl.shaderSource(vertex, VERTEX);
    gl.compileShader(vertex);
    gl.shaderSource(fragment, pass.source);
    gl.compileShader(fragment);
    gl.attachShader(handle, vertex);
    gl.attachShader(handle, fragment);
    gl.linkProgram(handle);
    performance.mark('ground-bake:program-start', { detail: { family: pass.family, pass: pass.pass, bytes: pass.strippedBytes } });
    return { pass, handle, unchecked: { vertex, fragment }, uniforms: new Map(), bound: -1 };
  }

  /** 'done' once linked and its uniforms read; 'pending' while the driver still works (parallel extension only). */
  private settle(program: PassProgram): 'done' | 'pending' | 'failed' {
    const gl = this.gl,
      held = program.unchecked;
    if (!held) return program.failed ? 'failed' : 'done';
    if (this.parallel && !gl.getProgramParameter(program.handle, this.parallel.COMPLETION_STATUS_KHR)) return 'pending';
    program.unchecked = undefined;
    const linked = !!gl.getProgramParameter(program.handle, gl.LINK_STATUS);
    const log = linked ? '' : gl.getShaderInfoLog(held.fragment) || gl.getProgramInfoLog(program.handle) || 'unknown';
    gl.deleteShader(held.vertex);
    gl.deleteShader(held.fragment);
    performance.mark('ground-bake:program-done', { detail: { family: program.pass.family, pass: program.pass.pass, linked } });
    if (!linked) {
      if (!gl.isContextLost()) console.warn(`Ground bake program ${program.pass.family}/${program.pass.pass} failed`, log);
      gl.deleteProgram(program.handle);
      program.failed = true;
      return 'failed';
    }
    const count = Number(gl.getProgramParameter(program.handle, gl.ACTIVE_UNIFORMS)) || 0;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program.handle, i);
      const location = info && gl.getUniformLocation(program.handle, info.name);
      if (info && location) program.uniforms.set(info.name.replace(/\[0\]$/, ''), { location, type: info.type, size: info.size });
    }
    return 'done';
  }

  /** Sets a uniform by its declared GLSL type; names the program does not use are skipped. */
  private uniform(program: PassProgram, name: string, value: GroundUniformValue): void {
    const active = program.uniforms.get(name);
    if (!active) return;
    const gl = this.gl,
      v = typeof value === 'number' ? [value] : [...value],
      at = active.location;
    switch (active.type) {
      case gl.FLOAT:
        return gl.uniform1fv(at, v);
      case gl.FLOAT_VEC2:
        return gl.uniform2fv(at, v);
      case gl.FLOAT_VEC3:
        return gl.uniform3fv(at, v);
      case gl.FLOAT_VEC4:
        return gl.uniform4fv(at, v);
      case gl.INT:
      case gl.BOOL:
        return gl.uniform1iv(at, v);
      case gl.INT_VEC2:
      case gl.BOOL_VEC2:
        return gl.uniform2iv(at, v);
      case gl.INT_VEC3:
      case gl.BOOL_VEC3:
        return gl.uniform3iv(at, v);
      case gl.INT_VEC4:
      case gl.BOOL_VEC4:
        return gl.uniform4iv(at, v);
      case gl.UNSIGNED_INT:
        return gl.uniform1uiv(at, v);
      case gl.UNSIGNED_INT_VEC4:
        return gl.uniform4uiv(at, v);
      case gl.FLOAT_MAT3:
        return gl.uniformMatrix3fv(at, false, v);
      case gl.FLOAT_MAT4:
        return gl.uniformMatrix4fv(at, false, v);
    }
  }

  /** Arrived pass timings become marks; a tile whose passes have all arrived feeds the per-tile average. A disjoint
   * period drops the results it spoiled. */
  private poll(): void {
    const gl = this.gl;
    if (!this.timer) return;
    const disjoint = !!gl.getParameter(this.timer.GPU_DISJOINT_EXT);
    while (this.queries.length && gl.getQueryParameter(this.queries[0].query, gl.QUERY_RESULT_AVAILABLE)) {
      const { query, family, pass, tile } = this.queries.shift()!;
      const ms = Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
      gl.deleteQuery(query);
      if (disjoint) {
        if (tile) tile.pending = -1;
        continue;
      }
      performance.mark('ground-bake:pass', { detail: { family, pass, ms, ...(tile && { level: tile.level, x: tile.x, y: tile.y }) } });
      if (!tile || tile.pending < 0) continue;
      tile.ms += ms;
      if (--tile.pending) continue;
      performance.mark('ground-bake:tile', { detail: { family, level: tile.level, x: tile.x, y: tile.y, ms: tile.ms } });
      this.tileMs = this.tileMs === undefined ? tile.ms : this.tileMs * 0.7 + tile.ms * 0.3;
    }
  }
}

/** Context losses seen per context, counted by `contextlost` on its canvas. */
const losses = new WeakMap<WebGL2RenderingContext, { count: number }>();
function contextGeneration(gl: WebGL2RenderingContext): number {
  let held = losses.get(gl);
  if (!held) {
    const counter = { count: 0 };
    losses.set(gl, (held = counter));
    (gl.canvas as HTMLCanvasElement | OffscreenCanvas).addEventListener('webglcontextlost', () => counter.count++);
  }
  return held.count;
}

/** One baker per context: its linked, warmed programs and world textures serve every ground layer made on it. A lost
 * context takes it along (WeakMap) and a restored one starts a new baker. */
const bakers = new WeakMap<WebGL2RenderingContext, GroundBaker>();
export function groundBaker(gl: WebGL2RenderingContext): GroundBaker {
  let baker = bakers.get(gl);
  if (!baker || baker.lost) bakers.set(gl, (baker = new GroundBaker(gl)));
  return baker;
}
