/**
 * Bakes world fields and ground tiles directly into WebGL2 textures. The assembled graph lets intermediate tile
 * outputs share same-format storage once their last reader has run. The final pass writes the live page's three planes.
 */
import { contextGeneration, gpuContext } from '../gpu/context';
import { GpuStageError } from '../gpu/submission';
import { checkedRun } from '../gpu/targets';
import { MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER } from '../live/contract';
import { assembleFamily, outputSampler, requiredGroundInputs, type AssembledPass, type GroundFamily, type GroundPass, type GroundTargetFormat } from './assemble';
import { GroundInputs } from './inputs';
import type { AnyGroundBakeContext, AnyGroundModule, GroundInput, GroundUniformValue } from './module';
import { acquireGroundPrograms, setGroundUniform, type GroundProgram, type GroundPrograms, type GroundSampler } from './programs';
import { scratchSlots, type ScratchSlot } from './scratch';
import { PageMips } from './pageMips';
import { checkBatch, GroundStorageError, type BakeTexture } from './storage';
import { BakeTargets, type ScratchTarget } from './targets';
import { GroundTimer, type GroundBakeDiagnostics } from './timing';

export { BAKE_VERTEX } from './programs';
export type { GroundBakeDiagnostics, GroundTiming } from './timing';

/** Work-slice GPU budgets and conservative counts until timing results are available. */
const MOVING_CAP = 6;
const REST_CAP = 16;
const MOVING_TILES = 2;
const REST_TILES = 4;
const INPUT_SLICE_MS = 2;

const ROOT_SIDE = MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER;
const PLANE_FORMATS = ['rgba8', 'rgba8', 'rgba8'] as const;
const ORIGIN = [0, 0] as const;
const WORLD_MIN_SIDE = 256;
const WORLD_MAX_SIDE = 2048;
const IDLE_RELEASE_MS = 30_000;

export interface BakeTarget {
  page: WebGLTexture;
  layer: number;
  stride: number;
  /** Mip levels of the page (pageMips.ts): the tile's lower levels are downsampled from its bake. One by default. */
  levels?: number;
}

export interface BakeAddress {
  level: number;
  x: number;
  y: number;
  pixels: number;
  gutter: number;
}

export type BakeReadiness = 'ready' | 'compiling' | 'failed';

interface PassProgram {
  pass: AssembledPass;
  linked: GroundProgram;
  skip?: GroundPass['skip'];
  formats: readonly GroundTargetFormat[];
  signature: string;
  samplers?: readonly GroundSampler[];
}

interface TileDraw {
  program: PassProgram;
  frame?: WebGLFramebuffer;
  reads: ReadonlyMap<string, WebGLTexture>;
}

interface TilePlan {
  epoch: number;
  draws: readonly TileDraw[];
  scratch: ReadonlySet<ScratchTarget>;
}

interface FamilyPrograms {
  family: GroundFamily;
  assembled: readonly AssembledPass[];
  started: PassProgram[];
  tiles: PassProgram[];
  world: PassProgram[];
  modules: readonly AnyGroundModule[];
  required: ReadonlySet<GroundInput>;
  scratch: ReadonlyMap<string, ScratchSlot>;
  plans: Map<number, Map<string, TilePlan>>;
  views: WeakMap<AnyGroundBakeContext, AnyGroundBakeContext>;
  state: BakeReadiness;
  worldLayout: string;
}

interface WorldFields {
  content: string;
  sides: readonly number[];
  storage: Map<string, BakeTexture>;
  frames: readonly WebGLFramebuffer[];
  uniforms: Record<string, GroundUniformValue>;
  used: number;
}

const NO_TEXTURES: ReadonlyMap<string, WebGLTexture> = new Map();

export class GroundBaker {
  private readonly inputs: GroundInputs;
  private readonly programCache: GroundPrograms;
  private readonly targets: BakeTargets;
  private readonly timer: GroundTimer;
  private readonly families = new Map<GroundFamily, FamilyPrograms>();
  private readonly worlds = new Map<string, WorldFields>();
  private readonly identities = new WeakMap<object, number>();
  private nextIdentity = 0;
  private readonly generation: number;
  private disposed = false;
  private binding: object = {};
  private prepared?: { context: AnyGroundBakeContext; view: AnyGroundBakeContext; programs: FamilyPrograms };
  /** The crown-free bake of the prepared revision (`modelledTrees`): only the module uniforms that differ, set over the
   * prepared ones per draw, so both crown modes bake from one preparation. A second preparation re-uploaded the inputs
   * and lost a slice whenever a frame's tiles mixed the two modes. */
  private crownFree?: { source: AnyGroundBakeContext; base: object; view: AnyGroundBakeContext; binding: object; values: Record<string, GroundUniformValue> };
  private submitted = 0;
  private readonly boundTextures: (WebGLTexture | null | undefined)[] = [];
  private mips?: PageMips;
  private nextReclaim = 0;
  private budget = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    diagnostics?: GroundBakeDiagnostics,
  ) {
    this.generation = contextGeneration(gl);
    this.programCache = acquireGroundPrograms(gl, this.generation);
    this.inputs = new GroundInputs(gl);
    this.targets = new BakeTargets(gl);
    this.timer = new GroundTimer(gl, diagnostics);
    gl.canvas?.addEventListener?.('webglcontextlost', this.onLoss);
  }

  private readonly onLoss = (): void => this.dispose();

  get lost(): boolean {
    return this.disposed || this.gl.isContextLost() || this.generation !== contextGeneration(this.gl);
  }

  /** Compare before and after a work slice to distinguish driver submission from CPU work and polling. */
  get submissionCount(): number {
    return this.submitted + this.inputs.submissionCount + this.targets.submissionCount;
  }

  prepare(context: AnyGroundBakeContext, family: GroundFamily, deadline = performance.now() + INPUT_SLICE_MS): BakeReadiness {
    const state = this.link(family);
    if (state !== 'ready') return state;
    const programs = this.families.get(family)!;
    const now = performance.now();
    this.reclaim(programs, now);
    const current = this.prepared;
    if (current?.context === context && current.programs === programs) {
      this.inputs.update(current.view, programs.modules, programs.required, deadline);
      return 'ready';
    }

    let view = context;
    if (family.context) {
      view = programs.views.get(context) ?? family.context(context);
      programs.views.set(context, view);
    }
    const changed = !this.inputs.matches(view, programs.modules, programs.required);
    try {
      if (!this.inputs.update(view, programs.modules, programs.required, deadline)) return 'compiling';
    } catch (error) {
      if (error instanceof GpuStageError) throw error;
      throw new GpuStageError('inputs', 'bake:inputs', String(error), this.generation, undefined, undefined, { cause: error });
    }
    // A previous preparation may have uploaded its inputs and then failed in the world pass.
    this.prepared = undefined;
    if (changed) this.binding = {};
    this.bakeWorld(view, programs, now);
    this.prepared = { context, view, programs };
    return 'ready';
  }

  /** Start all links with KHR_parallel_shader_compile. Without it, start at most one new link per slice. */
  link(family: GroundFamily): BakeReadiness {
    if (this.lost) return 'failed';
    const programs = this.programs(family);
    if (programs.state !== 'compiling') return programs.state;
    const { assembled, started } = programs;
    const parallel = this.programCache.parallel;
    if (!parallel && started.length && this.settle(started[started.length - 1]) === 'failed') return (programs.state = 'failed');
    try {
      while (started.length < assembled.length) {
        const pass = assembled[started.length];
        const formats = pass.final ? PLANE_FORMATS : pass.outputs.map(output => output.format);
        const linked = this.programCache.start(pass.source, () => this.submitted++);
        const entry = { pass, linked, formats, signature: formats.join(','), skip: family.passes[pass.index].skip };
        started.push(entry);
        (pass.kind === 'world' ? programs.world : programs.tiles).push(entry);
        if (!parallel && linked.pending) return 'compiling';
      }
    } catch (error) {
      if (!this.lost) console.warn(`Ground bake program ${family.name} could not start`, error);
      return (programs.state = 'failed');
    }
    let pending = false;
    for (const program of started) {
      const result = this.settle(program);
      if (result === 'failed') return (programs.state = 'failed');
      pending ||= result === 'pending';
    }
    if (!pending) {
      this.assignSamplers(started);
      programs.state = 'ready';
    }
    return programs.state;
  }

  private settle(program: PassProgram): 'done' | 'pending' | 'failed' {
    return this.programCache.settle(program.linked, `${program.pass.family}/${program.pass.pass}`);
  }

  private assignSamplers(passes: readonly PassProgram[]): void {
    // Unit 0 belongs to checked texture allocation. Common inputs stay at the same unit across passes.
    const units = new Map<string, number>();
    for (const { pass, linked } of passes) for (const name of pass.samplers) if (linked.uniforms.has(name) && !units.has(name)) units.set(name, units.size + 1);
    const shared = units.size < Number(this.gl.getParameter(this.gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS));
    for (const entry of passes) {
      const samplers: GroundSampler[] = [];
      for (const name of entry.pass.samplers) {
        const uniform = entry.linked.uniforms.get(name);
        if (uniform) samplers.push({ name, unit: shared ? units.get(name)! : samplers.length + 1, ...uniform });
      }
      entry.samplers = samplers;
    }
  }

  /**
   * D3D11 defers part of compilation to the first draw. Prime one pipeline per slice with three vertices outside
   * the clip volume, using its actual attachment formats and no terrain inputs.
   */
  warm(family: GroundFamily): boolean {
    const programs = this.families.get(family);
    if (this.lost || programs?.state !== 'ready') return false;
    const entry = programs.started.find(({ linked, signature }) => !linked.warmed.has(signature));
    if (!entry) return true;
    const { linked, signature, formats } = entry;
    const target = this.targets.warmFrame(formats);
    const reads = new Map<string, WebGLTexture>();
    for (const { name, type } of entry.samplers!) reads.set(name, this.targets.zero(type === this.gl.UNSIGNED_INT_SAMPLER_2D ? 'rgba32ui' : 'rgba8'));
    try {
      this.drawState(1);
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, target);
      this.draw(entry, 1, ORIGIN, reads, undefined, true);
      linked.warmed.add(signature);
    } finally {
      this.end();
    }
    return programs.started.every(({ linked, signature }) => linked.warmed.has(signature));
  }

  tilesAllowed(moving: boolean, gpuMs: number): number {
    this.timer.poll();
    const ms = this.timer.tileMs;
    if (ms === undefined) return moving ? MOVING_TILES : REST_TILES;
    return Math.max(1, Math.min(moving ? MOVING_CAP : REST_CAP, Math.floor(gpuMs / Math.max(0.01, ms))));
  }

  pendingTimings(): number {
    return this.timer.poll();
  }

  /** Invalidate the content without reallocating its storage, for a diagnostic world bake. */
  forgetWorld(): void {
    for (const fields of this.worlds.values()) fields.content = '';
    this.prepared = undefined;
  }

  begin(): void {
    this.boundTextures.length = 0;
    this.timer.poll();
    this.timer.startSlice();
  }

  end(): void {
    this.targets.end();
    const gl = this.gl;
    // Other layers can leave their optional samplers unset. They must not inherit a baker texture with an incompatible format.
    for (let unit = 1; unit < this.boundTextures.length; unit++) {
      if (!this.boundTextures[unit]) continue;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
    this.boundTextures.length = 0;
  }

  /** `crownFree`: the tile for the modelled trees, without flat crowns (GroundBakeContext.modelledTrees). `visible`: the
   * view shows this tile, so its scratch is charged past the ledger's limit like the root's (the view's own pages may
   * fill the ledger, gpu/allocation.ts). */
  bake(context: AnyGroundBakeContext, family: GroundFamily, target: BakeTarget, address: BakeAddress, crownFree = false, visible = false): void {
    const ready = this.prepared;
    if (this.lost || ready?.context !== context || ready.programs.family !== family) throw new GpuStageError('bake', 'bake:tile', `Ground family '${family.name}' is not prepared`, this.generation);
    const { programs, view } = ready;
    const { level, x, y, pixels, gutter } = address;
    const side = pixels + 2 * gutter;
    const metres = Math.fround(context.source.height.width / (2 ** level * pixels));
    const pixel = [x * pixels - gutter, y * pixels - gutter] as const;
    const root = level === 0 && pixels === MATERIAL_ROOT_PIXELS;
    const variant = crownFree ? this.crownFreeVariant(programs, view) : undefined;
    const tileView = variant?.view ?? view;
    let plan: TilePlan;
    try {
      plan = this.tilePlan(programs, tileView, metres, side, root || visible);
    } catch (error) {
      // Only attachment admission is replayable. No pass, page write or timer has begun for this tile.
      if (!(error instanceof GroundStorageError && error.owner === 'bake:scratch' && error.reason === 'incomplete') || this.lost) throw error;
      this.targets.discardScratch(side);
      for (const family of this.families.values()) family.plans.delete(side);
      if (this.lost) throw error;
      plan = this.tilePlan(programs, tileView, metres, side, root || visible);
    }
    const sample = this.timer.beginTile(family.name, { level, x, y });
    const world = this.worlds.get(programs.worldLayout);
    let complete = false;
    try {
      this.drawState(side);
      for (const { program, frame, reads } of plan.draws) {
        if (frame) this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, frame);
        else this.targets.bindPage(target.page, target.layer, target.stride);
        this.draw(program, metres, pixel, reads, world, false, variant);
      }
      if ((target.levels ?? 1) > 1) {
        const mips = (this.mips ??= new PageMips(this.gl)),
          pass = this.timer.beginPass(family.name, 'mips');
        let drawn = false;
        try {
          mips.downsample(target.page, target.layer, target.stride, side, target.levels!);
          drawn = true;
        } finally {
          this.timer.end(pass, drawn);
        }
      }
      complete = true;
    } finally {
      this.timer.endTile(sample, complete);
    }
  }

  private crownFreeVariant(programs: FamilyPrograms, view: AnyGroundBakeContext): NonNullable<GroundBaker['crownFree']> {
    const held = this.crownFree;
    if (held?.source === view && held.base === this.binding) return held;
    const variant = { ...view, modelledTrees: true },
      prepared = this.inputs.uniforms(),
      values: Record<string, GroundUniformValue> = {};
    for (const module of programs.modules) for (const [name, value] of Object.entries(module.uniforms(variant))) if (JSON.stringify(value) !== JSON.stringify(prepared[name])) values[name] = value;
    return (this.crownFree = { source: view, base: this.binding, view: variant, binding: {}, values });
  }

  private tilePlan(programs: FamilyPrograms, context: AnyGroundBakeContext, metres: number, side: number, required: boolean): TilePlan {
    let mask = '';
    for (const entry of programs.tiles) if (entry.skip?.(context, metres)) mask += `:${entry.pass.index}:`;
    let variants = programs.plans.get(side);
    if (!variants) programs.plans.set(side, (variants = new Map()));
    let plan = variants.get(mask);
    if (!plan || plan.epoch !== this.targets.scratchEpoch) {
      const active = programs.tiles.filter(entry => !mask.includes(`:${entry.pass.index}:`));
      const slots = active.flatMap(({ pass }) => pass.outputs.map(output => programs.scratch.get(outputSampler(output.name))!));
      if (!required && !this.targets.scratchFits(side, slots)) {
        this.reclaim(programs, performance.now(), true);
        if (!this.targets.scratchFits(side, slots)) throw new GroundStorageError(this.gl, 'bake:scratch', 'budget');
        variants = programs.plans.get(side) ?? new Map();
        programs.plans.set(side, variants);
      }
      plan = this.targets.withScratch(side, required, get => {
        const bySampler = new Map<string, ScratchTarget>();
        for (const { pass } of active) {
          for (const output of pass.outputs) {
            const name = outputSampler(output.name);
            bySampler.set(name, get(programs.scratch.get(name)!));
          }
        }
        const draws = active.map(program => {
          const { pass, linked } = program;
          const frame = pass.final
            ? undefined
            : this.targets.frame(
                pass.outputs.map(output => bySampler.get(outputSampler(output.name))!.storage.handle),
                'bake:scratch',
              );
          const reads = new Map<string, WebGLTexture>();
          for (const { kind, output } of pass.reads) {
            const name = outputSampler(output.name);
            if (kind === 'tile' && linked.uniforms.has(name)) reads.set(name, bySampler.get(name)?.storage.handle ?? this.targets.zero(output.format));
          }
          return { program, frame, reads };
        });
        return { epoch: this.targets.scratchEpoch, draws, scratch: new Set(bySampler.values()) };
      });
      variants.set(mask, plan);
    }
    const now = performance.now();
    for (const target of plan.scratch) target.used = now;
    return plan;
  }

  private drawState(side: number): void {
    const gl = this.gl;
    gl.viewport(0, 0, side, side);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.colorMask(true, true, true, true);
    gl.bindVertexArray(null);
  }

  private draw(entry: PassProgram, metres: number, pixel: readonly [number, number], reads: ReadonlyMap<string, WebGLTexture>, world?: WorldFields, warm = false, variant?: GroundBaker['crownFree']): void {
    const gl = this.gl;
    const { pass, linked, samplers } = entry;
    gl.useProgram(linked.handle);
    if (samplers !== linked.samplers) {
      for (const { unit, location } of samplers!) gl.uniform1i(location, unit);
      linked.samplers = samplers;
    }
    const binding = variant?.binding ?? this.binding;
    if (warm || linked.bound !== binding) {
      if (!warm) {
        for (const [name, value] of Object.entries(this.inputs.uniforms())) setGroundUniform(gl, linked, name, value);
        if (world) for (const [name, value] of Object.entries(world.uniforms)) setGroundUniform(gl, linked, name, value);
        if (variant) for (const [name, value] of Object.entries(variant.values)) setGroundUniform(gl, linked, name, value);
      }
      linked.bound = warm ? undefined : binding;
    }
    const metresAt = linked.uniforms.get('uBakeMetres');
    if (metresAt) gl.uniform1f(metresAt.location, metres);
    const pixelAt = linked.uniforms.get('uBakePixel');
    if (pixelAt) gl.uniform2i(pixelAt.location, pixel[0], pixel[1]);
    for (const { unit, name } of samplers!) {
      const texture = reads.get(name) ?? world?.storage.get(name)?.handle ?? (warm ? null : (this.inputs.texture(name) ?? null));
      if (texture === this.boundTextures[unit]) continue;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      this.boundTextures[unit] = texture;
    }
    // Start after binding the draw so elapsed pass samples exclude framebuffer and sampler setup.
    const sample = warm ? undefined : this.timer.beginPass(pass.family, pass.pass);
    let drawn = false;
    try {
      gl.drawArrays(gl.TRIANGLE_STRIP, warm ? 4 : 0, warm ? 3 : 4);
      drawn = true;
    } finally {
      this.timer.end(sample, drawn);
    }
    this.submitted++;
  }

  private identity(value: object): number {
    let id = this.identities.get(value);
    if (id === undefined) this.identities.set(value, (id = ++this.nextIdentity));
    return id;
  }

  private bakeWorld(context: AnyGroundBakeContext, programs: FamilyPrograms, now: number): void {
    if (!programs.world.length) return;
    const { x, y, width, n } = context.source.height;
    const rect = [Math.fround(x), Math.fround(y), Math.fround(width), 0];
    const sides = programs.world.map(({ pass }) => {
      const declared = programs.family.passes[pass.index];
      return Math.max(WORLD_MIN_SIDE, Math.min(declared.maxSide ?? WORLD_MAX_SIDE, Math.ceil(width / (declared.metres ?? width / n))));
    });
    const values = this.inputs.uniforms();
    const parts: unknown[] = [this.identity(context.source.height), rect, sides];
    for (const { pass, linked } of programs.world) {
      for (const name of linked.uniforms.keys()) {
        if (name === 'uBakeMetres' || name === 'uBakePixel') continue;
        const texture = pass.samplers.includes(name) ? this.inputs.texture(name) : undefined;
        parts.push(name, texture ? this.identity(texture) : values[name]);
      }
    }
    const content = JSON.stringify(parts);
    const previous = this.worlds.get(programs.worldLayout);
    if (previous?.content === content) {
      previous.used = now;
      return;
    }
    const reuse = !!previous && sides.every((side, i) => previous.sides[i] === side);
    const fields: WorldFields = reuse ? previous : { content: '', sides, storage: new Map(), frames: [], uniforms: {}, used: now };
    fields.content = '';
    fields.used = now;
    try {
      if (!reuse) {
        fields.frames = programs.world.map(({ pass }, index) => {
          const targets = pass.outputs.map(output => {
            const texture = this.targets.create('bake:world', output.format, sides[index]);
            fields.storage.set(outputSampler(output.name), texture);
            return texture.handle;
          });
          return this.targets.frame(targets, 'bake:world');
        });
      }
      for (const { pass } of programs.world) {
        fields.uniforms[`${outputSampler(pass.pass)}Rect`] = rect;
        for (const output of pass.outputs) fields.uniforms[`${outputSampler(output.name)}Rect`] = rect;
      }
      this.binding = {};
      this.boundTextures.length = 0;
      const code = checkedRun(this.gl, () => {
        for (const [index, program] of programs.world.entries()) {
          const side = sides[index];
          this.drawState(side);
          this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, fields.frames[index]);
          this.draw(program, Math.fround(width / side), ORIGIN, NO_TEXTURES, fields);
        }
      });
      checkBatch(this.gl, 'bake:world', 'bake', code);
      fields.content = content;
      this.worlds.set(programs.worldLayout, fields);
      if (previous && !reuse) this.releaseWorld(previous);
    } catch (error) {
      if (!reuse) this.releaseWorld(fields);
      throw error;
    } finally {
      this.end();
    }
  }

  private releaseWorld(fields: WorldFields): void {
    for (const texture of fields.storage.values()) this.targets.release(texture);
  }

  private reclaim(programs: FamilyPrograms, now: number, force = false): void {
    const ledger = gpuContext(this.gl).ledger;
    if (!force && now < this.nextReclaim && this.budget === ledger.limit) return;
    const trimImmediately = force || ledger.limit < this.budget;
    this.nextReclaim = now + 1000;
    this.budget = ledger.limit;
    const over = ledger.used() > ledger.limit;
    const pressure = force || over;
    this.inputs.reclaim(now, pressure);
    for (const [key, fields] of this.worlds) {
      if (key === programs.worldLayout) fields.used = now;
      else if (pressure || now - fields.used >= IDLE_RELEASE_MS) {
        this.releaseWorld(fields);
        this.worlds.delete(key);
        if (this.prepared?.programs.worldLayout === key) this.prepared = undefined;
      }
    }
    const active = new Set<ScratchTarget>();
    for (const plans of programs.plans.values()) for (const plan of plans.values()) for (const target of plan.scratch) active.add(target);
    const epoch = this.targets.scratchEpoch;
    this.targets.reclaim(now, over, pressure, ROOT_SIDE, active, trimImmediately);
    if (this.targets.scratchEpoch !== epoch) for (const family of this.families.values()) family.plans.clear();
  }

  private programs(family: GroundFamily): FamilyPrograms {
    let programs = this.families.get(family);
    if (programs) return programs;
    const assembled = assembleFamily(family);
    const worldLayout = JSON.stringify(assembled.filter(pass => pass.kind === 'world').map(pass => [pass.source, pass.pass, family.passes[pass.index].metres, family.passes[pass.index].maxSide]));
    programs = {
      family,
      assembled,
      started: [],
      tiles: [],
      world: [],
      required: requiredGroundInputs(assembled),
      modules: [...new Set(assembled.flatMap(pass => pass.modules))],
      scratch: scratchSlots(assembled),
      plans: new Map(),
      views: new WeakMap(),
      state: 'compiling',
      worldLayout,
    };
    this.families.set(family, programs);
    return programs;
  }

  dispose(): void {
    if (this.disposed) return;
    const lost = this.lost;
    this.disposed = true;
    this.gl.canvas?.removeEventListener?.('webglcontextlost', this.onLoss);
    this.programCache.release(lost);
    this.targets.dispose(lost);
    this.mips?.dispose(lost);
    this.mips = undefined;
    this.timer.dispose(lost);
    this.inputs.dispose();
    for (const fields of this.worlds.values()) this.releaseWorld(fields);
    this.worlds.clear();
    this.families.clear();
    this.prepared = undefined;
  }
}

/** Live ground layers on the same context share the baker across looks. */
const bakers = new WeakMap<WebGL2RenderingContext, GroundBaker>();
export function groundBaker(gl: WebGL2RenderingContext): GroundBaker {
  let baker = bakers.get(gl);
  if (!baker || baker.lost) {
    baker?.dispose();
    bakers.set(gl, (baker = new GroundBaker(gl)));
  }
  return baker;
}
