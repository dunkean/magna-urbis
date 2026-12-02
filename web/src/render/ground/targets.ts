import { shapeBytes, type GpuFormat } from '../gpu/allocation';
import { gpuContext } from '../gpu/context';
import { framebufferComplete } from '../gpu/targets';
import type { GroundTargetFormat } from './assemble';
import type { ScratchSlot } from './scratch';
import { allocateBakeTexture, GroundStorageError, releaseBakeTexture, type BakeTexture } from './storage';

export interface Attachment {
  texture: WebGLTexture;
  layer: number;
}

export const colorAttachment = (texture: BakeTexture): Attachment => ({ texture: texture.handle, layer: -1 });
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
  sets: Map<string, readonly Attachment[]>;
}

const warmByContext = new WeakMap<WebGL2RenderingContext, WarmStorage>();

/** Reuses attachment sets across families. The framebuffer itself never owns their storage. */
export class BakeTargets {
  private readonly scratch = new Map<number, Map<string, ScratchTarget>>();
  private readonly warm: WarmStorage;
  private readonly pages = new WeakMap<WebGLTexture, number>();
  private readonly scratchGroups = new WeakMap<WebGLTexture, Set<string>>();
  private readonly scratchIds = new WeakMap<WebGLTexture, number>();
  private nextScratchId = 0;
  private readonly buffers: number[][];
  private framebuffer?: WebGLFramebuffer;
  scratchEpoch = 0;
  submissionCount = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {
    const generation = gpuContext(gl).generation;
    let warm = warmByContext.get(gl);
    if (!warm || warm.generation !== generation) warmByContext.set(gl, (warm = { generation, owners: 0, targets: new Map(), empty: new Map(), sets: new Map() }));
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

  warmSet(signature: string, formats: readonly GroundTargetFormat[]): readonly Attachment[] {
    const compatible = this.warm.sets.get(signature);
    if (compatible) return compatible;
    const candidates = new Map<string, BakeTexture>();
    try {
      const targets = formats.map((format, index) => {
        const key = scratchKey({ format, index });
        const held = this.warm.targets.get(key);
        if (held) return colorAttachment(held);
        const storage = this.create('bake:warm', format, 1);
        candidates.set(key, storage);
        return colorAttachment(storage);
      });
      this.verify(targets, 'bake:warm');
      for (const [key, storage] of candidates) this.warm.targets.set(key, storage);
      this.warm.sets.set(signature, targets);
      return targets;
    } catch (error) {
      for (const storage of candidates.values()) releaseBakeTexture(this.gl, storage);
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
      for (const { storage } of candidates.values()) releaseBakeTexture(this.gl, storage);
      throw error;
    }
  }

  /** Layers of an immutable page have the same size and format. The supplied stride distinguishes its layout. */
  verifyPage(page: WebGLTexture, stride: number, targets: readonly Attachment[]): void {
    if (this.pages.get(page) === stride) return;
    this.verify(targets, 'bake:page');
    this.pages.set(page, stride);
  }

  verifyScratch(targets: readonly Attachment[]): void {
    const first = targets[0].texture;
    let checked = this.scratchGroups.get(first);
    if (!checked) this.scratchGroups.set(first, (checked = new Set()));
    const key = targets
      .map(({ texture }) => {
        let id = this.scratchIds.get(texture);
        if (id === undefined) this.scratchIds.set(texture, (id = ++this.nextScratchId));
        return id;
      })
      .join(',');
    if (checked.has(key)) return;
    this.verify(targets, 'bake:scratch');
    if (checked.size >= 64) checked.clear();
    checked.add(key);
  }

  verify(targets: readonly Attachment[], owner: string): void {
    const gl = this.gl;
    this.bind(targets);
    try {
      if (!framebufferComplete(gl, this.framebuffer!)) throw new GroundStorageError(gl, owner, gl.isContextLost() ? 'lost' : 'incomplete');
    } finally {
      this.detach(targets.length);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  bind(targets: readonly Attachment[]): void {
    const gl = this.gl;
    this.framebuffer ??= gl.createFramebuffer() ?? undefined;
    if (!this.framebuffer) throw new GroundStorageError(gl, 'bake:framebuffer', gl.isContextLost() ? 'lost' : 'create');
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    try {
      for (let i = 0; i < targets.length; i++) {
        const { texture, layer } = targets[i];
        if (layer < 0) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
        else gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, texture, 0, layer);
      }
      gl.drawBuffers(this.buffers[targets.length]);
    } catch (error) {
      this.detach(targets.length);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      throw error;
    }
  }

  detach(count: number): void {
    const gl = this.gl;
    for (let i = 0; i < count; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, null, 0);
  }

  reclaim(now: number, over: boolean, pressure: boolean, maxRootSide: number, active: ReadonlySet<ScratchTarget>): void {
    for (const [side, pool] of this.scratch) {
      for (const [key, target] of pool) {
        if (!(over && side > maxRootSide) && (active.has(target) || (!pressure && now - target.used < IDLE_RELEASE_MS))) continue;
        releaseBakeTexture(this.gl, target.storage);
        pool.delete(key);
        this.scratchEpoch++;
      }
      if (!pool.size) this.scratch.delete(side);
    }
  }

  dispose(lost: boolean): void {
    if (this.framebuffer && !lost) this.gl.deleteFramebuffer(this.framebuffer);
    this.framebuffer = undefined;
    for (const pool of this.scratch.values()) for (const { storage } of pool.values()) releaseBakeTexture(this.gl, storage);
    this.scratch.clear();
    const warm = this.warm;
    if (--warm.owners) return;
    if (warmByContext.get(this.gl) === warm) warmByContext.delete(this.gl);
    for (const texture of warm.targets.values()) releaseBakeTexture(this.gl, texture);
    for (const texture of warm.empty.values()) releaseBakeTexture(this.gl, texture);
    warm.targets.clear();
    warm.empty.clear();
    warm.sets.clear();
  }
}
