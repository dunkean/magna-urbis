import { gpuContext } from '../gpu/context';
import { GpuStageError, type GpuStage } from '../gpu/submission';
import { createTexture, type Created, type TargetFailure, type TextureRequest } from '../gpu/targets';

export type BakeTexture = Extract<Created<WebGLTexture>, { ok: true }>;

export class GroundStorageError extends GpuStageError {
  constructor(
    gl: WebGL2RenderingContext,
    owner: string,
    readonly reason: TargetFailure,
    code?: number,
    stage: GpuStage = 'allocate',
  ) {
    super(stage, owner, `Ground ${owner} failed (${reason}${code === undefined ? '' : `, WebGL 0x${code.toString(16)}`})`, gpuContext(gl).generation, undefined, code);
  }
}

export function allocateBakeTexture(gl: WebGL2RenderingContext, request: TextureRequest): BakeTexture {
  const result = createTexture(gl, { filter: 'nearest', ...request });
  if (!result.ok) throw new GroundStorageError(gl, request.owner, result.reason, result.code);
  return result;
}

export function releaseBakeTexture(gl: WebGL2RenderingContext, texture: BakeTexture): void {
  const allocation = texture.allocation;
  if (allocation.released) return;
  if (!gl.isContextLost() && gpuContext(gl).ledger.generation === allocation.generation) gl.deleteTexture(texture.handle);
  allocation.release();
}

/** Storage and staged subimage uploads are separate batches. Attribute earlier GL errors to the context. */
export function beginCheckedBatch(gl: WebGL2RenderingContext): void {
  for (let i = 0; i < 8; i++) {
    const code = gl.getError();
    if (code === gl.NO_ERROR) return;
    gpuContext(gl).noteUnattributed(code);
  }
}

export function checkBatch(gl: WebGL2RenderingContext, owner: string, stage: GpuStage, code = gl.getError()): void {
  if (gl.isContextLost()) throw new GroundStorageError(gl, owner, 'lost', undefined, stage);
  if (code !== gl.NO_ERROR) throw new GroundStorageError(gl, owner, 'storage', code, stage);
}
