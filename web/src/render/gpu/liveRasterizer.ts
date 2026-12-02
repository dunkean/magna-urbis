/**
 * The vector rasterizer bound to the live compositor's WebGL2 context (render/live/contract.ts), used by the overlay
 * layer (render/live/overlayLayer.ts). It never resizes a canvas, never clears colour and never presents: it draws
 * into the framebuffer it is given and leaves its own state behind for the caller to restore (`resetLiveState`).
 *
 * The per-frame rule of the live layers holds here: `warm` and `prepare`, called from the layer's `work`, make every
 * program, buffer and texture a replay needs; `replayLive` creates nothing (what it still had to make is counted in
 * `liveTally().late`) and never reads error flags. `bake` rasterizes the area prefix of a band
 * once into a mipmapped texture, drawn by later frames as one quad.
 */
import { GpuRasterError, IDENTITY, type BakedPrefix, type ClipNode, type DisplayList, type LiveBakeOptions, type LivePart, type LiveRasterizer, type Mat } from './contract';
import { fullMipLevels, type Allocation } from './allocation';
import { gpuContext } from './context';
import { Program } from './program';
import { ListReplayer } from './replay';
import { RECORDED_TOLERANCE, type VectorCommands } from './resources';
import { SHADERS, type ProgramKind } from './shaders';
import { createRenderbuffer, createTexture, framebufferComplete, type Created } from './targets';
import { compose } from './transforms';

/** Texels of margin around a baked band, so linear filtering at the band seams reads real content. */
const BAKE_GUTTER = 2;
/** Largest side of a baked band texture, whatever the card allows. */
const BAKE_MAX_SIDE = 8192;

// Overlay ink and bands may use different vector rasterizers, but share the same preparation slice.
const contextCommands = new WeakMap<WebGL2RenderingContext, VectorCommands>();
const commandsFor = (gl: WebGL2RenderingContext): VectorCommands => {
  let commands = contextCommands.get(gl);
  if (!commands) contextCommands.set(gl, (commands = { submitted: 0 }));
  return commands;
};
export const vectorSubmission = (gl: WebGL2RenderingContext): number => contextCommands.get(gl)?.submitted ?? 0;

type Storage<T> = Extract<Created<T>, { ok: true }>;
interface BakeScratch {
  fbo: WebGLFramebuffer;
  color: Storage<WebGLRenderbuffer>;
  stencil: Storage<WebGLRenderbuffer>;
  width: number;
  height: number;
  wantedSamples: number;
}

class LiveListRasterizer extends ListReplayer implements LiveRasterizer {
  /** Every program is linked and checked (`warm`). */
  private warmed = false;
  private parallel: { readonly COMPLETION_STATUS_KHR: number } | null | undefined;
  private readonly commands: VectorCommands;
  private scratch?: BakeScratch;
  private resolveFbo: WebGLFramebuffer | null = null;
  private baked = new Map<WebGLTexture, Allocation>();
  private bakedBytes = 0;

  constructor(gl: WebGL2RenderingContext) {
    const commands = commandsFor(gl);
    super(gl, RECORDED_TOLERANCE, commands);
    this.commands = commands;
  }
  /** A shared context: state the private one never leaves its default, and that the winding stencil depends on. */
  protected resetForeignState(): void {
    const gl = this.gl;
    gl.frontFace(gl.CCW);
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }
  override bytes(): number {
    return super.bytes() + this.bakedBytes;
  }
  override dispose(): void {
    if (this.disposed) return;
    this.releaseBakeScratch();
    for (const [texture, allocation] of this.baked) {
      this.gl.deleteTexture(texture);
      allocation.release();
    }
    this.baked.clear();
    this.bakedBytes = 0;
    this.gl.deleteFramebuffer(this.resolveFbo);
    this.resolveFbo = null;
    super.dispose();
  }
  liveTally(): { readonly fan: number; readonly stroke: number; readonly sprite: number; readonly late: number } {
    return this.tally;
  }
  warm(): boolean {
    if (this.warmed) return true;
    if (this.lost) return false;
    const gl = this.gl;
    if (!this.vao) {
      this.vao = gl.createVertexArray();
      if (!this.vao) throw new GpuRasterError('Cannot allocate vector vertex array');
    }
    if (this.parallel === undefined) this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    let done = true;
    for (const kind of Object.keys(SHADERS) as ProgramKind[]) {
      if (kind === 'contour' || kind === 'pen' || kind === 'land') continue; // Prepared only for lists that use them.
      let p = this.programs.get(kind);
      if (!p) {
        p = Program.start(gl, kind, this.commands);
        this.programs.set(kind, p);
        // Without the extension the check waits for the link: one program per call.
        if (!this.parallel) {
          p.settle(null);
          return false;
        }
      }
      // With it, every program was started in the first call and compiles in the driver's threads; poll.
      if (!p.settle(this.parallel)) done = false;
    }
    this.warmed = done;
    return done;
  }
  /** Uploads what `list` needs (geometry, stroke instances, sprite instances, textures) without drawing, so the first
   * replay of a freshly recorded list, a frame, uploads nothing. `post` sets the flattening tolerance as the replay will. */
  prepare(list: DisplayList, post: Mat = IDENTITY): void {
    for (const _ of this.prepareSteps(list, post)) {
      /* Synchronous callers. */
    }
  }
  *prepareSteps(list: DisplayList, post: Mat = IDENTITY): Generator<void> {
    if (this.lost || list.unsupported) return;
    const resources = this.resources,
      clips = new Set<ClipNode>();
    for (const op of list.ops) {
      for (let n = op.clip; n && !clips.has(n); n = n.parent) {
        clips.add(n);
        const m = compose(post, n.transform);
        resources.fanOf(resources.geometry(n.path, m, n.transform));
        yield;
      }
      if (op.type === 'sprites') {
        const mask = op.landTint ? 'land' : op.tint ? 'pen' : op.contourTint ? 'contour' : undefined;
        if (mask && !this.programs.has(mask)) {
          const program = Program.start(this.gl, mask, this.commands);
          program.settle(null);
          this.programs.set(mask, program);
          yield;
        }
        resources.texture(op.source, op.smoothing);
        if (op.landTint) resources.texture(op.landTint.heights, true);
        resources.uploadSprites(op);
        yield;
        continue;
      }
      if (op.type === 'clear') continue;
      const m = compose(post, op.transform);
      if (op.type === 'fill') {
        for (const path of op.paths) {
          resources.fanOf(resources.geometry(path, m, op.transform));
          yield;
        }
        if (op.paint.kind === 'pattern') resources.texture(op.paint.source, op.paint.smoothing);
      } else {
        for (const path of op.paths) {
          resources.strokeSlices(resources.geometry(path, m, op.transform), op);
          yield;
        }
        if (op.paint.kind === 'pattern') resources.texture(op.paint.source, op.paint.smoothing);
      }
    }
  }
  get maxBakeSize(): number {
    const { maxTextureSize, maxRenderbufferSize } = gpuContext(this.gl).limits();
    return Math.min(BAKE_MAX_SIDE, maxTextureSize, maxRenderbufferSize);
  }
  releaseBakeScratch(): void {
    const scratch = this.scratch;
    if (!scratch) return;
    this.scratch = undefined;
    if (!this.gl.isContextLost()) {
      this.gl.deleteFramebuffer(scratch.fbo);
      this.gl.deleteRenderbuffer(scratch.color.handle);
      this.gl.deleteRenderbuffer(scratch.stencil.handle);
    }
    scratch.color.allocation.release();
    scratch.stencil.allocation.release();
  }
  private bakeTarget(width: number, height: number, wanted: number): BakeScratch | undefined {
    const gl = this.gl;
    const gpu = gpuContext(gl);
    const requested = Math.max(1, Math.min(wanted, gpu.limits().maxSamples));
    if (this.scratch && this.scratch.width >= width && this.scratch.height >= height && this.scratch.wantedSamples === requested) return this.scratch;
    const make = (samples: number): BakeScratch | undefined => {
      if (!gpu.ledger.fits(width * height * 8 * samples)) return;
      const request = { owner: 'overlay:scratch', width, height, samples };
      let color: Storage<WebGLRenderbuffer> | undefined, stencil: Storage<WebGLRenderbuffer> | undefined;
      let fbo: WebGLFramebuffer | null = null,
        resolve: WebGLFramebuffer | null = null;
      let complete = false;
      try {
        const rgba = createRenderbuffer(gl, { ...request, format: 'RGBA8' });
        if (!rgba.ok) return;
        color = rgba;
        this.commands.submitted++;
        const ds = createRenderbuffer(gl, { ...request, format: 'DEPTH24_STENCIL8' });
        if (!ds.ok) return;
        stencil = ds;
        fbo = gl.createFramebuffer();
        resolve = this.resolveFbo ?? gl.createFramebuffer();
        if (!fbo || !resolve) return;
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color.handle);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, stencil.handle);
        if (!framebufferComplete(gl, fbo) || gl.isContextLost()) return;
        complete = true;
        this.resolveFbo = resolve;
        return { fbo, color, stencil, width, height, wantedSamples: requested };
      } finally {
        if (!gl.isContextLost()) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          if (!complete) {
            if (fbo) gl.deleteFramebuffer(fbo);
            if (resolve && resolve !== this.resolveFbo) gl.deleteFramebuffer(resolve);
            if (color) gl.deleteRenderbuffer(color.handle);
            if (stencil) gl.deleteRenderbuffer(stencil.handle);
          }
        }
        if (!complete) {
          color?.allocation.release();
          stencil?.allocation.release();
        }
      }
    };
    const candidate = make(requested) ?? (requested > 1 ? make(1) : undefined);
    if (candidate) {
      this.releaseBakeScratch();
      this.scratch = candidate;
    }
    return candidate;
  }
  bake(list: DisplayList, density: number, options?: LiveBakeOptions): BakedPrefix | null {
    const steps = this.bakeSteps(list, density, options, false);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  }
  *bakeSteps(list: DisplayList, density: number, options?: LiveBakeOptions, sliced = true): Generator<void, BakedPrefix | null> {
    if (this.lost || list.unsupported || !(density > 0)) return null;
    const gl = this.gl,
      g = BAKE_GUTTER,
      start = performance.now(),
      under = options?.under;
    const w = Math.ceil(list.width * density) + 2 * g,
      h = Math.ceil(list.height * density) + 2 * g;
    const max = this.maxBakeSize;
    if (w > max || h > max) return null;
    const scratch = this.bakeTarget(w, h, options?.samples ?? 4);
    if (!scratch) return null;
    this.stats = { drawCalls: 0, triangles: 0, ms: 0, clips: 0, ops: 0, synced: false };
    let image: Storage<WebGLTexture> | undefined;
    let published = false;
    try {
      this.width = w;
      this.height = h;
      this.resources.epoch++;
      this.setup(scratch.fbo);
      // The scratch target may be larger than this band: the scissor bounds every clear of the replay.
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      this.commands.submitted++;
      const post: Mat = [density, 0, 0, density, g, g];
      // An earlier bake of the same band under the ops (texel on texel when the densities are equal).
      if (under) this.drawBaked(under, post);
      if (options?.symbols) this.replayList(options.symbols, post);
      if (options?.between) {
        options.between(scratch.fbo, w, h, post);
        // The ink uses its own retained rasterizer in this context. Restore ours without clearing the colour.
        this.setup(scratch.fbo);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(0, 0, w, h);
      }
      // Colour samples stay in the same target between slices. Resolving intermediate textures would change
      // antialiasing where translucent operations overlap. Restore GL state after every yield (shared context).
      if (!sliced) this.replayList(list, post);
      else {
        let continuing = false;
        for (const op of list.ops) {
          this.width = w;
          this.height = h;
          this.setup(scratch.fbo);
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(0, 0, w, h);
          const before = this.stats.drawCalls + this.stats.clips;
          try {
            this.replayList({ ...list, ops: [op] }, post, continuing);
          } finally {
            if (this.stats.drawCalls + this.stats.clips !== before) this.commands.submitted++;
          }
          continuing = true;
          yield;
        }
      }
      const storage = createTexture(gl, { owner: 'overlay:band', width: w, height: h, levels: fullMipLevels(w, h), format: 'RGBA8', filter: 'mipmap' });
      if (!storage.ok) return null;
      image = storage;
      const texture = image.handle;
      this.commands.submitted++;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resolveFbo);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      if (!framebufferComplete(gl, this.resolveFbo!)) return null;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scratch.fbo);
      // The resolve obeys the scissor test and the colour mask.
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (gl.isContextLost()) return null;
      const { bytes } = image.allocation;
      this.baked.set(texture, image.allocation);
      this.bakedBytes += bytes;
      published = true;
      return { texture, width: w, height: h, box: [-g / density, -g / density, (w - g) / density, (h - g) / density], bytes };
    } catch (error) {
      if (error instanceof GpuRasterError) throw error;
      throw new GpuRasterError(`Vector bake: ${String(error)}`, this.lost);
    } finally {
      if (image) {
        if (!gl.isContextLost()) {
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resolveFbo);
          gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
          if (!published) gl.deleteTexture(image.handle);
        }
        if (!published) image.allocation.release();
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.stencilMask(0xff);
      gl.bindVertexArray(null);
      this.stats.ms = performance.now() - start;
    }
  }
  releaseBaked(baked: BakedPrefix): void {
    const allocation = this.baked.get(baked.texture);
    if (!allocation) return;
    this.baked.delete(baked.texture);
    this.bakedBytes -= allocation.bytes;
    allocation.release();
    if (!this.lost) this.gl.deleteTexture(baked.texture);
  }
  /** A baked texture as one quad: uBox is its rectangle in recorded pixels, `post` the replay matrix of its band. */
  private drawBaked(baked: BakedPrefix, post: Mat): void {
    const gl = this.gl,
      p = this.program('baked');
    gl.uniformMatrix3fv(p.u('uMatrix'), false, this.mat3(post));
    gl.uniform4f(p.u('uBox'), baked.box[0], baked.box[1], baked.box[2], baked.box[3]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, baked.texture);
    gl.uniform1i(p.u('uImage'), 0);
    gl.colorMask(true, true, true, true);
    gl.stencilMask(0);
    gl.stencilFunc(gl.ALWAYS, 0, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.stats.drawCalls++;
    this.stats.triangles += 2;
  }
  replayLive(parts: readonly LivePart[], target: WebGLFramebuffer | null, width: number, height: number): void {
    if (this.lost) throw new GpuRasterError('Vector WebGL2 context lost or disposed', true);
    const gl = this.gl,
      start = performance.now(),
      stats = this.stats,
      tally = this.tally,
      resources = this.resources;
    stats.drawCalls = stats.triangles = stats.ms = stats.clips = stats.ops = 0;
    stats.synced = false;
    tally.fan = tally.stroke = tally.sprite = tally.late = 0;
    resources.late = 0;
    resources.counting = true;
    try {
      if (!(width > 0 && height > 0)) throw new GpuRasterError('Vector target must have positive dimensions');
      this.width = width;
      this.height = height;
      resources.epoch++;
      this.setup(target);
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i],
          scissor = part.scissor;
        const x0 = Math.max(0, Math.round(scissor[0])),
          y0 = Math.max(0, Math.round(scissor[1]));
        const x1 = Math.min(width, Math.round(scissor[2])),
          y1 = Math.min(height, Math.round(scissor[3]));
        if (!(x1 > x0 && y1 > y0)) continue;
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x0, height - y1, x1 - x0, y1 - y0);
        if (part.baked) this.drawBaked(part.baked, part.post);
        this.replayList(part.list, part.post);
      }
    } catch (error) {
      if (error instanceof GpuRasterError) throw error;
      throw new GpuRasterError(`Vector replay: ${String(error)}`, this.lost);
    } finally {
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.stencilMask(0xff);
      gl.bindVertexArray(null);
      resources.counting = false;
      if (stats.drawCalls || stats.clips) this.commands.submitted++;
      tally.late = resources.late;
      stats.ms = performance.now() - start;
    }
  }
  dropContext(): void {
    this.warmed = false;
    this.parallel = undefined;
    // Every handle died with the context: forget them without a GL call.
    this.resources.drop();
    this.programs.clear();
    this.bound = null;
    this.vao = null;
    this.scratch = undefined;
    this.resolveFbo = null;
    this.baked.clear();
    this.bakedBytes = 0;
  }
}

/** A rasterizer for the live compositor's context. Null when the context cannot be used. */
export function createLiveRasterizer(gl: WebGL2RenderingContext): LiveRasterizer | null {
  try {
    return gl.isContextLost() ? null : new LiveListRasterizer(gl);
  } catch {
    return null;
  }
}
