/**
 * The painted town trees of the live town layer: one instanced stamp per crown from the painted tree atlas
 * (render/paintedTrees.ts), all cast shadows first. Built once per town content and tree season, never per frame. The
 * top view draws every crown; the map drape of the tilted view draws the yard, park and square crowns alone, flat on
 * the ground (the grove and the tree dwellings stand as volumes there).
 */
import { SHADE, type CanopyTree, type CityCanopy } from '../../cityGrove';
import { TREE_ATLAS, townTreeBrush, treeSeason } from '../../paintedTrees';
import type { CityPaletteLook } from '../../style/cityPalette';
import type { LiveLayerStats } from '../../live/contract';
import { deletePending, finishProgram, programLinked, startProgram, type PendingProgram, type Program } from '../gl/programs';
import type { Allocation } from '../../gpu/allocation';
import { createTexture } from '../../gpu/targets';

type TownTrees = NonNullable<CityPaletteLook['townTrees']>;
/** Floats per stamp: centre, half side, shadow height; display colour, snow; brush, turn cosine and sine, mirror. */
const STRIDE = 12;
/** Mip levels of the atlas: a brush keeps a clear margin to its neighbours down to 8 px cells. */
const LAST_MIP = 3;

const VS = `#version 300 es
layout(location = 0) in vec4 aStamp;
layout(location = 1) in vec4 aTint;
layout(location = 2) in vec4 aCell;
uniform mat3 uM;
uniform vec2 uShade, uGrid;
uniform int uShadow;
out vec2 vUv;
flat out vec4 vTint;
flat out vec2 vCell;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 c = (corner * 2. - 1.) * aStamp.z;
  vec2 p = aStamp.xy + vec2(c.x * aCell.y - c.y * aCell.z, c.x * aCell.z + c.y * aCell.y);
  if (uShadow == 1) p += uShade * aStamp.w;
  gl_Position = vec4((uM * vec3(p, 1.)).xy, 0., 1.);
  vUv = aCell.w > .5 ? corner.yx : corner;
  vTint = aTint;
  vCell = vec2(mod(aCell.x, uGrid.x), floor(aCell.x / uGrid.x));
}`;
// Shade times the tint, snow on the lit clumps, the ink over both; premultiplied. The shadow is the crown's coverage.
// The level is the nearest larger one for the crown's size on screen, sampled bilinearly: trilinear filtering blurred
// a 12–20 px crown into a soft spot. What that level averages away comes back as contrast: the coverage edge is
// sharpened, the ink and the shade are steepened by the level.
const FS = `#version 300 es
precision highp float;
// uShadow is shared with the vertex stage, whose ints are highp: D3D11 refuses to link differing precisions.
precision highp int;
uniform sampler2D uAtlas;
uniform vec2 uGrid;
uniform vec3 uInk;
uniform float uInkWeight, uShadowAlpha, uDim;
uniform int uShadow;
in vec2 vUv;
flat in vec4 vTint;
flat in vec2 vCell;
out vec4 outColor;
void main() {
  vec2 texels = vUv * ${TREE_ATLAS.cell}.;
  float level = clamp(floor(log2(max(length(dFdx(texels)), length(dFdy(texels))))), 0., ${LAST_MIP}.);
  float edge = .5 * exp2(level) / ${TREE_ATLAS.cell}.;
  vec4 t = textureLod(uAtlas, (vCell + clamp(vUv, edge, 1. - edge)) / uGrid, level);
  float a = smoothstep(.12, .62, t.a);
  if (a <= 0.) discard;
  if (uShadow == 1) {
    outColor = vec4(uInk, 1.) * a * uShadowAlpha;
    return;
  }
  float shade = clamp(.6 + (t.r - .6) * (1.3 + .25 * level), 0., 1.);
  vec3 c = mix(shade * vTint.rgb, vec3(.945, .953, .937), vTint.a * smoothstep(.45, .85, shade));
  c = mix(c, uInk, min(1., t.g / max(t.a, 1e-3) * uInkWeight * (1. + .6 * level)));
  outColor = vec4(c * uDim * a, a);
}`;

/** The atlas image, decoded once for every context: straight shade, ink and coverage, no colour conversion. */
let atlasImage: Promise<ImageBitmap> | undefined;
const loadAtlas = (): Promise<ImageBitmap> =>
  (atlasImage ??= import('../../assets/painted-trees/runtime/trees-64.png?url').then(async ({ default: url }) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Painted tree atlas rejected with HTTP ${response.status}`);
    return createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  }));

const hexRgb = (hex: string): [number, number, number] => {
  const v = parseInt(hex.slice(1, 7), 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};
const byHeight = (a: CanopyTree, b: CanopyTree): number => a.h + a.r * 0.6 - (b.h + b.r * 0.6);

export class TreeStamps {
  private program?: Program;
  private pending?: PendingProgram;
  private atlas?: WebGLTexture;
  private atlasCharge?: Allocation;
  private image?: ImageBitmap;
  private loading = false;
  private failed = false;
  private vao?: WebGLVertexArrayObject;
  private buffer?: WebGLBuffer;
  /** Stamps uploaded; the first `draped` are the crowns without a 3D tree. */
  private count = 0;
  private draped = 0;
  private built?: { yards: readonly CityCanopy[]; canopies: readonly CityCanopy[]; biome?: string; value: number; key: string };
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly invalidate: () => void,
  ) {}
  get linked(): boolean {
    return !!this.program;
  }
  get bytes(): number {
    return this.count * STRIDE * 4 + (this.atlasCharge?.bytes ?? 0);
  }
  /** Issues the program's link, or finishes it once linked (`parallel`: polled; else at once). */
  link(parallel: boolean): void {
    if (this.program) return;
    this.pending ??= startProgram(this.gl, VS, FS);
    if (programLinked(this.gl, this.pending, parallel)) {
      const pending = this.pending;
      this.pending = undefined;
      this.program = finishProgram(this.gl, pending);
    }
  }
  /** The tree season of each town, as a key: the stamps are built again when it changes. */
  private seasonKey(yards: readonly CityCanopy[], canopies: readonly CityCanopy[]): string {
    return [...yards.map(c => c.altitude), canopyAltitude(canopies)].map(a => treeSeason(a).key).join(';');
  }
  /** Nothing left to build for these trees (an atlas that failed to load builds nothing). */
  ready(yards: readonly CityCanopy[] | undefined, canopies: readonly CityCanopy[], biome: string | undefined, value: number): boolean {
    if (this.failed) return true;
    const b = this.built;
    return !!yards && !!b && b.yards === yards && b.canopies === canopies && b.biome === biome && b.value === value && b.key === this.seasonKey(yards, canopies);
  }
  /** Loads the atlas, then builds and uploads the stamps of these trees; true when the stamps changed. */
  set(yards: readonly CityCanopy[], canopies: readonly CityCanopy[], biome: string | undefined, value: number): boolean {
    if (this.ready(yards, canopies, biome, value) || !this.uploadAtlas()) return false;
    const gl = this.gl,
      key = this.seasonKey(yards, canopies),
      draped = yards.flatMap(c => c.trees.map(t => ({ t, altitude: c.altitude }))),
      standing = canopies.flatMap(c => [...c.dwellings, ...c.trees]),
      altitude = canopyAltitude(canopies);
    const trees = [...draped.sort((a, b) => byHeight(a.t, b.t)), ...standing.sort(byHeight).map(t => ({ t, altitude }))];
    const data = new Float32Array(trees.length * STRIDE),
      seasons = new Map<number, ReturnType<typeof treeSeason>>();
    trees.forEach(({ t, altitude }, i) => {
      let season = seasons.get(altitude);
      if (!season) seasons.set(altitude, (season = treeSeason(altitude)));
      const b = townTreeBrush(t, biome, season, value);
      data.set([t.x, t.y, b.half * t.r, t.h + t.r * 0.6, ...b.tint, b.snow, b.brush, Math.cos(b.turn), Math.sin(b.turn), b.mirror ? 1 : 0], i * STRIDE);
    });
    if (!this.vao) {
      this.vao = gl.createVertexArray()!;
      this.buffer = gl.createBuffer()!;
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      for (let i = 0; i < 3; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
        gl.vertexAttribDivisor(i, 1);
      }
      gl.bindVertexArray(null);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.count = trees.length;
    this.draped = draped.length;
    this.built = { yards, canopies, biome, value, key };
    return true;
  }
  /** True once the atlas is on the GPU; starts its load on the first call. */
  private uploadAtlas(): boolean {
    if (this.atlas) return true;
    if (!this.image) {
      if (!this.loading) {
        this.loading = true;
        loadAtlas().then(
          image => {
            this.image = image;
            this.invalidate();
          },
          error => {
            // Without the atlas the towns keep their trees out: the map still draws.
            this.failed = true;
            console.warn('Painted tree atlas unavailable', error);
            this.invalidate();
          },
        );
      }
      return false;
    }
    const gl = this.gl;
    // The town look's trees: charged as required, like the style tables. Storage the device refuses keeps the trees
    // out, as a failed load does; a lost context waits for the restore.
    const made = createTexture(gl, { owner: 'town:trees', priority: 'required', format: 'RGBA8', width: this.image.width, height: this.image.height, levels: LAST_MIP + 1, filter: 'mipmap' });
    if (!made.ok) {
      if (made.reason !== 'lost') {
        this.failed = true;
        console.warn(`Painted tree atlas storage refused (${made.reason})`);
      }
      return false;
    }
    gl.bindTexture(gl.TEXTURE_2D, made.handle);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.image);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.atlas = made.handle;
    this.atlasCharge = made.allocation;
    return true;
  }
  /** The shadows, then the crowns, into the bound target with `worldToClip`; `drapedOnly`: the crowns without a 3D tree. */
  draw(worldToClip: Float32Array, look: TownTrees, night: boolean, drapedOnly: boolean, stats?: LiveLayerStats): void {
    const gl = this.gl,
      p = this.program,
      n = drapedOnly ? this.draped : this.count;
    if (!p || !this.atlas || !this.vao || !n) return;
    const ink = hexRgb(look.ink);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(p.program);
    gl.uniformMatrix3fv(p.u.uM, false, worldToClip);
    gl.uniform2f(p.u.uShade, SHADE.x * look.shadowLength, SHADE.y * look.shadowLength);
    gl.uniform2f(p.u.uGrid, TREE_ATLAS.columns, TREE_ATLAS.rows);
    gl.uniform3f(p.u.uInk, ink[0], ink[1], ink[2]);
    gl.uniform1f(p.u.uInkWeight, look.inkWeight);
    gl.uniform1f(p.u.uShadowAlpha, look.shadowAlpha * (night ? 0.5 : 1));
    gl.uniform1f(p.u.uDim, night ? 0.43 : 1);
    gl.uniform1i(p.u.uAtlas, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.bindVertexArray(this.vao);
    for (const shadow of [1, 0]) {
      gl.uniform1i(p.u.uShadow, shadow);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (stats) {
      stats.drawCalls += 2;
      stats.triangles += 4 * n;
    }
  }
  /** Forgets everything; `deleteHandles` false when the context is lost (the handles are dead). The decoded atlas
   * image stays for the next context. */
  drop(deleteHandles: boolean): void {
    const gl = this.gl;
    if (deleteHandles) {
      if (this.atlas) gl.deleteTexture(this.atlas);
      this.atlasCharge?.release();
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.buffer) gl.deleteBuffer(this.buffer);
      if (this.program) gl.deleteProgram(this.program.program);
      if (this.pending) deletePending(gl, this.pending);
    }
    this.atlas = this.atlasCharge = this.vao = this.buffer = this.program = this.pending = this.built = undefined;
    this.count = this.draped = 0;
  }
}
/** The canopy cells carry no altitude; the town-wide platforms entry does (cityGrove.ts LiveCrownCells). */
const canopyAltitude = (canopies: readonly CityCanopy[]): number => canopies.find(c => c.altitude)?.altitude ?? 0;
