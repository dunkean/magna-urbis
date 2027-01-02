/**
 * The town trees of the live town layer: one instanced stamp per yard, park and square crown from the illustrated
 * atlases or the Satellite models, all cast shadows first. Built once per town content and tree season, never per
 * frame; drawn in the top view and flat on the map drape of the tilted view. The town grove and the tree dwellings keep
 * their crown artwork in the top view (canopyDiscs.ts) and stand as volumes in the tilted view.
 */
import { SHADE, type CanopyTree, type CityCanopy } from '../../cityGrove';
import { TREE_ATLAS, inkedTownTreeBrush, paperTownMark, townTreeBrush, treeSeason } from '../../paintedTrees';
import { VEGETATION_CROWN_COLUMNS, VEGETATION_CROWN_ROWS, inkedTownCrownTexture } from '../../ground/modules/vegetationAtlas';
import type { CityPaletteLook } from '../../style/cityPalette';
import type { LiveLayerStats } from '../../live/contract';
import { deletePending, finishProgram, programLinked, startProgram, type PendingProgram, type Program } from '../gl/programs';
import type { Allocation } from '../../gpu/allocation';
import { createTexture } from '../../gpu/targets';
import { TOWN_PLANS, satelliteTownTreeBrush } from './townTreePlan';
import { TREE_SPECIES } from '../../vegetation/species';
import { loadForestPlans } from '../../world/forestPlans';
import type { HouseShadowMode } from '../houseShadows';
import { DRAWN_CROWN_ALONE, crownShape } from '../../vegetation/drawnCrown';
import { VEGETATION_BRUSH_SCALE } from '../../ground/modules/vegetationMix';

type TownTrees = NonNullable<CityPaletteLook['townTrees']>;
/** Floats per stamp: centre, half side, shadow height; display colour (on paper: its tone), snow; brush, turn cosine and sine, mirror + twice the crown's number. */
const STRIDE = 12;
/** Mip levels of the atlas: a brush keeps a clear margin to its neighbours down to 8 px cells. */
const LAST_MIP = 3;
/** A crown of the Satellite plan rests in a close shade, as the crowns of the woods do on the flat map: in crown radii. The long shadow comes with the tilt (world/treeShadows.ts). */
const PLAN_SHADOW = 0.45;
const PLAN_LAST_MIP = TOWN_PLANS.levels - 1;

const VS = (drawn: boolean) => `#version 300 es
${drawn ? DRAWN_CROWN_ALONE : ''}
layout(location = 0) in vec4 aStamp;
layout(location = 1) in vec4 aTint;
layout(location = 2) in vec4 aCell;
uniform mat3 uM;
uniform vec2 uShade, uGrid;
uniform int uShadow, uArt;
out vec2 vUv;
out float vLight;
flat out ivec2 vCrown;
// Towards the sun, in the frame of the picture.
flat out vec2 vSun;
flat out vec4 vTint;
flat out float vRadius;
flat out vec2 vCell;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 c = corner * 2. - 1.;
  vec2 offset = vec2(c.x * aCell.y - c.y * aCell.z, c.x * aCell.z + c.y * aCell.y);
  vec2 p = aStamp.xy + offset * aStamp.z;
  float facing = dot(offset, uShade) / max(.001, length(uShade));
  // Match treeShadows' swept crown along the sun ray. The apex travels farther than the lower branches.
  if (uShadow == 1) p += uShade * aStamp.w * (uArt == 2 ? .64 + .37 * facing : 1.);
  ${
    drawn
      ? `vCrown = ivec2(drawnShape(int(aCell.x)), int(aCell.w * .5));
  if (vCrown.x >= 0) p = aStamp.xy + (c * 1.12 + (uShadow == 1 ? drawnShadow(uArt == 1 ? 0 : uArt - 2).xy : vec2(0.))) * aStamp.z * ${2 * VEGETATION_BRUSH_SCALE};`
      : 'vCrown = ivec2(-1);'
  }
  gl_Position = vec4((uM * vec3(p, 1.)).xy, 0., 1.);
  // The models use the same local axes as the horizontal sheet in forestSheets.
  vUv = vCrown.x >= 0 ? c * 1.12 : uArt == 2 ? vec2(corner.x, 1. - corner.y) : mod(aCell.w, 2.) > .5 ? corner.yx : corner;
  vLight = 1.035 - .28 * facing;
  vec2 sun = -uShade / max(.001, length(uShade));
  vSun = vec2(dot(sun, aCell.yz), dot(sun, vec2(-aCell.z, aCell.y)));
  vTint = aTint;
  vRadius = aStamp.z * ${2 * VEGETATION_BRUSH_SCALE};
  vCell = vec2(mod(aCell.x, uGrid.x), floor(aCell.x / uGrid.x));
}`;
// Shade times the tint, snow on the lit clumps, the ink over both; premultiplied. The shadow is the crown's coverage.
// The level is the nearest larger one for the crown's size on screen, sampled bilinearly: trilinear filtering blurred
// a 12–20 px crown into a soft spot. What that level averages away comes back as contrast: the coverage edge is
// sharpened, the ink and the shade are steepened by the level.
const FS = (drawn: boolean) => `#version 300 es
precision highp float;
// uShadow is shared with the vertex stage, whose ints are highp: D3D11 refuses to link differing precisions.
precision highp int;
uniform sampler2D uAtlas;
uniform vec2 uGrid;
uniform vec3 uInk, uFill, uSheet;
uniform float uInkWeight, uShadowAlpha, uDim;
uniform int uShadow, uArt;
in vec2 vUv;
in float vLight;
flat in ivec2 vCrown;
flat in vec2 vSun;
flat in vec4 vTint;
flat in float vRadius;
flat in vec2 vCell;
out vec4 outColor;
${drawn ? DRAWN_CROWN_ALONE : ''}
void main() {
${drawn ? DRAWN_MAIN : ''}
  float side = uArt == 2 ? ${TOWN_PLANS.cell}. : ${TREE_ATLAS.cell}.;
  vec2 texels = vUv * side;
  float level = clamp(floor(log2(max(length(dFdx(texels)), length(dFdy(texels))))), 0., uArt == 2 ? ${PLAN_LAST_MIP}. : ${LAST_MIP}.);
  float edge = .5 * exp2(level) / side;
  vec4 t = textureLod(uAtlas, (vCell + clamp(vUv, edge, 1. - edge)) / uGrid, level);
  float a = smoothstep(.12, .62, t.a);
  if (a <= 0.) discard;
  if (uShadow == 1) {
    outColor = vec4(uInk, 1.) * a * uShadowAlpha;
    return;
  }
  if (uArt == 2) {
    // Same bark and foliage decoder as sheetLight. Sky exposure is baked, the key light stays opposite the shadow.
    vec3 raw = t.rgb / t.a;
    float leaf = smoothstep(-.012, .045, raw.g - raw.r);
    float light = vLight;
    // The grown species tell how their foliage faces (forestLooks.ts lookFacing): the same light as on the standing tree.
    if (leaf > .5 && vCell.y * uGrid.x + vCell.x > .5 && vCell.y * uGrid.x + vCell.x < ${TREE_SPECIES.length}. - .5) {
      vec2 f = (raw.rb / max(.02, raw.g) - vec2(.45, .50)) / vec2(.35, .45);
      f /= max(1., length(f));
      light = 1.16 + .55 * dot(f, vSun);
    }
    vec3 crown = mix(raw, vTint.rgb * clamp(2.04 * raw.g - .08, .22, 1.79), leaf);
    crown = mix(crown, vec3(.945, .953, .937), vTint.a * smoothstep(.18, .64, raw.g));
    outColor = vec4(crown * light * uDim * a, a);
    return;
  }
  float shade = uArt == 1 ? t.r / max(t.a, 1e-3) : clamp(.6 + (t.r - .6) * (1.3 + .25 * level), 0., 1.);
  vec3 c = mix(shade * vTint.rgb, vec3(.945, .953, .937), vTint.a * smoothstep(.45, .85, shade));
  float ink = t.g / max(t.a, 1e-3);
  c = mix(c, uArt == 1 ? uInk * .5 : uInk, min(1., uArt == 1 ? 1.3 * ink : ink * uInkWeight * (1. + .6 * level)));
  outColor = vec4(c * uDim * a, a);
}`;

/** The woods' own crowns (vegetation/drawnCrown.glsl), on the Painted map (uArt 1) and on the sheets (3 Parchment, 4 engraved). */
const DRAWN_MAIN = `  if (vCrown.x >= 0) {
    int medium = uArt == 1 ? 0 : uArt - 2;
    float pixel = max(length(dFdx(vUv)), length(dFdy(vUv)));
    DrawnHit hit = drawnAbove(vCrown.x, vCrown.y, vUv, pixel);
    if (hit.cover <= 0.) discard;
    if (uShadow == 1) {
      outColor = vec4(uInk, 1.) * hit.cover * drawnShadow(medium).z * uShadowAlpha;
      return;
    }
    vec3 leaf = drawnWash(medium, medium > 0 ? mix(uFill, uInk, vTint.r) : vTint.rgb, uInk);
    vec3 crown = drawnPaint(hit, medium, vCrown.y, drawnForm(vCrown.x).y, leaf, uInk, uSheet, vec4(.945, .953, .937, vTint.a), DRAWN_SUN, pixel, vRadius);
    outColor = vec4(crown * uDim * hit.cover, hit.cover);
    return;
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
export type TownTreeAtlas = 'painted' | 'inked' | 'satellite' | 'paper';
/** The looks whose town trees are the crowns of their woods: a program of their own. */
const drawnArt = (art: TownTreeAtlas): boolean => art === 'inked' || art === 'paper';

export class TreeStamps {
  private readonly programs: [pictures?: Program, drawn?: Program] = [];
  private readonly pending: [PendingProgram?, PendingProgram?] = [];
  /** The program of the look drawn last. */
  private wants = 0;
  private readonly atlases = new Map<TownTreeAtlas, { texture: WebGLTexture; charge: Allocation }>();
  /** The decoded picture of each atlas, once loaded. */
  private readonly images = new Map<TownTreeAtlas, ImageBitmap | Awaited<ReturnType<typeof inkedTownCrownTexture>>>();
  private readonly loading = new Set<TownTreeAtlas>();
  private readonly failed = new Set<TownTreeAtlas>();
  private vao?: WebGLVertexArrayObject;
  private buffer?: WebGLBuffer;
  /** Stamps uploaded. */
  private count = 0;
  private built?: { yards: readonly CityCanopy[]; biome?: string; value: number; key: string; art: TownTreeAtlas };
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly invalidate: () => void,
  ) {}
  get linked(): boolean {
    return !!this.programs[this.wants];
  }
  get bytes(): number {
    let bytes = this.count * STRIDE * 4;
    for (const { charge } of this.atlases.values()) bytes += charge.bytes;
    return bytes;
  }
  /** Issues the program's link, or finishes it once linked (`parallel`: polled; else at once). */
  link(parallel: boolean, art: TownTreeAtlas = 'painted'): void {
    const k = (this.wants = Number(drawnArt(art)));
    if (this.programs[k]) return;
    const pending = (this.pending[k] ??= startProgram(this.gl, VS(!!k), FS(!!k)));
    if (programLinked(this.gl, pending, parallel)) {
      this.pending[k] = undefined;
      this.programs[k] = finishProgram(this.gl, pending);
    }
  }
  /** The tree season of each town, as a key: the stamps are built again when it changes. */
  private seasonKey(yards: readonly CityCanopy[]): string {
    return yards.map(c => treeSeason(c.altitude).key).join(';');
  }
  /** The drape bakes the same seasonal brushes and their shadows as the top view. */
  get season(): string | undefined {
    return this.built?.key;
  }
  /** Retain the old terrain stamps if this browser cannot decode or allocate the model projections. */
  private available(art: TownTreeAtlas): TownTreeAtlas {
    return art === 'satellite' && this.failed.has(art) ? 'painted' : art;
  }
  /** Nothing left to build for these trees (an atlas that failed to load builds nothing). */
  ready(yards: readonly CityCanopy[] | undefined, biome: string | undefined, value: number, art: TownTreeAtlas = 'painted'): boolean {
    art = this.available(art);
    if (this.failed.has(art)) return true;
    const b = this.built;
    return !!yards && !!b && b.yards === yards && b.biome === biome && b.value === value && b.art === art && b.key === this.seasonKey(yards);
  }
  /** Loads the atlas, then builds and uploads the stamps of these trees; true when the stamps changed. */
  set(yards: readonly CityCanopy[], biome: string | undefined, value: number, art: TownTreeAtlas = 'painted'): boolean {
    art = this.available(art);
    if (this.ready(yards, biome, value, art) || !this.uploadAtlas(art)) return false;
    const gl = this.gl,
      key = this.seasonKey(yards);
    // The grove and the tree dwellings are not stamped: they keep their crown artwork (canopyDiscs.ts).
    const trees = yards.flatMap(c => c.trees.map(t => ({ t, altitude: c.altitude }))).sort((a, b) => byHeight(a.t, b.t));
    const data = new Float32Array(trees.length * STRIDE),
      seasons = new Map<number, ReturnType<typeof treeSeason>>();
    trees.forEach(({ t, altitude }, i) => {
      let season = seasons.get(altitude);
      if (!season) seasons.set(altitude, (season = treeSeason(altitude)));
      // The modelled trees near the camera (TreeYards.modelled) keep one kind all year: no flowering stand-in here.
      const plan = art === 'satellite' ? satelliteTownTreeBrush(t, biome, season) : undefined;
      const b = plan ?? (art === 'paper' ? paperTownMark(t, biome, season) : art === 'inked' ? inkedTownTreeBrush(t, biome, season, value) : townTreeBrush(t, biome, season, value, false));
      const own = drawnArt(art) && crownShape(b.brush) >= 0;
      const height = plan ? PLAN_SHADOW * t.r : t.h + t.r * 0.6;
      data.set([t.x, t.y, own ? t.r * (0.5 / VEGETATION_BRUSH_SCALE) : b.half * t.r, height, ...b.tint, b.snow, b.brush, Math.cos(b.turn), Math.sin(b.turn), (b.mirror ? 1 : 0) + 2 * (b.seed ?? 0)], i * STRIDE);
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
    this.built = { yards, biome, value, key, art };
    return true;
  }
  /** True once the atlas is on the GPU; starts its load on the first call. */
  private uploadAtlas(art: TownTreeAtlas): boolean {
    if (art === 'paper') art = 'inked';
    if (this.atlases.has(art)) return true;
    const source = this.images.get(art);
    if (!source) {
      if (!this.loading.has(art)) {
        this.loading.add(art);
        (art === 'satellite' ? loadForestPlans() : art === 'inked' ? inkedTownCrownTexture() : loadAtlas()).then(
          image => {
            this.images.set(art, image);
            this.invalidate();
          },
          error => {
            this.failed.add(art);
            console.warn(`Town tree atlas unavailable (${art})`, error);
            this.invalidate();
          },
        );
      }
      return false;
    }
    const gl = this.gl;
    // The town look's trees: charged as required, like the style tables. Storage the device refuses keeps the trees
    // out, as a failed load does; a lost context waits for the restore.
    const levels = (art === 'satellite' ? PLAN_LAST_MIP : LAST_MIP) + 1;
    const made = createTexture(gl, { owner: 'town:trees', priority: 'required', format: 'RGBA8', width: source.width, height: source.height, levels, filter: 'mipmap' });
    if (!made.ok) {
      if (made.reason !== 'lost') {
        this.failed.add(art);
        console.warn(`Town tree atlas storage refused (${art}, ${made.reason})`);
        if (art === 'satellite') this.invalidate();
      }
      return false;
    }
    gl.bindTexture(gl.TEXTURE_2D, made.handle);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, art === 'satellite');
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if ('data' in source) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, source.width, source.height, gl.RGBA, gl.UNSIGNED_BYTE, source.data);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (art === 'satellite') gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.atlases.set(art, { texture: made.handle, charge: made.allocation });
    return true;
  }
  /** The shadows, then the crowns, into the bound target with `worldToClip`. */
  draw(worldToClip: Float32Array, look: TownTrees, night: boolean, stats?: LiveLayerStats, art: TownTreeAtlas = 'painted', shadows?: HouseShadowMode): void {
    art = this.available(art);
    const gl = this.gl,
      p = this.programs[Number(drawnArt(art))],
      n = this.count;
    const atlas = this.atlases.get(art === 'paper' ? 'inked' : art);
    if (!p || !atlas || this.built?.art !== art || !this.vao || !n) return;
    const sun = art === 'satellite' && shadows?.kind === 'solar' ? shadows.light : undefined;
    const cast = art !== 'satellite' || !!sun;
    const reach = sun ? Math.min(1.95, sun.lengthPerMetre) : 0;
    const sheet = art === 'paper' ? look.sheet : undefined;
    const ink = sun?.tint ?? hexRgb(sheet?.ink ?? look.ink);
    const inked = drawnArt(art);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(p.program);
    gl.uniformMatrix3fv(p.u.uM, false, worldToClip);
    if (sun) gl.uniform2f(p.u.uShade, sun.direction[0] * reach, sun.direction[1] * reach);
    else if (art === 'satellite') gl.uniform2f(p.u.uShade, 0, 0);
    else gl.uniform2f(p.u.uShade, SHADE.x * look.shadowLength, SHADE.y * look.shadowLength);
    const grid = art === 'satellite' ? TOWN_PLANS : TREE_ATLAS;
    gl.uniform2f(p.u.uGrid, inked ? VEGETATION_CROWN_COLUMNS : grid.columns, inked ? VEGETATION_CROWN_ROWS : grid.rows);
    gl.uniform1i(p.u.uArt, art === 'satellite' ? 2 : sheet ? (sheet.engraved ? 4 : 3) : Number(inked));
    if (sheet) {
      gl.uniform3f(p.u.uFill, ...hexRgb(sheet.fill));
      gl.uniform3f(p.u.uSheet, ...hexRgb(sheet.paper));
    }
    gl.uniform3f(p.u.uInk, ink[0], ink[1], ink[2]);
    gl.uniform1f(p.u.uInkWeight, look.inkWeight);
    gl.uniform1f(p.u.uShadowAlpha, sun ? Math.min(look.shadowAlpha, sun.tint[3]) : (inked ? 1 : look.shadowAlpha) * (night ? 0.5 : 1));
    gl.uniform1f(p.u.uDim, night ? 0.43 : 1);
    gl.uniform1i(p.u.uAtlas, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, atlas.texture);
    gl.bindVertexArray(this.vao);
    for (let shadow = Number(cast); shadow >= 0; shadow--) {
      gl.uniform1i(p.u.uShadow, shadow);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (stats) {
      stats.drawCalls += cast ? 2 : 1;
      stats.triangles += (cast ? 4 : 2) * n;
    }
  }
  /** Forgets everything; `deleteHandles` false when the context is lost (the handles are dead). The decoded atlas
   * image stays for the next context. */
  drop(deleteHandles: boolean): void {
    const gl = this.gl;
    if (deleteHandles) {
      for (const { texture, charge } of this.atlases.values()) {
        gl.deleteTexture(texture);
        charge.release();
      }
      if (this.vao) gl.deleteVertexArray(this.vao);
      if (this.buffer) gl.deleteBuffer(this.buffer);
      for (const k of [0, 1]) {
        if (this.programs[k]) gl.deleteProgram(this.programs[k]!.program);
        if (this.pending[k]) deletePending(gl, this.pending[k]!);
      }
    }
    this.atlases.clear();
    this.programs.length = this.pending.length = 0;
    this.vao = this.buffer = this.built = undefined;
    this.count = 0;
  }
}
