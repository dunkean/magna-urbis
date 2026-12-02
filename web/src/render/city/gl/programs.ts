/**
 * WebGL2 program creation for the GPU town: at once (the renderer's own canvas) or without blocking (a shared
 * context: compiles and links issued together, polled through KHR_parallel_shader_compile). Used by renderer.ts and
 * by the live town layer for its own programs.
 */
// walls hook (cityWalls.ts)

type Uniforms = Record<string, WebGLUniformLocation | null>;
export interface Program {
  program: WebGLProgram;
  u: Uniforms;
}
/** Non-blocking program creation (shared context): `startProgram` issues the compiles and the link and reads nothing
 * back; `programLinked` polls KHR_parallel_shader_compile (`parallel` false: true at once, the caller then links one
 * program per call); `finishProgram` reads the link status and the uniform locations, once linked. */
export interface PendingProgram {
  program: WebGLProgram;
  shaders: WebGLShader[];
}
export function startProgram(gl: WebGL2RenderingContext, vs: string, fs: string): PendingProgram {
  const program = gl.createProgram()!,
    shaders: WebGLShader[] = [];
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    shaders.push(shader);
  }
  gl.linkProgram(program);
  return { program, shaders };
}
const COMPLETION_STATUS_KHR = 0x91b1;
export const programLinked = (gl: WebGL2RenderingContext, p: PendingProgram, parallel: boolean): boolean => !parallel || !!gl.getProgramParameter(p.program, COMPLETION_STATUS_KHR);
/** Deletes a program whose link has not been finished, with its shaders: an abandoned or failed start leaks nothing. */
export function deletePending(gl: WebGL2RenderingContext, p: PendingProgram): void {
  for (const s of p.shaders) gl.deleteShader(s);
  gl.deleteProgram(p.program);
}
/** Reads the link status and the uniform locations. A failed link releases the program and its shaders before throwing. */
export function finishProgram(gl: WebGL2RenderingContext, p: PendingProgram): Program {
  if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) {
    const log = `cityGl link: ${gl.getProgramInfoLog(p.program)} ${p.shaders.map(s => gl.getShaderInfoLog(s) ?? '').join(' ')}`;
    deletePending(gl, p);
    throw new Error(log);
  }
  for (const s of p.shaders) {
    gl.detachShader(p.program, s);
    gl.deleteShader(s);
  }
  const u: Uniforms = {},
    n = gl.getProgramParameter(p.program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p.program, i)!;
    u[info.name] = gl.getUniformLocation(p.program, info.name);
  }
  return { program: p.program, u };
}
/** Blocking creation (the renderer's own canvas): the same start and finish, read back at once. */
export const compile = (gl: WebGL2RenderingContext, vs: string, fs: string): Program => finishProgram(gl, startProgram(gl, vs, fs));
