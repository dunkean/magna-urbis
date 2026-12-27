/**
 * Software WebGL rasterizers (SwiftShader, llvmpipe, softpipe, Microsoft Basic Render / WARP), matched on the
 * unmasked renderer name. They are refused wherever a Canvas 2D or fallback path exists: measured 2 to 10 times slower
 * than Canvas 2D for the town plan, and slower than the fallback view for the compositor. Users: the vector engine's
 * tile rasterizer (gpu/tileRasterizer.ts), the live compositor, the town's WebGL renderer.
 */
export const SOFTWARE_GL = /swiftshader|llvmpipe|softpipe|basic render|microsoft warp|software/i;
/** The map has a hardware context again after its simplified drawing. */
export const WEBGL_BACK_EVENT = 'v2-webgl-back';
/** Whether the browser gives a hardware WebGL2 context now: it can refuse one for a while after the card has failed. */
export function hardwareWebgl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info'),
      name = String((info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : undefined) || gl.getParameter(gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return !!name && !SOFTWARE_GL.test(name);
  } catch {
    return false;
  }
}
