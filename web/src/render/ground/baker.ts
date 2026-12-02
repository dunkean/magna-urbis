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
import { acquireGroundPrograms, setGroundUniform, type GroundProgram, type GroundPrograms } from './programs';
import { scratchSlots, type ScratchSlot } from './scratch';
import { checkBatch, GroundStorageError, releaseBakeTexture, type BakeTexture } from './storage';
import { BakeTargets, colorAttachment, type Attachment, type ScratchTarget } from './targets';
import { GroundTimer, type GroundBakeDiagnostics } from './timing';

export { BAKE_VERTEX } from './programs';
export type { GroundBakeDiagnostics, GroundTiming } from './timing';

/** Work-slice GPU budgets and conservative counts until timing results are available. */
const MOVING_MS = 4;
const REST_MS = 20;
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
}

interface TileDraw {
  program: PassProgram;
  targets?: readonly Attachment[];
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
  attachments: readonly (readonly Attachment[])[];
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
  private submitted = 0;
  private boundUnits = 0;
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
    if (!pending) programs.state = 'ready';
    return programs.state;
  }

  private settle(program: PassProgram): 'done' | 'pending' | 'failed' {
    return this.programCache.settle(program.linked, `${program.pass.family}/${program.pass.pass}`);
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
    const targets = this.targets.warmSet(signature, formats);
    const reads = new Map<string, WebGLTexture>();
    for (const name of entry.pass.samplers) {
      const uniform = linked.uniforms.get(name);
      if (uniform) reads.set(name, this.targets.zero(uniform.type === this.gl.UNSIGNED_INT_SAMPLER_2D ? 'rgba32ui' : 'rgba8'));
    }
    try {
      this.drawState(1);
      this.draw(entry, targets, 1, ORIGIN, reads, undefined, true);
      linked.warmed.add(signature);
    } finally {
      this.end();
    }
    return programs.started.every(({ linked, signature }) => linked.warmed.has(signature));
  }

  tilesAllowed(moving: boolean): number {
    this.timer.poll();
    const ms = this.timer.tileMs;
    if (ms === undefined) return moving ? MOVING_TILES : REST_TILES;
    return Math.max(1, Math.min(moving ? MOVING_CAP : REST_CAP, Math.floor((moving ? MOVING_MS : REST_MS) / ms)));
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
    this.timer.poll();
    this.timer.startSlice();
  }

  end(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (let unit = 0; unit < this.boundUnits; unit++) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);
    this.boundUnits = 0;
  }

  bake(context: AnyGroundBakeContext, family: GroundFamily, target: BakeTarget, address: BakeAddress): void {
    const ready = this.prepared;
    if (this.lost || ready?.context !== context || ready.programs.family !== family) throw new GpuStageError('bake', 'bake:tile', `Ground family '${family.name}' is not prepared`, this.generation);
    const { programs, view } = ready;
    const { level, x, y, pixels, gutter } = address;
    const side = pixels + 2 * gutter;
    const metres = Math.fround(context.source.height.width / (2 ** level * pixels));
    const pixel = [x * pixels - gutter, y * pixels - gutter] as const;
    const root = level === 0 && pixels === MATERIAL_ROOT_PIXELS;
    const pageTargets = PLANE_FORMATS.map((_, plane) => ({ texture: target.page, layer: target.layer + plane * target.stride }));
    this.targets.verifyPage(target.page, target.stride, pageTargets);
    const plan = this.tilePlan(programs, view, metres, side, root);
    const sample = this.timer.beginTile(family.name, { level, x, y });
    const world = this.worlds.get(programs.worldLayout);
    let complete = false;
    try {
      this.drawState(side);
      for (const { program, targets, reads } of plan.draws) this.timedDraw(program, targets ?? pageTargets, metres, pixel, reads, world);
      complete = true;
    } finally {
      this.timer.endTile(sample, complete);
    }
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
          const targets = pass.final ? undefined : pass.outputs.map(output => colorAttachment(bySampler.get(outputSampler(output.name))!.storage));
          const reads = new Map<string, WebGLTexture>();
          for (const { kind, output } of pass.reads) {
            const name = outputSampler(output.name);
            if (kind === 'tile' && linked.uniforms.has(name)) reads.set(name, bySampler.get(name)?.storage.handle ?? this.targets.zero(output.format));
          }
          if (targets) this.targets.verifyScratch(targets);
          return { program, targets, reads };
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

  private timedDraw(entry: PassProgram, targets: readonly Attachment[], metres: number, pixel: readonly [number, number], reads: ReadonlyMap<string, WebGLTexture>, world: WorldFields | undefined): void {
    if (!this.timer.detailed) return this.draw(entry, targets, metres, pixel, reads, world);
    const sample = this.timer.beginPass(entry.pass.family, entry.pass.pass);
    let complete = false;
    try {
      this.draw(entry, targets, metres, pixel, reads, world);
      complete = true;
    } finally {
      this.timer.end(sample, complete);
    }
  }

  private draw(entry: PassProgram, targets: readonly Attachment[], metres: number, pixel: readonly [number, number], reads: ReadonlyMap<string, WebGLTexture>, world?: WorldFields, warm = false): void {
    const gl = this.gl;
    const { pass, linked } = entry;
    this.targets.bind(targets);
    try {
      gl.useProgram(linked.handle);
      if (warm || linked.bound !== this.binding) {
        if (!warm) {
          for (const [name, value] of Object.entries(this.inputs.uniforms())) setGroundUniform(gl, linked, name, value);
          if (world) for (const [name, value] of Object.entries(world.uniforms)) setGroundUniform(gl, linked, name, value);
        }
        for (const [unit, name] of pass.samplers.entries()) {
          const sampler = linked.uniforms.get(name);
          if (sampler) gl.uniform1i(sampler.location, unit);
        }
        linked.bound = warm ? undefined : this.binding;
      }
      const metresAt = linked.uniforms.get('uBakeMetres');
      if (metresAt) gl.uniform1f(metresAt.location, metres);
      const pixelAt = linked.uniforms.get('uBakePixel');
      if (pixelAt) gl.uniform2i(pixelAt.location, pixel[0], pixel[1]);
      this.boundUnits = Math.max(this.boundUnits, pass.samplers.length);
      for (const [unit, name] of pass.samplers.entries()) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        const texture = linked.uniforms.has(name) ? (reads.get(name) ?? world?.storage.get(name)?.handle ?? (warm ? undefined : this.inputs.texture(name))) : undefined;
        gl.bindTexture(gl.TEXTURE_2D, texture ?? null);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, warm ? 4 : 0, warm ? 3 : 4);
      this.submitted++;
    } finally {
      this.targets.detach(targets.length);
    }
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
    const fields: WorldFields = reuse ? previous : { content: '', sides, storage: new Map(), attachments: [], uniforms: {}, used: now };
    fields.content = '';
    fields.used = now;
    try {
      if (!reuse) {
        fields.attachments = programs.world.map(({ pass }, index) => {
          const targets = pass.outputs.map(output => {
            const texture = this.targets.create('bake:world', output.format, sides[index]);
            fields.storage.set(outputSampler(output.name), texture);
            return colorAttachment(texture);
          });
          this.targets.verify(targets, 'bake:world');
          return targets;
        });
      }
      for (const { pass } of programs.world) {
        fields.uniforms[`${outputSampler(pass.pass)}Rect`] = rect;
        for (const output of pass.outputs) fields.uniforms[`${outputSampler(output.name)}Rect`] = rect;
      }
      this.binding = {};
      const code = checkedRun(this.gl, () => {
        for (const [index, program] of programs.world.entries()) {
          const side = sides[index];
          this.drawState(side);
          this.timedDraw(program, fields.attachments[index], Math.fround(width / side), ORIGIN, NO_TEXTURES, fields);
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
    for (const texture of fields.storage.values()) releaseBakeTexture(this.gl, texture);
  }

  private reclaim(programs: FamilyPrograms, now: number, force = false): void {
    const ledger = gpuContext(this.gl).ledger;
    if (!force && now < this.nextReclaim && this.budget === ledger.limit) return;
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
    this.targets.reclaim(now, over, pressure, ROOT_SIDE, active);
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
