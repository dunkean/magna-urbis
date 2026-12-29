import { unzlibSync } from 'fflate';
import type { GroundTextureData } from '../module';
import { smoothstep } from '../../util';

/** A brush ID selects the plan and elevation of the same specimen in either style. */
export const VEGETATION_FAMILIES = {
  broadleaf: { first: 0, count: 4 },
  conifer: { first: 4, count: 4 },
  palm: { first: 8, count: 2 },
  savanna: { first: 10, count: 3 },
  dead: { first: 13, count: 2 },
  leafless: { first: 15, count: 2 },
  shrub: { first: 17, count: 2 },
  orchard: { first: 19, count: 2 },
  grass: { first: 21, count: 3 },
  // Mediterranean evergreens (crowns.py): umbrella stone pines, squat olives, dense holm oaks, columnar cypresses.
  stonePine: { first: 24, count: 2 },
  olive: { first: 26, count: 2 },
  holmOak: { first: 28, count: 2 },
  cypress: { first: 30, count: 2 },
  // Biome specimens (crowns.py BIOME_SHEETS): birches, rainforest trees, mangroves, weeping willows, desert succulents, thorn
  // bushes, grass tussocks, arctic dwarf shrubs.
  birch: { first: 32, count: 2 },
  jungle: { first: 34, count: 2 },
  mangrove: { first: 36, count: 2 },
  willow: { first: 38, count: 2 },
  succulent: { first: 40, count: 2 },
  thorn: { first: 42, count: 2 },
  tussock: { first: 44, count: 2 },
  dwarf: { first: 46, count: 2 },
} as const;

export type VegetationFamily = keyof typeof VEGETATION_FAMILIES;

/** The family of a brush id. */
export function vegetationFamilyOf(id: number): VegetationFamily {
  for (const [name, { first, count }] of Object.entries(VEGETATION_FAMILIES)) if (id >= first && id < first + count) return name as VegetationFamily;
  throw new Error(`No vegetation family holds brush ${id}`);
}
export type VegetationStyle = 'painted' | 'inked' | 'paper';
/** Each picture is its own file, fetched by the first look that draws with it: together they weighed as much as all the page's code. */
type Picture = () => Promise<{ default: string }>;
const CROWNS: Record<VegetationStyle, Picture> = { painted: () => import('../../assets/vegetation/painted-crowns.png?inline'), inked: () => import('../../assets/vegetation/painted-inked-crowns.png?inline'), paper: () => import('../../assets/vegetation/paper-crowns.png?inline') };
const BILLBOARDS: Record<VegetationStyle, Picture> = {
  painted: () => import('../../assets/vegetation/painted-billboards.png?inline'),
  inked: () => import('../../assets/vegetation/painted-inked-billboards.png?inline'),
  paper: () => import('../../assets/vegetation/paper-billboards.png?inline'),
};
/** One load per style, shared by its readers; a failed one is asked again by the next reader. */
function oncePerStyle<T>(load: (style: VegetationStyle) => Promise<T>): (style: VegetationStyle) => Promise<T> {
  const held: Partial<Record<VegetationStyle, Promise<T>>> = {};
  return style =>
    (held[style] ??= load(style).catch(error => {
      delete held[style];
      throw error;
    }));
}

export const VEGETATION_COUNT = 48;
export const VEGETATION_CROWN_COLUMNS = 16;
export const VEGETATION_CROWN_ROWS = Math.ceil(VEGETATION_COUNT / VEGETATION_CROWN_COLUMNS);
export const VEGETATION_CROWN_CELL = 64;
export const VEGETATION_BILLBOARD_COLUMNS = 8;
export const VEGETATION_BILLBOARD_ROWS = 6;
export const VEGETATION_BILLBOARD_CELL = 128;
export const VEGETATION_BILLBOARD_BASE = 120;
const VEGETATION_BILLBOARD_MAX_MIP = 4;

/**
 * The 3D tree sprites (render/world/paintedTreesShader.ts), built from the billboard PNG at load: per level, the authored side
 * views premultiplied (8 columns, 6 rows of 48 specimens), then beside them the bark plane (R: bark x coverage). The levels are
 * prefiltered here because the tree layer uploads one nearest-filtered level. Two meta rows hold per specimen the mean colour of
 * its foliage art, then the 2D crown's mean shade and ink weights (crownPlans), which tie the 3D foliage to the 2D crown colour,
 * and in blue the billboard's size correction (billboardScale x 128), which ties its width to the 2D crown's diameter.
 */
export const VEGETATION_SPRITE_WIDTH = 2048;
export const VEGETATION_SPRITE_HEIGHT = 1152;
export const VEGETATION_SPRITE_LEVELS = [
  { cell: 128, x: 0, y: 0 },
  { cell: 64, x: 0, y: 768 },
  { cell: 32, x: 1024, y: 768 },
  { cell: 16, x: 1536, y: 768 },
  { cell: 8, x: 1792, y: 768 },
] as const;
export const VEGETATION_SPRITE_META = { x: 1920, y: 768 } as const;
// The rectangles immediately below the side-view mips exactly fit the plan brushes.
// The spatial trees can share the same texture binding and the same allocation.
export const VEGETATION_BOUGH_LEVELS = [
  { cell: 64, x: 1024, y: 960 },
  { cell: 32, x: 1536, y: 864 },
  { cell: 16, x: 1792, y: 816 },
] as const;

interface AtlasPixels {
  width: number;
  height: number;
  data: Uint8Array;
}

function paeth(left: number, up: number, corner: number): number {
  const p = left + up - corner;
  const a = Math.abs(p - left),
    b = Math.abs(p - up),
    c = Math.abs(p - corner);
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

/** Decode the packed channels directly. A browser image decoder can alter them through color conversion or alpha rounding. */
async function decodeVegetationAtlas(picture: Picture, width: number, height: number): Promise<AtlasPixels> {
  const { default: url } = await picture();
  const prefix = 'data:image/png;base64,';
  if (!url.startsWith(prefix)) throw new Error('Vegetation atlas PNG was not inlined');
  const binary = atob(url.slice(prefix.length));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  if (view.getUint32(16) !== width || view.getUint32(20) !== height || bytes[24] !== 8 || bytes[25] !== 6 || bytes[28] !== 0) {
    throw new Error(`Vegetation atlas must be a non-interlaced ${width}×${height} RGBA8 PNG`);
  }
  const chunks: Uint8Array[] = [];
  for (let at = 8; at + 12 <= bytes.length;) {
    const length = view.getUint32(at);
    const type = view.getUint32(at + 4);
    if (type === 0x49444154) chunks.push(bytes.subarray(at + 8, at + 8 + length)); // IDAT
    if (type === 0x49454e44) break; // IEND
    at += length + 12;
  }
  const packed = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    packed.set(chunk, at);
    at += chunk.length;
  }
  const raw = unzlibSync(packed);
  const stride = width * 4;
  if (raw.length !== height * (stride + 1)) throw new Error('Vegetation atlas scanlines do not match its dimensions');
  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    const source = y * (stride + 1) + 1;
    const filter = raw[source - 1];
    for (let x = 0; x < stride; x++) {
      const i = row + x;
      const left = x >= 4 ? data[i - 4] : 0;
      const up = y > 0 ? data[i - stride] : 0;
      const corner = y > 0 && x >= 4 ? data[i - stride - 4] : 0;
      const predictor = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? (left + up) >> 1 : paeth(left, up, corner);
      data[i] = raw[source + x] + predictor;
    }
  }
  return { width, height, data };
}

/** The share of an authored pixel (straight RGB, 0..1) that is bark, fruit or blossom rather than foliage: warm or neutral
 * (red at least green) and not yellow-green (green well over blue). Dead and leafless specimens are all wood and twigs, grass
 * keeps its authored colour: both stay natural whole. */
const WHOLE_ART: ReadonlySet<VegetationFamily> = new Set(['dead', 'leafless', 'grass', 'tussock']);
const wholeArt = Array.from({ length: VEGETATION_COUNT }, (_, id) => WHOLE_ART.has(vegetationFamilyOf(id)));

/** Coverage at which a texel counts towards a silhouette's width: the billboard's mean discard level (paintedTreesShader.ts). */
const SILHOUETTE_ALPHA = 0.5;
/** Bounds of the billboard size correction. The upper bound is the largest scale encoded in one atlas byte. */
export const VEGETATION_BILLBOARD_SCALE = { min: 0.67, max: 255 / 128 } as const;

/** Width, height and area as shares of the sprite cell, using its visible silhouette. */
function silhouette(data: Uint8Array, width: number, x0: number, y0: number, cell: number): { width: number; height: number; area: number } {
  let left = cell,
    top = cell,
    right = -1,
    bottom = -1,
    texels = 0;
  for (let y = 0; y < cell; y++)
    for (let x = 0; x < cell; x++) {
      if (data[((y0 + y) * width + x0 + x) * 4 + 3] / 255 <= SILHOUETTE_ALPHA) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      texels++;
    }
  return { width: Math.max(0, right - left + 1) / cell, height: Math.max(0, bottom - top + 1) / cell, area: texels / (cell * cell) };
}

/**
 * Per specimen, how the 2D crown lays its plan (vegetationCrownTexture, 64 px level) as a mean over its coverage: `shade` the
 * weight of the leaf colour, `ink` the weight of the ink. Painted map (paintedCommon.glsl paintLay): leaf x shade under
 * min(1.3 ink, coverage) of ink. Parchment (paperMarks.glsl paperMarkPaint): the fill under 0.9 ink of ink. `diameter`: the
 * plan's crown diameter as a share of its cell, the mean of its two axes (the ground turns the plan at random).
 */
function crownPlans(style: VegetationStyle, crowns: AtlasPixels): { weights: Float32Array; diameter: Float32Array; area: Float32Array } {
  const cell = VEGETATION_CROWN_CELL,
    width = crowns.width,
    firstCell = style === 'paper' ? 8 : 4,
    top = VEGETATION_CROWN_ROWS * (cell - firstCell),
    out = new Float32Array(VEGETATION_COUNT * 2),
    diameter = new Float32Array(VEGETATION_COUNT),
    area = new Float32Array(VEGETATION_COUNT);
  for (let id = 0; id < VEGETATION_COUNT; id++) {
    const x0 = (id % VEGETATION_CROWN_COLUMNS) * cell,
      y0 = top + Math.floor(id / VEGETATION_CROWN_COLUMNS) * cell;
    const shape = silhouette(crowns.data, width, x0, y0, cell);
    diameter[id] = 0.5 * (shape.width + shape.height);
    area[id] = shape.area;
    let coverage = 0,
      shade = 0,
      ink = 0;
    for (let y = y0; y < y0 + cell; y++)
      for (let x = x0; x < x0 + cell; x++) {
        const at = (y * width + x) * 4,
          alpha = crowns.data[at + 3] / 255;
        if (alpha <= 0) continue;
        coverage += alpha;
        if (style !== 'paper') {
          const k = Math.min(1.3 * (crowns.data[at + 1] / 255), alpha);
          shade += (crowns.data[at] / 255) * (1 - k);
          ink += k;
        } else {
          const k = 0.9 * (crowns.data[at] / 255);
          shade += alpha * (1 - k);
          ink += k;
        }
      }
    out[2 * id] = coverage > 0 ? shade / coverage : 0.6;
    out[2 * id + 1] = coverage > 0 ? ink / coverage : 0;
  }
  return { weights: out, diameter, area };
}

const BARE_FAMILIES: ReadonlySet<VegetationFamily> = new Set(['dead', 'leafless']);
/** Match the drawn width: the side view's widest silhouette is the plan's diameter, both measured on the art. On Parchment
 * the plan is a filled stamp and the upright art often has open branches, so also match their visible area at the tilt of
 * the transition. Bound the adjustment to keep natural proportions across specimens. Grass keeps its symbol size. */
function billboardScale(style: VegetationStyle, id: number, diameter: number, area: number, side: ReturnType<typeof silhouette>): number {
  const family = vegetationFamilyOf(id);
  if (family === 'grass' || diameter <= 0 || side.width <= 0) return 1;
  const width = diameter / side.width;
  const paperCrown = style === 'paper' && !BARE_FAMILIES.has(family);
  const fit = paperCrown ? Math.max(width, 1.08 * Math.sqrt(area / side.area)) : width;
  return Math.min(VEGETATION_BILLBOARD_SCALE.max, Math.max(VEGETATION_BILLBOARD_SCALE.min, fit));
}

/** The 3D tree sprites of a style (VEGETATION_SPRITE_LEVELS layout), built once from the billboard and crown PNGs. */
export const loadVegetationSprites = oncePerStyle(async (style): Promise<AtlasPixels> => {
  const cell = VEGETATION_BILLBOARD_CELL,
    size = [VEGETATION_BILLBOARD_COLUMNS * cell, VEGETATION_BILLBOARD_ROWS * cell] as const,
    [art, crowns] = await Promise.all([decodeVegetationAtlas(BILLBOARDS[style], ...size), crownAtlas(style)]),
    width = VEGETATION_SPRITE_WIDTH,
    data = new Uint8Array(width * VEGETATION_SPRITE_HEIGHT * 4),
    columns = VEGETATION_BILLBOARD_COLUMNS,
    rows = Math.ceil(VEGETATION_COUNT / columns),
    plane = columns * cell,
    mean = new Float64Array(VEGETATION_COUNT * 4);
  // Level 0: the authored art premultiplied, its bark plane, and the foliage's mean colour per specimen.
  for (let y = 0; y < rows * cell; y++)
    for (let x = 0; x < plane; x++) {
      const from = (y * art.width + x) * 4,
        alpha = art.data[from + 3] / 255;
      if (alpha <= 0) continue;
      const r = art.data[from] / 255,
        g = art.data[from + 1] / 255,
        b = art.data[from + 2] / 255,
        id = Math.floor(y / cell) * columns + Math.floor(x / cell),
        bark = wholeArt[id] ? 1 : smoothstep(0, 0.04, r - g - 0.35 * (g - b) + 0.03),
        to = (y * width + x) * 4,
        leaf = alpha * (1 - bark);
      data[to] = Math.round(255 * r * alpha);
      data[to + 1] = Math.round(255 * g * alpha);
      data[to + 2] = Math.round(255 * b * alpha);
      data[to + 3] = art.data[from + 3];
      data[to + plane * 4] = Math.round(255 * bark * alpha);
      data[to + plane * 4 + 3] = art.data[from + 3];
      mean[4 * id] += r * leaf;
      mean[4 * id + 1] += g * leaf;
      mean[4 * id + 2] += b * leaf;
      mean[4 * id + 3] += leaf;
    }
  // Coarser levels: 2 x 2 means of the premultiplied texels, cell by cell (cells halve with the level, so none bleeds).
  for (let level = 1; level < VEGETATION_SPRITE_LEVELS.length; level++) {
    const src = VEGETATION_SPRITE_LEVELS[level - 1],
      dst = VEGETATION_SPRITE_LEVELS[level],
      w = 2 * columns * dst.cell,
      h = rows * dst.cell;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const a = ((src.y + 2 * y) * width + src.x + 2 * x) * 4,
          to = ((dst.y + y) * width + dst.x + x) * 4;
        for (let c = 0; c < 4; c++) data[to + c] = (data[a + c] + data[a + 4 + c] + data[a + width * 4 + c] + data[a + width * 4 + 4 + c] + 2) >> 2;
      }
  }
  // Meta rows: the foliage art's mean colour, then the 2D crown's shade and ink weights and the billboard's size correction.
  const { weights, diameter, area } = crownPlans(style, crowns),
    { x: mx, y: my } = VEGETATION_SPRITE_META;
  for (let id = 0; id < VEGETATION_COUNT; id++) {
    const leaf = mean[4 * id + 3],
      top = (my * width + mx + id) * 4,
      below = top + width * 4;
    for (let c = 0; c < 3; c++) data[top + c] = leaf > 0 ? Math.round((255 * mean[4 * id + c]) / leaf) : 128;
    data[top + 3] = 255;
    data[below] = Math.round(255 * weights[2 * id]);
    data[below + 1] = Math.round(255 * weights[2 * id + 1]);
    const side = silhouette(art.data, art.width, (id % columns) * cell, Math.floor(id / columns) * cell, cell);
    data[below + 2] = Math.round(128 * billboardScale(style, id, diameter[id], area[id], side));
    data[below + 3] = 255;
    // Measure the tree within its transparent border, so the skeleton reaches the same
    // height and girth as its profile. The plan diameter normalises the foliage cutouts.
    const shape = below + width * 4;
    data[shape] = Math.round(255 * side.width);
    data[shape + 1] = Math.round(255 * side.height);
    data[shape + 2] = Math.round(255 * diameter[id]);
    data[shape + 3] = 255;
  }
  for (const level of VEGETATION_BOUGH_LEVELS) {
    const first = crowns.height - 2 * VEGETATION_CROWN_ROWS * (VEGETATION_CROWN_CELL - level.cell) - VEGETATION_CROWN_ROWS * level.cell;
    const bytes = VEGETATION_CROWN_COLUMNS * level.cell * 4;
    for (let row = 0; row < VEGETATION_CROWN_ROWS * level.cell; row++) {
      const offset = (first + row) * crowns.width * 4;
      data.set(crowns.data.subarray(offset, offset + bytes), ((level.y + row) * width + level.x) * 4);
    }
  }
  return { width, height: VEGETATION_SPRITE_HEIGHT, data };
});

/** The PNG holds straight RGB. This descriptor holds premultiplied bytes, suitable for GL mip generation and ONE blending. */
export interface VegetationBillboardAtlas extends AtlasPixels {
  maxMipLevel: number;
}

export const loadVegetationBillboards = oncePerStyle(async (style): Promise<VegetationBillboardAtlas> => {
  const atlas = await decodeVegetationAtlas(BILLBOARDS[style], VEGETATION_BILLBOARD_COLUMNS * VEGETATION_BILLBOARD_CELL, VEGETATION_BILLBOARD_ROWS * VEGETATION_BILLBOARD_CELL);
  const { data } = atlas;
  for (let i = 0; i < data.length; i += 4) {
    const coverage = data[i + 3] / 255;
    data[i] = Math.round(data[i] * coverage);
    data[i + 1] = Math.round(data[i + 1] * coverage);
    data[i + 2] = Math.round(data[i + 2] * coverage);
  }
  return { ...atlas, maxMipLevel: VEGETATION_BILLBOARD_MAX_MIP };
});

/** Crown mips are individually packed so filtering never pulls in the neighbouring specimen. */
const crownAtlas = oncePerStyle((style): Promise<AtlasPixels> => {
  const firstCell = style === 'paper' ? 8 : 4;
  const width = VEGETATION_CROWN_COLUMNS * VEGETATION_CROWN_CELL;
  const height = VEGETATION_CROWN_ROWS * (2 * VEGETATION_CROWN_CELL - firstCell);
  return decodeVegetationAtlas(CROWNS[style], width, height);
});

export async function vegetationCrownTexture(name: string, style: VegetationStyle): Promise<GroundTextureData> {
  return { name, ...(await crownAtlas(style)), format: 'rgba8', filter: 'nearest' };
}

/** Level zero of the inked atlas, also used to stamp the gardens in the town's live plan and drape. */
export async function inkedTownCrownTexture(): Promise<AtlasPixels> {
  const { width, data } = await crownAtlas('inked');
  const height = VEGETATION_CROWN_ROWS * VEGETATION_CROWN_CELL;
  return { width, height, data: data.subarray(data.length - width * height * 4) };
}
