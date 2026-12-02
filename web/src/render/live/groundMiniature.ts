/**
 * The miniature of the live ground: a copy of the root's albedo plane for the overview (MaterialGroundTiles.rootBaked),
 * read without stalling a frame. The copy goes into one pixel-pack buffer with a fence after it; a later work slice
 * polls the fence and reads the buffer once the GPU wrote it. A `readPixels` into client memory would instead wait for
 * every command queued before it, the root's whole bake included.
 *
 * One copy at a time: a newer root cancels the copy in flight, so a late copy of a replaced revision is never
 * delivered, and the consumer keeps its last valid miniature until the next one arrives. The buffer is charged to the
 * ledger as `ground:miniature`.
 */
import type { Allocation } from '../gpu/allocation';
import { createBuffer } from '../gpu/targets';
import { deleteFence, insertFence, pollFence, type GpuFence } from '../gpu/submission';

export interface MiniatureCopy {
  revision: number;
  albedo: Uint8Array;
  side: number;
}

export class GroundMiniature {
  private buffer?: { handle: WebGLBuffer; allocation: Allocation; bytes: number };
  private copy?: { revision: number; side: number; fence: GpuFence };

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** A copy is in flight. */
  get pending(): boolean {
    return !!this.copy;
  }

  /** Queues the copy of plane 0 of `layer` of `page` (`side` texels square) for `revision`; false when the staging buffer
   * cannot be made (the miniature is then skipped, the root is shown regardless). */
  start(page: WebGLTexture, layer: number, side: number, revision: number): boolean {
    const gl = this.gl,
      bytes = side * side * 4;
    this.cancel();
    if (this.buffer && this.buffer.bytes !== bytes) this.dropBuffer();
    if (!this.buffer) {
      const made = createBuffer(gl, { owner: 'ground:miniature', priority: 'optional', bytes, target: gl.PIXEL_PACK_BUFFER, usage: gl.STREAM_READ });
      if (!made.ok) return false;
      this.buffer = { handle: made.handle, allocation: made.allocation, bytes };
    }
    const framebuffer = gl.createFramebuffer();
    if (!framebuffer) return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, page, 0, layer);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer.handle);
    gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    this.copy = { revision, side, fence: insertFence(gl) };
    return true;
  }

  /** The finished copy, once; undefined while it is pending, or when it failed or its context was lost (dropped). */
  poll(): MiniatureCopy | undefined {
    const copy = this.copy,
      gl = this.gl;
    if (!copy || !this.buffer) return undefined;
    const state = pollFence(gl, copy.fence);
    if (state === 'pending') return undefined;
    this.cancel();
    if (state !== 'signaled') return undefined;
    const albedo = new Uint8Array(copy.side * copy.side * 4);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer.handle);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, albedo);
    // Lost by the read itself: what it returned is not the root.
    if (gl.isContextLost()) return undefined;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return { revision: copy.revision, albedo, side: copy.side };
  }

  /** Forgets the copy in flight (a newer root, a disposal). */
  cancel(): void {
    if (this.copy) deleteFence(this.gl, this.copy.fence);
    this.copy = undefined;
  }

  release(): void {
    this.cancel();
    this.dropBuffer();
  }

  /** The context was lost: the buffer and fence died with it, the ledger was cleared. */
  forget(): void {
    this.copy = this.buffer = undefined;
  }

  private dropBuffer(): void {
    if (!this.buffer) return;
    if (!this.gl.isContextLost()) this.gl.deleteBuffer(this.buffer.handle);
    this.buffer.allocation.release();
    this.buffer = undefined;
  }
}
