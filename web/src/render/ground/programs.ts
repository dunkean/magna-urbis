import type { GroundUniformValue } from './module';

/** The full-target strip every ground pass draws with (no attributes). */
export const BAKE_VERTEX = '#version 300 es\nvoid main() {\n  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);\n  gl_Position = vec4(c * 2.0 - 1.0, 0.0, 1.0);\n}\n';

interface ActiveUniform {
  location: WebGLUniformLocation;
  type: number;
}

export interface GroundSampler {
  name: string;
  unit: number;
  location: WebGLUniformLocation;
  type: number;
}

export interface GroundProgram {
  handle: WebGLProgram;
  pending?: { vertex: WebGLShader; fragment: WebGLShader };
  failed?: boolean;
  uniforms: Map<string, ActiveUniform>;
  bound?: object;
  samplers?: readonly GroundSampler[];
  warmed: Set<string>;
}

const caches = new WeakMap<WebGL2RenderingContext, GroundPrograms>();

export function acquireGroundPrograms(gl: WebGL2RenderingContext, generation: number): GroundPrograms {
  let cache = caches.get(gl);
  if (!cache || cache.generation !== generation) caches.set(gl, (cache = new GroundPrograms(gl, generation)));
  cache.users++;
  return cache;
}

/** Every pass has the same vertex shader. Exact fragment source completes the program cache key. */
export class GroundPrograms {
  readonly parallel: { COMPLETION_STATUS_KHR: number } | null;
  private readonly programs = new Map<string, GroundProgram>();
  users = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly generation: number,
  ) {
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
  }

  start(source: string, submitted: () => void): GroundProgram {
    const shared = this.programs.get(source);
    if (shared) return shared;
    const gl = this.gl;
    let vertex: WebGLShader | null = null;
    let fragment: WebGLShader | null = null;
    let handle: WebGLProgram | null = null;
    try {
      vertex = gl.createShader(gl.VERTEX_SHADER);
      fragment = gl.createShader(gl.FRAGMENT_SHADER);
      handle = gl.createProgram();
      if (!vertex || !fragment || !handle) throw new Error('Could not allocate ground program and shaders');
      submitted();
      gl.shaderSource(vertex, BAKE_VERTEX);
      gl.compileShader(vertex);
      gl.shaderSource(fragment, source);
      gl.compileShader(fragment);
      gl.attachShader(handle, vertex);
      gl.attachShader(handle, fragment);
      gl.linkProgram(handle);
      const program: GroundProgram = { handle, pending: { vertex, fragment }, uniforms: new Map(), warmed: new Set() };
      this.programs.set(source, program);
      return program;
    } catch (error) {
      if (vertex) gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
      if (handle) gl.deleteProgram(handle);
      throw error;
    }
  }

  settle(program: GroundProgram, name: string): 'done' | 'pending' | 'failed' {
    const { handle, pending } = program;
    if (!pending) return program.failed ? 'failed' : 'done';
    const gl = this.gl;
    if (this.parallel && !gl.getProgramParameter(handle, this.parallel.COMPLETION_STATUS_KHR)) return 'pending';
    const linked = !!gl.getProgramParameter(handle, gl.LINK_STATUS);
    const log = linked ? '' : gl.getShaderInfoLog(pending.fragment) || gl.getProgramInfoLog(handle) || 'unknown';
    this.deleteShaders(program);
    if (!linked) {
      if (!gl.isContextLost()) console.warn(`Ground bake program ${name} failed`, log);
      gl.deleteProgram(handle);
      program.failed = true;
      return 'failed';
    }
    const count = Number(gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS)) || 0;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(handle, i);
      const location = info && gl.getUniformLocation(handle, info.name);
      if (info && location) program.uniforms.set(info.name.replace(/\[0\]$/, ''), { location, type: info.type });
    }
    return 'done';
  }

  private deleteShaders(program: GroundProgram): void {
    if (!program.pending) return;
    this.gl.deleteShader(program.pending.vertex);
    this.gl.deleteShader(program.pending.fragment);
    program.pending = undefined;
  }

  release(lost: boolean): void {
    if (--this.users) return;
    if (caches.get(this.gl) === this) caches.delete(this.gl);
    if (!lost) {
      for (const program of this.programs.values()) {
        this.deleteShaders(program);
        if (!program.failed) this.gl.deleteProgram(program.handle);
      }
    }
    this.programs.clear();
  }
}

/** Unused uniforms are absent from reflection. */
export function setGroundUniform(gl: WebGL2RenderingContext, program: GroundProgram, name: string, value: GroundUniformValue): void {
  const active = program.uniforms.get(name);
  if (!active) return;
  const { location, type } = active;
  const values = typeof value === 'number' ? [value] : [...value];
  switch (type) {
    case gl.FLOAT:
      return gl.uniform1fv(location, values);
    case gl.FLOAT_VEC2:
      return gl.uniform2fv(location, values);
    case gl.FLOAT_VEC3:
      return gl.uniform3fv(location, values);
    case gl.FLOAT_VEC4:
      return gl.uniform4fv(location, values);
    case gl.INT:
    case gl.BOOL:
      return gl.uniform1iv(location, values);
    case gl.INT_VEC2:
    case gl.BOOL_VEC2:
      return gl.uniform2iv(location, values);
    case gl.INT_VEC3:
    case gl.BOOL_VEC3:
      return gl.uniform3iv(location, values);
    case gl.INT_VEC4:
    case gl.BOOL_VEC4:
      return gl.uniform4iv(location, values);
    case gl.UNSIGNED_INT:
      return gl.uniform1uiv(location, values);
    case gl.UNSIGNED_INT_VEC4:
      return gl.uniform4uiv(location, values);
    case gl.FLOAT_MAT3:
      return gl.uniformMatrix3fv(location, false, values);
    case gl.FLOAT_MAT4:
      return gl.uniformMatrix4fv(location, false, values);
  }
}
