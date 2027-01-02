import { checkedRun, type Created } from '../gpu/targets';

export type WorldTexture = Extract<Created<WebGLTexture>, { ok: true }>;

export function releaseWorldTexture(gl: WebGL2RenderingContext, texture: WorldTexture, lost = gl.isContextLost()): void {
  if (!lost && !texture.allocation.released) gl.deleteTexture(texture.handle);
  texture.allocation.release();
}

/** Runs an upload of raw texels from a work slice and puts back what other layers left in use: the texture unit, its texture and the unpacking rules. */
export function keepingUploadState<T>(gl: WebGL2RenderingContext, upload: () => T): T {
  // createTexture uses unit zero.
  const active = gl.getParameter(gl.ACTIVE_TEXTURE);
  gl.activeTexture(gl.TEXTURE0);
  const previous = gl.getParameter(gl.TEXTURE_BINDING_2D);
  const unpack = gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING);
  const names = [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS];
  const saved = names.map(name => Number(gl.getParameter(name)));
  try {
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    for (const name of names) gl.pixelStorei(name, name === gl.UNPACK_COLORSPACE_CONVERSION_WEBGL ? gl.NONE : 0);
    return upload();
  } finally {
    names.forEach((name, i) => gl.pixelStorei(name, saved[i]));
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, unpack);
    gl.bindTexture(gl.TEXTURE_2D, previous);
    gl.activeTexture(active);
  }
}

/** Check uploads and copies at storage boundaries, away from steady-state draws. */
export function checkWorldUpload(gl: WebGL2RenderingContext, action: string, upload: () => void): void {
  const error = checkedRun(gl, upload);
  if (error !== gl.NO_ERROR || gl.isContextLost()) throw new Error(`${action}: WebGL context error 0x${error.toString(16)}`);
}
