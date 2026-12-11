/**
 * The ledger and device limits bound allocation requests before submission. The runtime checks null handles, lost
 * contexts and new framebuffer attachments. `?debug=gl` additionally checks sticky error flags at allocation and
 * upload boundaries, where stale errors can be separated from the owner's commands.
 */
import { fullMipLevels, type Allocation, type AllocationRequest, type GpuFormat, type TextureShape } from './allocation';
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
  /** Maximum anisotropic taps, where EXT_texture_filter_anisotropic exists (bounded by the device). */
  anisotropy?: number;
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

/** Charges, creates and checks an object. `make` binds the handle, gives it storage and returns a failure when the request
 * cannot be met; `unbind` runs after it whatever happened. Any failure, an exception included, deletes the handle and
 * returns the charge before the result (or the exception) leaves. */
function created<T>(gl: WebGL2RenderingContext, request: AllocationRequest, object: { create(): T | null; make(handle: T): TargetFailure | undefined; unbind(): void; remove(handle: T): void }): Created<T> {
  if (gl.isContextLost()) return { ok: false, reason: 'lost' };
  const context = gpuContext(gl);
  const allocation = context.ledger.charge(request);
  if (!allocation) return { ok: false, reason: 'budget' };
  let handle: T | null = null,
    kept = false;
  try {
    context.drainDebugErrors();
    handle = object.create();
    if (!handle) return { ok: false, reason: gl.isContextLost() ? 'lost' : 'create' };
    let refused: TargetFailure | undefined;
    try {
      refused = object.make(handle);
    } finally {
      object.unbind();
    }
    if (gl.isContextLost() || allocation.generation !== context.ledger.generation) return { ok: false, reason: 'lost' };
    if (refused) return { ok: false, reason: refused };
    const code = context.readDebugError();
    if (code !== gl.NO_ERROR) return { ok: false, reason: gl.isContextLost() ? 'lost' : 'storage', code };
    kept = true;
    return { ok: true, handle, allocation };
  } finally {
    if (!kept) {
      if (handle && !gl.isContextLost() && allocation.generation === context.ledger.generation) object.remove(handle);
      allocation.release();
    }
  }
}

const positiveInt = (value: number): boolean => Number.isSafeInteger(value) && value > 0;

export function createTexture(gl: WebGL2RenderingContext, request: TextureRequest): Created<WebGLTexture> {
  const array = request.array ?? request.layers !== undefined,
    target = array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D,
    levels = request.levels ?? 1,
    layers = request.layers ?? 1;
  if (!positiveInt(request.width) || !positiveInt(request.height) || !positiveInt(layers) || !positiveInt(levels) || levels > fullMipLevels(request.width, request.height)) return { ok: false, reason: 'limits' };
  return created(gl, request, {
    create: () => gl.createTexture(),
    make(texture) {
      const limits = gpuContext(gl).limits();
      if (request.width > limits.maxTextureSize || request.height > limits.maxTextureSize || (array && layers > limits.maxArrayLayers)) return 'limits';
      const filter = request.filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(target, texture);
      if (array) gl.texStorage3D(target, levels, gl[request.format], request.width, request.height, layers);
      else gl.texStorage2D(target, levels, gl[request.format], request.width, request.height);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, request.filter === 'mipmap' ? gl.LINEAR_MIPMAP_LINEAR : filter);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const anisotropic = request.anisotropy ? gl.getExtension('EXT_texture_filter_anisotropic') : null;
      if (anisotropic) gl.texParameterf(target, anisotropic.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(request.anisotropy!, Number(gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT))));
      return undefined;
    },
    unbind: () => gl.bindTexture(target, null),
    remove: texture => gl.deleteTexture(texture),
  });
}

export function createRenderbuffer(gl: WebGL2RenderingContext, request: RenderbufferRequest): Created<WebGLRenderbuffer> {
  const samples = request.samples ?? 1;
  if (!positiveInt(request.width) || !positiveInt(request.height) || !positiveInt(samples)) return { ok: false, reason: 'limits' };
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
  if (!Number.isSafeInteger(request.bytes) || request.bytes < 0) return { ok: false, reason: 'limits' };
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
  if (gl.isContextLost()) return false;
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
}

/** Runs `work` and detects context loss. Only GL diagnostics read and attribute error flags. */
export function checkedRun(gl: WebGL2RenderingContext, work: () => void): number {
  const context = gpuContext(gl);
  const generation = context.generation;
  if (gl.isContextLost()) return gl.CONTEXT_LOST_WEBGL;
  context.drainDebugErrors();
  work();
  return gl.isContextLost() || context.generation !== generation ? gl.CONTEXT_LOST_WEBGL : context.readDebugError();
}
