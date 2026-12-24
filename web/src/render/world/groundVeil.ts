/**
 * A see-through picture over the ground of a tilted frame (the construction layers of the page): one more pass over the
 * squares already selected and sent, with the terrain's own vertex shader. Its program and texture are made when a
 * picture is asked for and freed when it goes; without one the ground makes a single test per frame.
 */
import { createTexture } from '../gpu/targets';
import { fullMipLevels } from '../gpu/allocation';
import type { TerrainMesh, TerrainUniforms } from './terrainMesh';
import { TERRAIN_UNIFORMS } from './terrainMesh';
import { TERRAIN_VS } from './terrainShader';
import { startVolumeProgram, uniformsOf, volumeProgramLinked } from './volumes';
import { checkWorldUpload, releaseWorldTexture, type WorldTexture } from './worldTexture';

export interface GroundVeil {
  /** A new canvas is a new picture. */
  readonly picture: HTMLCanvasElement;
  /** Metres of the map its width and height cover, from the map's corner. */
  readonly width: number;
  readonly height: number;
  opacity: number;
  /** Asks for a frame: its program was still being linked. */
  redraw(): void;
}

const VEIL_FS = `#version 300 es
precision highp float; precision highp sampler2D;
in vec3 vWorld; in float vDistance;
flat in float vCrownCut;
uniform sampler2D uVeil;
uniform vec3 uVeilArea; // 1 / width, 1 / height, opacity
uniform vec2 uAir;
out vec4 outColor;
void main() {
  // A square cut by the standing trees is drawn twice: the veil goes over one of the two.
  if (vCrownCut > 0.5) discard;
  // The haze of the terrain (terrainShader.ts) lies over the picture too.
  float haze = min(0.62, 1.0 - exp(-pow(vDistance / uAir.x, 2.0) * 0.11)) * uAir.y;
  outColor = texture(uVeil, vWorld.xy * uVeilArea.xy) * uVeilArea.z * (1.0 - haze);
}`;

export class GroundVeilPass {
  private readonly program: WebGLProgram;
  private uniforms?: TerrainUniforms;
  private own?: Record<'uVeil' | 'uVeilArea', WebGLUniformLocation | null>;
  private texture?: WorldTexture;
  private picture?: HTMLCanvasElement;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = startVolumeProgram(gl, TERRAIN_VS, VEIL_FS);
  }
  private prepare(veil: GroundVeil): boolean {
    const gl = this.gl;
    if (!this.uniforms) {
      if (!volumeProgramLinked(gl, this.program, 'Ground veil')) return false;
      this.uniforms = uniformsOf(gl, this.program, TERRAIN_UNIFORMS);
      this.own = uniformsOf(gl, this.program, ['uVeil', 'uVeilArea'] as const);
    }
    if (this.picture === veil.picture) return !!this.texture;
    this.releaseTexture();
    this.picture = veil.picture;
    const { width, height } = veil.picture,
      made = createTexture(gl, { owner: 'world:veil', priority: 'optional', format: 'RGBA8', width, height, levels: fullMipLevels(width, height), filter: 'mipmap', anisotropy: 8 });
    if (!made.ok) return false;
    this.texture = made;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, made.handle);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    checkWorldUpload(gl, 'Ground veil', () => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, veil.picture));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return true;
  }
  /** After the ground, its mesh and its height textures still bound: `geometry` sets the uniforms of the vertex shader. */
  draw(veil: GroundVeil, mesh: TerrainMesh, count: number, geometry: (uniforms: TerrainUniforms) => void): void {
    const gl = this.gl;
    if (!this.prepare(veil)) {
      if (!this.uniforms) setTimeout(veil.redraw, 40);
      return;
    }
    gl.useProgram(this.program);
    geometry(this.uniforms!);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture!.handle);
    gl.uniform1i(this.own!.uVeil, 0);
    gl.uniform3f(this.own!.uVeilArea, 1 / veil.width, 1 / veil.height, veil.opacity);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1, -1);
    mesh.drawSquares(0, count);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  private releaseTexture(): void {
    if (this.texture) releaseWorldTexture(this.gl, this.texture);
    this.texture = this.picture = undefined;
  }
  dispose(): void {
    this.releaseTexture();
    if (!this.gl.isContextLost()) this.gl.deleteProgram(this.program);
  }
}
