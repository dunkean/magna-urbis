import { checkedRun, type Created } from '../gpu/targets';

export type WorldTexture = Extract<Created<WebGLTexture>, { ok: true }>;

export function releaseWorldTexture(gl: WebGL2RenderingContext, texture: WorldTexture, lost = gl.isContextLost()): void {
  if (!lost && !texture.allocation.released) gl.deleteTexture(texture.handle);
  texture.allocation.release();
}

/** Check uploads and copies at storage boundaries, away from steady-state draws. */
export function checkWorldUpload(gl: WebGL2RenderingContext, action: string, upload: () => void): void {
  const error = checkedRun(gl, upload);
  if (error !== gl.NO_ERROR || gl.isContextLost()) throw new Error(`${action}: WebGL context error 0x${error.toString(16)}`);
}
