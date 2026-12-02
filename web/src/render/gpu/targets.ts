/**
 * Checked creation of GPU storage: a texture, renderbuffer or buffer is charged to the context's ledger, created, given
 * its storage, and verified before its owner may record it. WebGL reports a failed allocation (out of memory, a size
 * past the limits) through the sticky error flags, not an exception, so the flags are read here: once before, to hand
 * an error someone else queued to the context (`GpuContext.noteUnattributed`) instead of blaming this owner, and once
 * after. Both reads are synchronous round trips, which is why they happen at allocation boundaries only (a new page,
 * a resize), never in a frame's draw or a tile's bake.
 *
 * Every failure deletes what was created and returns the charge, so the caller holds either a complete, charged object
 * or nothing.
 */
import { type Allocation, type AllocationRequest, type GpuFormat, type TextureShape } from './allocation';
import { gpuContext } from './context';

export type TargetFailure = 'lost' | 'limits' | 'budget' | 'create' | 'storage' | 'incomplete';

export type Created<T> = { ok: true; handle: T; allocation: Allocation } | { ok: false; reason: TargetFailure; code?: number };

export interface TextureRequest extends TextureShape {
  owner: string;
  priority?: AllocationRequest['priority'];
  /** A 2D texture, or a 2D array of `layers` (default: array when `layers` is given). */
  array?: boolean;
  /** Sampling; integer formats must use 'nearest'. 'mipmap' is trilinear over `levels`. Default 'linear'. */
  filter?: 'nearest' | 'linear' | 'mipmap';
}

export interface RenderbufferRequest {
  owner: string;
  priority?: AllocationRequest['priority'];
  format: GpuFormat;
  width: number;
  height: number;
  samples?: number;
}

export interface BufferRequest {
  owner: string;
  priority?: AllocationRequest['priority'];
  bytes: number;
  /** gl.ARRAY_BUFFER, gl.PIXEL_PACK_BUFFER... */
  target: number;
  /** gl.STATIC_DRAW, gl.STREAM_READ... */
  usage: number;
}

/** Reads every pending error flag; they were queued before the owner's operation, so they belong to the context. */
function handOverPendingErrors(gl: WebGL2RenderingContext): void {
  // Each call returns one flag; WebGL has at most a handful, the bound only guards a broken driver.
  for (let i = 0; i < 8; i++) {
    const code = gl.getError();
    if (code === gl.NO_ERROR) return;
    gpuContext(gl).noteUnattributed(code);
  }
}

/** Charges, creates and checks an object. `make` binds the handle, gives it storage and returns a failure when the request
 * cannot be met; `unbind` runs after it whatever happened. Any failure, an exception included, deletes the handle and
 * returns the charge before the result (or the exception) leaves. */
function created<T>(gl: WebGL2RenderingContext, request: AllocationRequest, object: { create(): T | null; make(handle: T): TargetFailure | undefined; unbind(): void; remove(handle: T): void }): Created<T> {
  if (gl.isContextLost()) return { ok: false, reason: 'lost' };
  const allocation = gpuContext(gl).ledger.charge(request);
  if (!allocation) return { ok: false, reason: 'budget' };
  let handle: T | null = null,
    kept = false;
  try {
    handOverPendingErrors(gl);
    handle = object.create();
    if (!handle) return { ok: false, reason: gl.isContextLost() ? 'lost' : 'create' };
    let refused: TargetFailure | undefined;
    try {
      refused = object.make(handle);
    } finally {
      object.unbind();
    }
    if (refused) return { ok: false, reason: gl.isContextLost() ? 'lost' : refused };
    const code = gl.getError();
    if (code !== gl.NO_ERROR) return { ok: false, reason: gl.isContextLost() ? 'lost' : 'storage', code };
    kept = true;
    return { ok: true, handle, allocation };
  } finally {
    if (!kept) {
      if (handle && !gl.isContextLost()) object.remove(handle);
      allocation.release();
    }
  }
}

export function createTexture(gl: WebGL2RenderingContext, request: TextureRequest): Created<WebGLTexture> {
  const array = request.array ?? request.layers !== undefined,
    target = array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D,
    levels = request.levels ?? 1;
  return created(gl, request, {
    create: () => gl.createTexture(),
    make(texture) {
      const limits = gpuContext(gl).limits();
      if (request.width > limits.maxTextureSize || request.height > limits.maxTextureSize || (array && (request.layers ?? 1) > limits.maxArrayLayers)) return 'limits';
      const filter = request.filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(target, texture);
      if (array) gl.texStorage3D(target, levels, gl[request.format], request.width, request.height, request.layers ?? 1);
      else gl.texStorage2D(target, levels, gl[request.format], request.width, request.height);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, request.filter === 'mipmap' ? gl.LINEAR_MIPMAP_LINEAR : filter);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return undefined;
    },
    unbind: () => gl.bindTexture(target, null),
    remove: texture => gl.deleteTexture(texture),
  });
}

export function createRenderbuffer(gl: WebGL2RenderingContext, request: RenderbufferRequest): Created<WebGLRenderbuffer> {
  const samples = request.samples ?? 1;
  return created(gl, request, {
    create: () => gl.createRenderbuffer(),
    make(renderbuffer) {
      const limits = gpuContext(gl).limits();
      if (request.width > limits.maxRenderbufferSize || request.height > limits.maxRenderbufferSize || samples > limits.maxSamples) return 'limits';
      gl.bindRenderbuffer(gl.RENDERBUFFER, renderbuffer);
      if (samples > 1) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl[request.format], request.width, request.height);
      else gl.renderbufferStorage(gl.RENDERBUFFER, gl[request.format], request.width, request.height);
      return undefined;
    },
    unbind: () => gl.bindRenderbuffer(gl.RENDERBUFFER, null),
    remove: renderbuffer => gl.deleteRenderbuffer(renderbuffer),
  });
}

export function createBuffer(gl: WebGL2RenderingContext, request: BufferRequest): Created<WebGLBuffer> {
  return created(gl, request, {
    create: () => gl.createBuffer(),
    make(buffer) {
      gl.bindBuffer(request.target, buffer);
      gl.bufferData(request.target, request.bytes, request.usage);
      return undefined;
    },
    unbind: () => gl.bindBuffer(request.target, null),
    remove: buffer => gl.deleteBuffer(buffer),
  });
}

/** Whether `framebuffer`, with its attachments set, is complete. A synchronous query: ask it when attachments change
 * (a new target, a resize), never per draw. Leaves `framebuffer` bound to FRAMEBUFFER. */
export function framebufferComplete(gl: WebGL2RenderingContext, framebuffer: WebGLFramebuffer): boolean {
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
}

/** Runs `work` and returns the GL error it raised (`gl.NO_ERROR` when none); errors queued before it go to the context.
 * Two synchronous reads, like the constructors above: for rare publication points (a revision's root), not per draw. */
export function checkedRun(gl: WebGL2RenderingContext, work: () => void): number {
  handOverPendingErrors(gl);
  work();
  return gl.getError();
}
