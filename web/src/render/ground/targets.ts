import { shapeBytes, type GpuFormat } from '../gpu/allocation';
import { gpuContext } from '../gpu/context';
import type { GroundTargetFormat } from './assemble';
import type { ScratchSlot } from './scratch';
import { allocateBakeTexture, GroundStorageError, releaseBakeTexture, type BakeTexture } from './storage';

export const scratchKey = ({ format, index }: ScratchSlot): string => `${format}:${index}`;

export interface ScratchTarget {
  storage: BakeTexture;
  used: number;
}

const IDLE_RELEASE_MS = 30_000;

interface WarmStorage {
  generation: number;
  owners: number;
  targets: Map<string, BakeTexture>;
  empty: Map<GroundTargetFormat, BakeTexture>;
}

const warmByContext = new WeakMap<WebGL2RenderingContext, WarmStorage>();

/** Immutable attachment sets stay attached for the lifetime of their scratch, world or warm textures. */
export class BakeTargets {
  private readonly scratch = new Map<number, Map<string, ScratchTarget>>();
  private readonly warm: WarmStorage;
  /** Every page is RGBA8 from groundPages.ts, its three planes layers of one texture: completeness depends on that
   * configuration only, so it is checked once. A per-page check stalled the first frame reaching new ground on a
   * synchronous Finish (7.5–10 ms); an incomplete page would still surface in the idle error read. */
  private pageVerified = false;
  private readonly frames = new Map<string, { handle: WebGLFramebuffer; outputs: readonly WebGLTexture[] }>();
  private readonly imageIds = new WeakMap<WebGLTexture, number>();
  private nextImageId = 0;
  private readonly buffers: number[][];
  private pageFrame?: WebGLFramebuffer;
  private attachedPage?: WebGLTexture;
  private attachedLayer = -1;
  scratchEpoch = 0;
  submissionCount = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {
    const generation = gpuContext(gl).generation;
    let warm = warmByContext.get(gl);
    if (!warm || warm.generation !== generation) warmByContext.set(gl, (warm = { generation, owners: 0, targets: new Map(), empty: new Map() }));
    this.warm = warm;
    warm.owners++;
    this.buffers = Array.from({ length: 5 }, (_, count) => Array.from({ length: count }, (_, i) => gl.COLOR_ATTACHMENT0 + i));
  }

  create(owner: string, format: GroundTargetFormat, side: number, required = true): BakeTexture {
    const texture = allocateBakeTexture(this.gl, { owner, priority: required ? 'required' : 'optional', format: format.toUpperCase() as GpuFormat, width: side, height: side });
    this.submissionCount++;
    return texture;
  }

  /** A skipped producer leaves no tile texture. A guarded sampler still needs a complete, non-aliasing texture. */
  zero(format: GroundTargetFormat): WebGLTexture {
    let texture = this.warm.empty.get(format);
    if (!texture) this.warm.empty.set(format, (texture = this.create('bake:warm', format, 1)));
    return texture.handle;
  }

  warmFrame(formats: readonly GroundTargetFormat[]): WebGLFramebuffer {
    const candidates = new Map<string, BakeTexture>();
    try {
      const targets = formats.map((format, index) => {
        const key = scratchKey({ format, index });
        const held = this.warm.targets.get(key);
        if (held) return held.handle;
        const storage = this.create('bake:warm', format, 1);
        candidates.set(key, storage);
        return storage.handle;
      });
      const frame = this.frame(targets, 'bake:warm');
      for (const [key, storage] of candidates) this.warm.targets.set(key, storage);
      return frame;
    } catch (error) {
      for (const storage of candidates.values()) this.release(storage);
      throw error;
    }
  }

  scratchFits(side: number, slots: Iterable<ScratchSlot>): boolean {
    const pool = this.scratch.get(side);
    const missing = new Map<string, GroundTargetFormat>();
    for (const slot of slots) {
      const key = scratchKey(slot);
      if (!pool?.has(key)) missing.set(key, slot.format);
    }
    let bytes = 0;
    for (const format of missing.values()) bytes += shapeBytes({ format: format.toUpperCase() as GpuFormat, width: side, height: side });
    return !bytes || gpuContext(this.gl).ledger.fits(bytes);
  }

  /** Drop the retained attachments of a failed tile size, including their cached framebuffers.
   * withScratch has already rolled back any new candidates from the failed attempt. */
  discardScratch(side: number): void {
    const pool = this.scratch.get(side);
    if (!pool) return;
    for (const { storage } of pool.values()) this.release(storage);
    this.scratch.delete(side);
    this.scratchEpoch++;
  }

  /** Admit a tile's complete set before issuing any pass. On failure release only the newly made storage. */
  withScratch<T>(side: number, required: boolean, build: (get: (slot: ScratchSlot) => ScratchTarget) => T): T {
    const pool = this.scratch.get(side) ?? new Map<string, ScratchTarget>();
    const candidates = new Map<string, ScratchTarget>();
    try {
      const plan = build(slot => {
        const key = scratchKey(slot);
        const held = pool.get(key) ?? candidates.get(key);
        if (held) return held;
        const target = { storage: this.create('bake:scratch', slot.format, side, required), used: performance.now() };
        candidates.set(key, target);
        return target;
      });
      for (const [key, target] of candidates) pool.set(key, target);
      if (pool.size) this.scratch.set(side, pool);
      return plan;
    } catch (error) {
      for (const { storage } of candidates.values()) this.release(storage);
      throw error;
    }
  }

  frame(outputs: readonly WebGLTexture[], owner: string): WebGLFramebuffer {
    const key = outputs
      .map(texture => {
        let id = this.imageIds.get(texture);
        if (id === undefined) this.imageIds.set(texture, (id = ++this.nextImageId));
        return id;
      })
      .join(',');
    const held = this.frames.get(key);
    if (held) return held.handle;
    const gl = this.gl,
      handle = this.createFrame();
    gl.bindFramebuffer(gl.FRAMEBUFFER, handle);
    try {
      for (let i = 0; i < outputs.length; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, outputs[i], 0);
      gl.drawBuffers(this.buffers[outputs.length]);
      this.check(owner);
      this.frames.set(key, { handle, outputs });
      return handle;
    } catch (error) {
      gl.deleteFramebuffer(handle);
      throw error;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  /** Only the destination of the final pass changes from tile to tile. */
  bindPage(page: WebGLTexture, layer: number, stride: number): void {
    const gl = this.gl;
    if (!this.pageFrame) {
      this.pageFrame = this.createFrame();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.pageFrame);
      gl.drawBuffers(this.buffers[3]);
    } else gl.bindFramebuffer(gl.FRAMEBUFFER, this.pageFrame);
    if (this.attachedPage === page && this.attachedLayer === layer) return;
    this.attachedPage = page;
    this.attachedLayer = layer;
    for (let i = 0; i < 3; i++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, page, 0, layer + i * stride);
    if (!this.pageVerified) {
      this.check('bake:page');
      this.pageVerified = true;
    }
  }

  end(): void {
    const gl = this.gl;
    // The atlas can release pages between work slices. Do not retain one through this framebuffer.
    if (this.attachedPage && !gl.isContextLost()) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.pageFrame!);
      for (let i = 0; i < 3; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, null, 0);
    }
    this.attachedPage = undefined;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  private createFrame(): WebGLFramebuffer {
    const gl = this.gl,
      frame = gl.createFramebuffer();
    if (!frame) throw new GroundStorageError(gl, 'bake:framebuffer', gl.isContextLost() ? 'lost' : 'create');
    return frame;
  }

  private check(owner: string): void {
    const gl = this.gl;
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new GroundStorageError(gl, owner, gl.isContextLost() ? 'lost' : 'incomplete');
  }

  release(texture: BakeTexture): void {
    for (const [key, frame] of this.frames) {
      if (!frame.outputs.includes(texture.handle)) continue;
      if (!this.gl.isContextLost()) this.gl.deleteFramebuffer(frame.handle);
      this.frames.delete(key);
    }
    releaseBakeTexture(this.gl, texture);
  }

  reclaim(now: number, over: boolean, pressure: boolean, maxRootSide: number, active: ReadonlySet<ScratchTarget>, trimImmediately: boolean): void {
    for (const [side, pool] of this.scratch) {
      for (const [key, target] of pool) {
        // A visible tile requires these attachments even when the atlas is
        // over budget. Rebuilding and synchronously validating them every
        // second stalls navigation. Keep the hot set through one reclaim
        // interval, except on a budget cut or an explicit storage refusal.
        if (over && side > maxRootSide) {
          if (!trimImmediately && active.has(target) && now - target.used < 1500) continue;
        } else if (active.has(target) || (!pressure && now - target.used < IDLE_RELEASE_MS)) continue;
        this.release(target.storage);
        pool.delete(key);
        this.scratchEpoch++;
      }
      if (!pool.size) this.scratch.delete(side);
    }
  }

  dispose(lost: boolean): void {
    if (!lost) {
      if (this.pageFrame) this.gl.deleteFramebuffer(this.pageFrame);
      for (const frame of this.frames.values()) this.gl.deleteFramebuffer(frame.handle);
    }
    this.pageFrame = this.attachedPage = undefined;
    this.frames.clear();
    for (const pool of this.scratch.values()) for (const { storage } of pool.values()) releaseBakeTexture(this.gl, storage);
    this.scratch.clear();
    const warm = this.warm;
    if (--warm.owners) return;
    if (warmByContext.get(this.gl) === warm) warmByContext.delete(this.gl);
    for (const texture of warm.targets.values()) releaseBakeTexture(this.gl, texture);
    for (const texture of warm.empty.values()) releaseBakeTexture(this.gl, texture);
    warm.targets.clear();
    warm.empty.clear();
  }
}
