/**
 * One linked WebGL2 program of the vector rasterizer (sources: shaders.ts), with its uniform locations.
 *
 * Two ways to make one:
 * - `Program.link`: compiled, linked and checked at once (the tile rasterizer, and a program a replay needs before
 *   `warm` made it). Each check waits for the graphics process.
 * - `Program.start`: compile and link are only started; nothing is read back, so nothing waits. `settle` checks the
 *   result later and reads every active uniform location once, from the live layer's `work` (liveRasterizer.ts
 *   `warm`): a frame then never asks the context anything (each query waits for the graphics process).
 */
import { GpuRasterError, type Mat } from './contract';
import { SHADERS, type ProgramKind } from './shaders';
import { noteProgramDone, noteProgramStart, type DisplayProgram } from '../displayReport';
import type { VectorCommands } from './resources';

export class Program {
  /** The uViewport this program holds (uniforms belong to the program: set again only when the target size changes). */
  viewW = -1;
  viewH = -1;
  matrix?: Mat;
  private locations = new Map<string, WebGLUniformLocation | null>();
  /** Every active uniform location is known (`settle`): `u` never asks the context again. */
  private resolved = false;
  private disposed = false;

  private constructor(
    private gl: WebGL2RenderingContext,
    readonly handle: WebGLProgram,
    /** A started program keeps its shaders until its link is checked (`settle`). */
    private unchecked: { vertex: WebGLShader; fragment: WebGLShader } | null,
  ) {}

  /** Compiled, linked and checked now. */
  static link(gl: WebGL2RenderingContext, kind: ProgramKind): Program {
    const [vs, fs] = SHADERS[kind];
    const compile = (type: number, source: string): WebGLShader => {
      const s = gl.createShader(type);
      if (!s) throw new GpuRasterError('Cannot allocate vector shader');
      try {
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new GpuRasterError(`Vector shader: ${gl.getShaderInfoLog(s)}`);
        return s;
      } catch (error) {
        gl.deleteShader(s);
        throw error;
      }
    };
    const vertex = compile(gl.VERTEX_SHADER, vs);
    let fragment: WebGLShader | null = null,
      handle: WebGLProgram | null = null;
    try {
      fragment = compile(gl.FRAGMENT_SHADER, fs);
      handle = gl.createProgram();
      if (!handle) throw new GpuRasterError('Cannot allocate vector program');
      gl.attachShader(handle, vertex);
      gl.attachShader(handle, fragment);
      gl.linkProgram(handle);
      if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) throw new GpuRasterError(`Vector link: ${gl.getProgramInfoLog(handle)}`);
      gl.detachShader(handle, vertex);
      gl.detachShader(handle, fragment);
      return new Program(gl, handle, null);
    } catch (error) {
      if (handle) gl.deleteProgram(handle);
      throw error;
    } finally {
      gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
    }
  }

  /** Compile and link started, nothing read back: `settle` checks it later. */
  static start(gl: WebGL2RenderingContext, kind: ProgramKind, commands: VectorCommands): Program {
    const [vs, fs] = SHADERS[kind];
    let vertex: WebGLShader | null = null,
      fragment: WebGLShader | null = null,
      handle: WebGLProgram | null = null;
    try {
      vertex = gl.createShader(gl.VERTEX_SHADER);
      fragment = gl.createShader(gl.FRAGMENT_SHADER);
      handle = gl.createProgram();
      if (!vertex || !fragment || !handle) throw new GpuRasterError('Cannot allocate vector program');
      gl.shaderSource(vertex, vs);
      gl.compileShader(vertex);
      commands.submitted++;
      gl.shaderSource(fragment, fs);
      gl.compileShader(fragment);
      gl.attachShader(handle, vertex);
      gl.attachShader(handle, fragment);
      const note = noteProgramStart('vector', kind);
      gl.linkProgram(handle);
      const program = new Program(gl, handle, { vertex, fragment });
      program.note = note;
      return program;
    } catch (error) {
      gl.deleteProgram(handle);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      throw error;
    }
  }
  /** Compile time of a started program, for the display report (render/displayReport.ts). */
  private note?: DisplayProgram;

  /** False while a started program is not checked yet. */
  get ready(): boolean {
    return !this.unchecked && !this.disposed;
  }
  /** A started program: true once it is linked, checked and all its uniform locations are read. With `parallel`
   * (KHR_parallel_shader_compile) it answers false, without waiting, while the driver still works; without, the
   * check waits for the link. Throws when the program failed. */
  settle(parallel: { readonly COMPLETION_STATUS_KHR: number } | null): boolean {
    const held = this.unchecked,
      gl = this.gl;
    if (this.disposed) throw new GpuRasterError('Vector program was released');
    if (!held) return true;
    try {
      if (parallel && !gl.getProgramParameter(this.handle, parallel.COMPLETION_STATUS_KHR)) return false;
      if (!gl.getProgramParameter(this.handle, gl.LINK_STATUS)) throw new GpuRasterError(`Vector link: ${gl.getProgramInfoLog(this.handle) || gl.getShaderInfoLog(held.vertex) || gl.getShaderInfoLog(held.fragment) || 'unknown'}`);
      gl.detachShader(this.handle, held.vertex);
      gl.detachShader(this.handle, held.fragment);
      gl.deleteShader(held.vertex);
      gl.deleteShader(held.fragment);
      this.unchecked = null;
      // Resolve locations during work so a frame never waits for a lookup.
      const count = Number(gl.getProgramParameter(this.handle, gl.ACTIVE_UNIFORMS)) || 0;
      for (let i = 0; i < count; i++) {
        const info = gl.getActiveUniform(this.handle, i);
        if (info) this.locations.set(info.name, gl.getUniformLocation(this.handle, info.name));
      }
      this.resolved = true;
      noteProgramDone(this.note);
      return true;
    } catch (error) {
      noteProgramDone(this.note, String(error));
      this.dispose();
      throw error;
    }
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.gl.deleteProgram(this.handle);
    if (this.unchecked) {
      this.gl.deleteShader(this.unchecked.vertex);
      this.gl.deleteShader(this.unchecked.fragment);
      this.unchecked = null;
    }
  }
  u(name: string): WebGLUniformLocation | null {
    // Resolved: an unknown name is a uniform the compiler removed (no location), as the query would answer.
    if (this.resolved) return this.locations.get(name) ?? null;
    if (!this.locations.has(name)) this.locations.set(name, this.gl.getUniformLocation(this.handle, name));
    return this.locations.get(name) ?? null;
  }
}
