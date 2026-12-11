/**
 * The mip chain of one baked tile in its live page. Far slopes in tilted views minify the tile; one level-0 sample there
 * aliases. Every page holds PAGE_MIP_LEVELS levels, and after its bake each tile's three planes are downsampled level by
 * level inside that tile's own layers: a level never reads another tile, and the page is never mipmapped whole.
 *
 * The 12-texel gutter sets the depth: at level 2 it is 3 texels, enough for the anisotropic footprint of the tilted
 * ground (materialLight.ts) to stay inside the tile's own guard texels; the interior edge stays on a texel boundary.
 */
import { contextGeneration } from '../gpu/context';
import { GpuStageError } from '../gpu/submission';
import { MATERIAL_TILE_GUTTER } from '../live/contract';
import { GroundStorageError } from './storage';

export const PAGE_MIP_LEVELS = 3;
/** Anisotropic taps of the page sampler along a squeezed footprint. */
export const PAGE_ANISOTROPY = 4;

/** The levels written after a bake, each from the level above it: its side and gutter in texels. */
export function pageMipSteps(side: number, levels = PAGE_MIP_LEVELS): { level: number; side: number; gutter: number }[] {
  const scale = 2 ** (levels - 1);
  if (side % scale || MATERIAL_TILE_GUTTER % scale) throw new Error(`A ${side}-texel tile cannot hold ${levels} mip levels`);
  return Array.from({ length: levels - 1 }, (_, i) => ({ level: i + 1, side: side >> (i + 1), gutter: MATERIAL_TILE_GUTTER >> (i + 1) }));
}

const VERTEX = `#version 300 es
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(corner * 2. - 1., 0., 1.);
}`;
// The texture's base level is the level above the target: texelFetch lod 0 reads it and no level is both read and drawn.
const FRAGMENT = `#version 300 es
precision highp float; precision highp int; precision highp sampler2DArray;
uniform sampler2DArray uPage;
// The tile's colour layer and the stride between its planes.
uniform ivec2 uLayer;
layout(location = 0) out vec4 oPlane0;
layout(location = 1) out vec4 oPlane1;
layout(location = 2) out vec4 oPlane2;
vec4 texel(int plane, ivec2 q) {
  return texelFetch(uPage, ivec3(q, uLayer.x + plane * uLayer.y), 0);
}
float elevation(vec4 relief) {
  return dot(floor(relief.ba * 255. + .5), vec2(256., 1.));
}
void main() {
  ivec2 q = 2 * ivec2(gl_FragCoord.xy);
  ivec2 x = ivec2(1, 0), y = ivec2(0, 1);
  oPlane0 = .25 * (texel(0, q) + texel(0, q + x) + texel(0, q + y) + texel(0, q + x + y));
  oPlane2 = .25 * (texel(2, q) + texel(2, q + x) + texel(2, q + y) + texel(2, q + x + y));
  vec4 a = texel(1, q), b = texel(1, q + x), c = texel(1, q + y), d = texel(1, q + x + y);
  // The 16-bit height spans blue (high byte) and alpha: averaged byte by byte, the high byte would drop its carry.
  float height = floor(.25 * (elevation(a) + elevation(b) + elevation(c) + elevation(d)) + .5), high = floor(height / 256.);
  oPlane1 = vec4(.25 * (a.rg + b.rg + c.rg + d.rg), high / 255., (height - high * 256.) / 255.);
}`;

export class PageMips {
  private readonly program: WebGLProgram;
  private readonly frame: WebGLFramebuffer;
  private layerAt: WebGLUniformLocation | null = null;
  private linked = false;
  private verified = false;

  constructor(private readonly gl: WebGL2RenderingContext) {
    const program = gl.createProgram(),
      frame = gl.createFramebuffer();
    if (!program || !frame) throw new GroundStorageError(gl, 'bake:mips', gl.isContextLost() ? 'lost' : 'create');
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    this.program = program;
    this.frame = frame;
  }

  /** Writes levels 1.. of the tile at `layer` (planes `stride` apart) of `page`, whose level 0 was just baked. Leaves the
   * framebuffer, viewport and program changed; the page keeps its full level range. */
  downsample(page: WebGLTexture, layer: number, stride: number, side: number, levels: number): void {
    const gl = this.gl;
    if (!this.linked) {
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new GpuStageError('program', 'bake:mips', `Ground mip shader: ${gl.getProgramInfoLog(this.program)}`, contextGeneration(gl));
      this.layerAt = gl.getUniformLocation(this.program, 'uLayer');
      gl.useProgram(this.program);
      gl.uniform1i(gl.getUniformLocation(this.program, 'uPage'), 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
      this.linked = true;
    }
    gl.useProgram(this.program);
    gl.uniform2i(this.layerAt, layer, stride);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, page);
    try {
      for (const step of pageMipSteps(side, levels)) {
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BASE_LEVEL, step.level - 1);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, step.level - 1);
        for (let plane = 0; plane < 3; plane++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + plane, page, step.level, layer + plane * stride);
        if (!this.verified) {
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new GroundStorageError(gl, 'bake:mips', gl.isContextLost() ? 'lost' : 'incomplete');
          this.verified = true;
        }
        gl.viewport(0, 0, step.side, step.side);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    } finally {
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BASE_LEVEL, 0);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAX_LEVEL, levels - 1);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      // The atlas can release pages between work slices. Do not retain one through this framebuffer.
      for (let plane = 0; plane < 3; plane++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + plane, null, 0, 0);
    }
  }

  dispose(lost: boolean): void {
    if (lost) return;
    this.gl.deleteProgram(this.program);
    this.gl.deleteFramebuffer(this.frame);
  }
}
