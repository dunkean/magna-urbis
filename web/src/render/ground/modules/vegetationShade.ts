/**
 * The one look of a vegetation specimen in every view: the 2D crowns of the Painted map and the Parchment (paintedTrees.glsl,
 * paperMarks.glsl) and their 3D trees (render/world/paintedTreesShader.ts) read the same masks (vegetationAtlas.ts
 * loadVegetationMasks: luminance, wood and ink masks, no colour) and colour them with the same GLSL below, from the same tree
 * colours and season. A crown of the flat map and the tree standing on it therefore share their shape, colour and season.
 *
 * Size: every family has one real size (VEGETATION_DIMENSIONS, metres); a tree's crown radius is that size varied per tree
 * (vegetationRadius), and the mask cell's world side follows from it (vegetationCellSide) in every view and every style.
 */
import { VEGETATION_DIMENSIONS, VEGETATION_MASK_LEVELS, VEGETATION_MASK_SPAN, type VegetationFamily } from './vegetationAtlas';

const BASE_CELL = VEGETATION_MASK_LEVELS[0].cell;

/** A tree's crown radius (m): its family's crown diameter, varied by `f` (0..1) from 80 % to 120 %. */
export const vegetationRadius = (family: VegetationFamily, f: number): number => 0.5 * VEGETATION_DIMENSIONS[family].crownDiameterM * (0.8 + 0.4 * f);

/** The world side (m) of a specimen's mask cell, the same for its top, mid and side views. */
export function vegetationCellSide(family: VegetationFamily, radius: number): number {
  const { crownDiameterM, heightM } = VEGETATION_DIMENSIONS[family];
  return (BASE_CELL / VEGETATION_MASK_SPAN) * Math.max(crownDiameterM, heightM) * ((2 * radius) / crownDiameterM);
}

/** The season's autumn turn and spring flush (0..1) from the date (0 midwinter): the autumn is forestCommon.glsl autumnFall,
 * the satellite crowns' own. */
export const vegetationSeasonTone = (date: number): [number, number] => [Math.max(-Math.sin(date * 2 * Math.PI), 0), Math.max(Math.sin(date * 2 * Math.PI), 0) * 0.7];

/** The Painted map's autumn hues (gold, rust, red) and spring green: muted gouache, never the satellite's saturated hues. */
export const PAINTED_AUTUMN = [0.83, 0.64, 0.24, 0.76, 0.42, 0.16, 0.64, 0.27, 0.15] as const;
export const PAINTED_SPRING = [0.6, 0.8, 0.36] as const;

/** Mask sampling and colouring, shared verbatim by the ground programs and the 3D tree program. */
export const VEGETATION_SHADE_GLSL = `
// vegetationAtlas.ts mask layout: per level, two planes of 8 columns; per view (0 top, 1 mid, 2 side) 3 rows of 8 ids.
ivec2 vegCell(int level, int id, int view) {
  ivec2 o = level == 0 ? ivec2(0) : level == 1 ? ivec2(0, 1152) : level == 2 ? ivec2(1024, 1152) : level == 3 ? ivec2(1536, 1152) : ivec2(1792, 1152);
  return o + (128 >> level) * ivec2(id % 8, 3 * view + id / 8);
}

// The mask level whose cell is closest to the cell's size on screen (px).
int vegLevel(float cellPixels) {
  return clamp(int(floor(log2(128.0 / max(cellPixels, 1.0)) + 0.5)), 0, 4);
}

// Both planes of a view at cell uv (0..1 from the top left), bilinear within the cell. main: foliage luminance x coverage,
// wood luminance x coverage, foliage coverage, full-leaf silhouette; detail: wood coverage, foliage ink, wood ink.
bool vegMasks(highp sampler2D atlas, int level, int id, int view, vec2 uv, out vec4 main, out vec4 detail) {
  main = vec4(0.0);
  detail = vec4(0.0);
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return false;
  int s = 128 >> level;
  ivec2 o = vegCell(level, id, view), x = ivec2(8 * s, 0);
  vec2 g = clamp(uv * float(s), 0.5, float(s) - 0.5) - 0.5;
  ivec2 a = ivec2(g);
  vec2 t = g - vec2(a);
  ivec2 b = min(a + 1, ivec2(s - 1));
  ivec2 p = o + a, q = o + ivec2(b.x, a.y), r = o + ivec2(a.x, b.y), u = o + b;
  main = mix(mix(texelFetch(atlas, p, 0), texelFetch(atlas, q, 0), t.x), mix(texelFetch(atlas, r, 0), texelFetch(atlas, u, 0), t.x), t.y);
  if (main.a <= 0.0 && main.g <= 0.0) return false;
  detail = mix(mix(texelFetch(atlas, p + x, 0), texelFetch(atlas, q + x, 0), t.x), mix(texelFetch(atlas, r + x, 0), texelFetch(atlas, u + x, 0), t.x), t.y);
  return true;
}

// The leaf colour of a tree: its family tint, lighter or darker and 30 % towards the hue of its crown pigment (the look's
// pigment over the pigments' mean), then its season: a shedding crown takes its autumn hue and the spring's fresh green.
vec3 vegLeaf(vec3 tint, vec3 pigment, vec3 mean, bool sheds, vec3 autumnHue, vec3 springGreen, float autumn, float spring) {
  const vec3 L = vec3(0.2126, 0.7152, 0.0722);
  float lightness = dot(pigment, L) / max(dot(mean, L), 0.02);
  vec3 leaf = tint * lightness * (1.0 + (pigment / max(mean * lightness, 0.02) - 1.0) * 0.3);
  if (!sheds) return leaf;
  leaf = mix(leaf, autumnHue, 0.6 * autumn);
  return mix(leaf, springGreen, 0.32 * spring);
}

// The share of its foliage a tree keeps: all of it when evergreen, else by its own leaf-fall draw against the season's foliage,
// so a wood thins over the autumn instead of switching at once.
float vegRetained(bool sheds, float draw, float foliage) {
  return sheds ? smoothstep(draw - 0.12, draw + 0.12, foliage * 1.1 - 0.05) : 1.0;
}

// The twig veil of a bare crown: dense and darker than the branches, so a leafless wood reads as a crown, not bare ground.
const float VEG_TWIGS = 0.68;

// One pixel of a specimen, premultiplied: the retained foliage over the wood (bare branches when the leaves are gone) over the
// haze of fine twigs a bare crown keeps in its outline, each shaded by its luminance and inked by its ink mask (the parchment's
// engraving, strengthened: the masks' ink is thin at map scale), snow on the lit foliage and lightly on the wood.
vec4 vegShade(vec4 main, vec4 detail, vec3 leaf, vec3 wood, vec3 ink, float retained, float snow, vec3 snowColour) {
  float fc = main.b * retained, wc = detail.r, hc = VEG_TWIGS * main.b * (1.0 - retained);
  float fl = main.r / max(main.b, 0.004), wl = main.g / max(wc, 0.004);
  vec3 f = leaf * (0.1 + 0.8 * fl);
  vec3 w = wood * (0.3 + wl);
  vec3 twigs = mix(wood * (0.42 + 0.25 * fl), snowColour, 0.2 * snow);
  f = mix(f, snowColour * (0.82 + 0.18 * fl), snow * smoothstep(0.55, 0.9, fl));
  w = mix(w, snowColour * 0.92, 0.25 * snow * smoothstep(0.5, 0.85, wl));
  f = mix(f, ink, clamp(1.8 * detail.g / max(main.b, 0.004), 0.0, 1.0));
  w = mix(w, ink, clamp(1.8 * detail.b / max(wc, 0.004), 0.0, 1.0));
  vec3 under = w * wc + twigs * hc * (1.0 - wc);
  float a = wc + hc * (1.0 - wc);
  return vec4(f * fc + under * (1.0 - fc), fc + a * (1.0 - fc));
}
`;
