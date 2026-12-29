/**
 * The GPU side of the terrain of the world view (contract.ts): the one grid mesh every square of the map is drawn
 * with, the program that displaces and drapes it (terrainShader.ts), and the list of squares of a frame as instances.
 * Built once per context by the draped ground (drapedGround.ts), which fills the instances and the uniforms.
 */
import { LATTICE, MAX_PATCHES } from './patches';
import { CLIFF_VS, terrainFragment, TERRAIN_VS } from './terrainShader';
import { noteMaterialLightLink, materialLightUniforms } from '../live/materialLight';
import { startVolumeProgram, uniformsOf, volumeProgramLinked } from './volumes';

/** Floats of an instance: aSquare (4), aTile (3), aDrape (4), aSplit (2: split, crown cut). */
export const SQUARE_FLOATS = 13;
const INDICES = LATTICE * LATTICE * 6;
export const SQUARE_TRIANGLES = LATTICE * LATTICE * 2;

export const TERRAIN_UNIFORMS = [
  'uProjection',
  'uAnchor',
  'uTarget',
  'uEye',
  'uLevel',
  'uGrid',
  'uShore',
  'uHeights',
  'uTiles',
  'uDrape',
  'uSurveyContour',
  'uSurveyInk',
  'uCanopyOverDrape',
  'uCloseTerrain',
  'uCliff',
  'uRock',
  'uMass',
  'uCrownReach',
  'uShape',
  'uShapeIndex',
  'uShapeSide',
  'uSqueeze',
  'uSqueezeSide',
  'uAir',
  'uHaze',
  'uCave',
  'uCaveLamps',
  'uCaveLampCount',
] as const;
type UniformName = (typeof TERRAIN_UNIFORMS)[number];
export type TerrainUniforms = Record<UniformName, WebGLUniformLocation | null>;

type TerrainProgram = { program: WebGLProgram; vertex: string; fragment: string; started: number; uniforms?: TerrainUniforms; light?: ReturnType<typeof materialLightUniforms> };

export class TerrainMesh {
  private readonly programs = new Map<boolean, TerrainProgram>();
  private current?: TerrainProgram;
  extra = false;
  uniforms = {} as TerrainUniforms;
  lightUniforms?: ReturnType<typeof materialLightUniforms>;
  private vao?: WebGLVertexArrayObject;
  private lattice?: WebGLBuffer;
  private indices?: WebGLBuffer;
  private instances?: WebGLBuffer;
  private readonly sent = new Float32Array(MAX_PATCHES * SQUARE_FLOATS);
  private sentLength = 0;
  constructor(private readonly gl: WebGL2RenderingContext) {}

  get ready(): boolean {
    return !!this.vao;
  }

  // High and Extra share the rock program. Both
  // programs use the same grid, instance buffer and tile selection.
  prepare(extra = false): boolean {
    if (this.ready && this.extra === extra) return true;
    const gl = this.gl;
    let pass = this.programs.get(extra);
    if (!pass) {
      const vertex = extra ? CLIFF_VS : TERRAIN_VS,
        fragment = terrainFragment(!!gl.getExtension('OES_texture_float_linear'), extra);
      pass = { started: performance.now(), vertex, fragment, program: startVolumeProgram(gl, vertex, fragment) };
      this.programs.set(extra, pass);
    }
    if (!pass.uniforms) {
      if (!volumeProgramLinked(gl, pass.program, 'World terrain')) return false;
      noteMaterialLightLink('tilted', pass.started, pass.vertex, pass.fragment);
      pass.uniforms = uniformsOf(gl, pass.program, TERRAIN_UNIFORMS);
      pass.light = materialLightUniforms(gl, pass.program);
    }
    this.current = pass;
    this.extra = extra;
    this.uniforms = pass.uniforms;
    this.lightUniforms = pass.light;
    if (this.ready) return true;
    const side = LATTICE + 1,
      points = new Float32Array(side * side * 2),
      triangles = new Uint16Array(INDICES);
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        points[(j * side + i) * 2] = i;
        points[(j * side + i) * 2 + 1] = j;
      }
    let at = 0;
    for (let j = 0; j < LATTICE; j++)
      for (let i = 0; i < LATTICE; i++) {
        const a = j * side + i,
          b = a + side;
        triangles[at++] = a;
        triangles[at++] = b;
        triangles[at++] = b + 1;
        triangles[at++] = a;
        triangles[at++] = b + 1;
        triangles[at++] = a + 1;
      }
    this.vao = gl.createVertexArray()!;
    this.lattice = gl.createBuffer()!;
    this.indices = gl.createBuffer()!;
    this.instances = gl.createBuffer()!;
    gl.bindVertexArray(this.vao!);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lattice);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances!);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_PATCHES * SQUARE_FLOATS * 4, gl.DYNAMIC_DRAW);
    for (const location of [1, 2, 3, 4]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribDivisor(location, 1);
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return true;
  }

  /** Refreshes the instance stream only if the selected squares changed. Tile arrivals can leave it identical. */
  setSquares(data: Float32Array, count: number): boolean {
    const length = count * SQUARE_FLOATS;
    if (!length) return false;
    let same = length === this.sentLength;
    for (let i = 0; same && i < length; i++) same = this.sent[i] === data[i];
    if (same) return false;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances!);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, length);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.sent.set(data.subarray(0, length));
    this.sentLength = length;
    return true;
  }

  /** Before `drawSquares`: the program and the mesh; the caller sets the uniforms and the textures. */
  bind(): void {
    const gl = this.gl;
    gl.useProgram(this.current!.program);
    gl.bindVertexArray(this.vao!);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances!);
  }
  /** One draw call: `count` squares from the instance `first`. */
  drawSquares(first: number, count: number): void {
    const gl = this.gl,
      stride = SQUARE_FLOATS * 4;
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, first * stride);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, first * stride + 16);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, first * stride + 28);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, stride, first * stride + 44);
    gl.drawElementsInstanced(gl.TRIANGLES, INDICES, gl.UNSIGNED_SHORT, 0, count);
  }
  unbind(): void {
    const gl = this.gl;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.useProgram(null);
  }

  dispose(): void {
    const gl = this.gl;
    for (const pass of this.programs.values()) gl.deleteProgram(pass.program);
    this.programs.clear();
    gl.deleteVertexArray(this.vao ?? null);
    gl.deleteBuffer(this.lattice ?? null);
    gl.deleteBuffer(this.indices ?? null);
    gl.deleteBuffer(this.instances ?? null);
  }
}
