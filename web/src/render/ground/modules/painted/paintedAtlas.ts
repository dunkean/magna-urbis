/**
 * The painted tree atlas as one GPU texture, and the brush tables of tree_brushes.rs as a small data texture.
 *
 * uPaintedAtlas (RGBA8: R shade, G ink, B 0, A coverage): the five Atlas levels of tree_brushes.rs (cells 4, 8, 16, 32, 64 px,
 * 16 columns, 156 brushes in manifest order) stacked top to bottom, level L at row 40 * (2^L - 1). The 32 and 64 px levels are
 * the runtime PNGs (fetched by URL, loadPaintedAtlas); 16, 8 and 4 are made from 32 exactly like Atlas::load's halve() (coverage-weighted
 * shade, mean ink and cover).
 *
 * uPaintedFlora (RGBA32F, 5 texels wide): rows 0..69 hold table(biome, setting, needle) in Flora::new's order
 * ((biome * 5 + setting) * 2 + needle): texels 0..3 = (family id, weight), texel 4 = (entry count, total weight). Rows 70.. hold
 * the families by id: texel 0 = (first brush, count, radius scale, deciduous), texel 1 = tint rgb (ground tints for spruce and birch).
 */
import { unzlibSync } from 'fflate';
import atlasJson from '../../../assets/painted-trees/runtime/atlas.json';
import png32Url from '../../../assets/painted-trees/runtime/trees-32.png?url';
import png64Url from '../../../assets/painted-trees/runtime/trees-64.png?url';
import type { GroundTextureData } from '../../module';

// The shader folds this geometry into its address arithmetic in paintedCommon.glsl.
const ATLAS_COLUMNS = 16;
const ROWS = 10;
/** Smallest level cell (tree_brushes.rs SMALLEST_CELL) and the level count (4..64 px). */
const ATLAS_SMALLEST = 4;
const ATLAS_LEVELS = 5;

function assertAtlasLayout(): void {
  const { columns, brushes, cells, families } = atlasJson;
  if (columns !== ATLAS_COLUMNS || !Number.isInteger(brushes) || Math.ceil(brushes / columns) !== ROWS || cells.length !== 2 || cells[0] !== 32 || cells[1] !== 64) {
    throw new Error('Painted tree atlas requires 16 columns, 10 rows and 32/64 px source cells');
  }
  for (const [name, { first, count }] of Object.entries(families)) {
    if (!Number.isInteger(first) || first < 0 || !Number.isInteger(count) || count < 1 || first + count > brushes) throw new Error(`Painted tree atlas has an invalid brush range for ${name}`);
  }
}

/** Decodes a non-interlaced 8-bit RGBA PNG (the runtime atlas format) synchronously. */
export function decodePng(bytes: Uint8Array): { width: number; height: number; data: Uint8Array } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let width = 0,
    height = 0;
  const idat: Uint8Array[] = [];
  while (at < bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      if (body[8] !== 8 || body[9] !== 6 || body[12] !== 0) throw new Error('Tree atlas must be non-interlaced RGBA8');
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    at += 12 + length;
  }
  const packed = new Uint8Array(idat.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of idat) {
    packed.set(part, offset);
    offset += part.length;
  }
  const raw = unzlibSync(packed);
  const stride = width * 4;
  if (raw.length !== height * (stride + 1)) throw new Error('Tree atlas PNG scanline data does not match its dimensions');
  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? data[y * stride + x - 4] : 0;
      const up = y > 0 ? data[(y - 1) * stride + x] : 0;
      const corner = x >= 4 && y > 0 ? data[(y - 1) * stride + x - 4] : 0;
      let value = line[x];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const [pa, pb, pc] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      }
      data[y * stride + x] = value & 255;
    }
  }
  return { width, height, data };
}

/** tree_brushes.rs halve(): coverage-weighted shade, mean ink and coverage, rounded to bytes. */
export function halve(data: Uint8Array, width: number, height: number): Uint8Array {
  const [w, h] = [width / 2, height / 2];
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const [x, y] = [2 * (i % w), 2 * Math.floor(i / w)];
    const quad = [
      [x, y],
      [x + 1, y],
      [x, y + 1],
      [x + 1, y + 1],
    ].map(([qx, qy]) => data.subarray((qy * width + qx) * 4, (qy * width + qx) * 4 + 4));
    const cover = quad.reduce((s, t) => s + t[3], 0);
    const shade = cover > 0 ? quad.reduce((s, t) => s + t[0] * t[3], 0) / cover : quad.reduce((s, t) => s + t[0], 0) / 4;
    const ink = quad.reduce((s, t) => s + t[1], 0);
    // Rust rounds half away from zero; values are non-negative, so floor(v + 0.5) matches.
    out.set([shade, ink / 4, 0, cover / 4].map(v => Math.min(255, Math.max(0, Math.floor(v + 0.5)))), i * 4);
  }
  return out;
}

/** The stacked atlas from the 32 and 64 px PNG bytes (pure; tests read the files). */
export function paintedAtlasTexture(pngs: { png32: Uint8Array; png64: Uint8Array }): GroundTextureData {
  assertAtlasLayout();
  const levels: Uint8Array[] = [];
  for (const [level, cell, png] of [
    [3, 32, pngs.png32],
    [4, 64, pngs.png64],
  ] as const) {
    const { width, height, data } = decodePng(png);
    if (width !== ATLAS_COLUMNS * cell || height !== ROWS * cell) throw new Error(`Painted tree atlas ${cell} px cells require a ${ATLAS_COLUMNS * cell}×${ROWS * cell} PNG, got ${width}×${height}`);
    levels[level] = data;
  }
  for (let l = 2; l >= 0; l--) levels[l] = halve(levels[l + 1], ATLAS_COLUMNS * (ATLAS_SMALLEST << (l + 1)), ROWS * (ATLAS_SMALLEST << (l + 1)));
  const width = ATLAS_COLUMNS * (ATLAS_SMALLEST << (ATLAS_LEVELS - 1));
  const height = ROWS * ATLAS_SMALLEST * (2 ** ATLAS_LEVELS - 1);
  const data = new Uint8Array(width * height * 4);
  for (let l = 0; l < ATLAS_LEVELS; l++) {
    const cell = ATLAS_SMALLEST << l;
    const levelWidth = ATLAS_COLUMNS * cell;
    const top = ROWS * ATLAS_SMALLEST * (2 ** l - 1);
    for (let y = 0; y < ROWS * cell; y++) data.set(levels[l].subarray(y * levelWidth * 4, (y + 1) * levelWidth * 4), (top + y) * width * 4);
  }
  return { name: 'uPaintedAtlas', width, height, format: 'rgba8', data, filter: 'nearest' };
}

let atlas: Promise<GroundTextureData> | undefined;

/**
 * The runtime PNGs fetched as assets and decoded here, once. Not createImageBitmap: the 16, 8 and 4 px levels are halve()d from
 * the 32 px bytes, so the exact straight RGBA is needed on the CPU, and reading an ImageBitmap back goes through a premultiplied
 * canvas that loses low-coverage texels. The PNG bytes decode losslessly in a few milliseconds.
 */
export function loadPaintedAtlas(): Promise<GroundTextureData> {
  const bytes = (url: string) => fetch(url).then(async response => {
    if (!response.ok) throw new Error(`Tree atlas ${url}: ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  });
  atlas ??= Promise.all([bytes(png32Url), bytes(png64Url)]).then(([png32, png64]) => paintedAtlasTexture({ png32, png64 }));
  // A failed fetch must not stick: the next context retries.
  atlas.catch(() => (atlas = undefined));
  return atlas;
}

type Setting = 'woods' | 'scrub' | 'marsh' | 'orchard' | 'hedge';
type Biome = 'temperate' | 'boreal' | 'mediterranean' | 'steppe' | 'savanna' | 'desert' | 'tropical';
type Table = readonly (readonly [string, number])[];
export const SETTINGS: readonly Setting[] = ['woods', 'scrub', 'marsh', 'orchard', 'hedge'];
const BIOMES: readonly Biome[] = ['temperate', 'boreal', 'mediterranean', 'steppe', 'savanna', 'desert', 'tropical'];

/** tree_brushes.rs table(), in the same match order. */
function table(biome: Biome, setting: Setting, needle: boolean): Table {
  const is = (...b: Biome[]) => b.includes(biome);
  if (setting === 'woods' && needle) {
    if (is('temperate', 'boreal', 'steppe')) return [['spruce', 1]];
    if (is('mediterranean')) return [['umbrella-pine', 3], ['narrow-cypress-poplar', 1]];
    if (is('savanna', 'desert')) return [['acacia', 1]];
    return [['jungle-broadleaf', 1]];
  }
  const woods: Record<Biome, Table> = {
    temperate: [['broadleaf-large', 4], ['broadleaf-medium', 4], ['fruit-orchard', 1.5], ['birch', 0.5]],
    boreal: [['birch', 3], ['broadleaf-medium', 1]],
    mediterranean: [['broadleaf-medium', 3], ['olive', 2], ['umbrella-pine', 1]],
    steppe: [['broadleaf-medium', 2], ['birch', 1], ['shrub-bush', 1]],
    savanna: [['acacia', 4], ['baobab', 1]],
    desert: [['acacia', 2], ['doum-palm', 1], ['date-palm', 1]],
    tropical: [['jungle-broadleaf', 5], ['coconut-palm', 1], ['bamboo', 0.5], ['banana-clump', 0.5]],
  };
  const scrub: Record<Biome, Table> = {
    temperate: [['shrub-bush', 3], ['broadleaf-medium', 1]],
    boreal: [['shrub-bush', 2], ['birch', 1]],
    mediterranean: [['shrub-bush', 2], ['olive', 1]],
    steppe: [['shrub-bush', 2], ['desert-scrub', 1]],
    savanna: [['desert-scrub', 2], ['acacia', 1]],
    desert: [['desert-scrub', 3], ['cactus-succulent', 1]],
    tropical: [['fern-thicket', 1], ['shrub-bush', 1], ['banana-clump', 0.5]],
  };
  const marsh: Record<Biome, Table> = {
    temperate: [['willow', 3], ['shrub-bush', 1]],
    boreal: [['willow', 1]],
    steppe: [['willow', 1]],
    mediterranean: [['willow', 1], ['narrow-cypress-poplar', 1]],
    savanna: [['doum-palm', 1], ['mangrove', 1]],
    desert: [['doum-palm', 2], ['date-palm', 1]],
    tropical: [['mangrove', 1]],
  };
  const orchard: Record<Biome, Table> = {
    temperate: [['fruit-orchard', 1]],
    boreal: [['fruit-orchard', 1]],
    mediterranean: [['olive', 2], ['fruit-orchard', 1]],
    steppe: [['fruit-orchard', 2], ['olive', 1]],
    savanna: [['date-palm', 1], ['fruit-orchard', 1]],
    desert: [['date-palm', 1]],
    tropical: [['banana-clump', 1], ['coconut-palm', 1], ['fruit-orchard', 1]],
  };
  if (setting === 'woods') return woods[biome];
  if (setting === 'scrub') return scrub[biome];
  if (setting === 'marsh') return marsh[biome];
  if (setting === 'orchard') return orchard[biome];
  return biome === 'desert' ? [['desert-scrub', 1]] : biome === 'tropical' ? [['hedge-clump', 2], ['bamboo', 1]] : [['hedge-clump', 1]];
}

const GROUND_TINTS: Record<string, string> = { spruce: '#539667', birch: '#A0EB91' };
const DECIDUOUS = new Set(['broadleaf-large', 'broadleaf-medium', 'birch', 'willow', 'fruit-orchard']);
export const FAMILY_NAMES = Object.keys(atlasJson.families).sort();
export const FAMILY_ROW = BIOMES.length * SETTINGS.length * 2;
export const familyId = (name: string): number => {
  const id = FAMILY_NAMES.indexOf(name);
  if (id < 0) throw new Error(`Tree atlas has no ${name} family`);
  return id;
};
const hex = (text: string): number[] => {
  const value = parseInt(text.replace('#', ''), 16);
  return [16, 8, 0].map(shift => ((value >> shift) & 255) / 255);
};

let floraTexture: GroundTextureData | undefined;

export function paintedFloraTexture(): GroundTextureData {
  if (floraTexture) return floraTexture;
  assertAtlasLayout();
  const rows = FAMILY_ROW + FAMILY_NAMES.length;
  const data = new Float32Array(rows * 5 * 4);
  BIOMES.forEach((biome, b) =>
    SETTINGS.forEach((setting, s) =>
      [false, true].forEach((needle, n) => {
        const entries = table(biome, setting, needle);
        const row = (b * SETTINGS.length + s) * 2 + n;
        if (entries.length > 4) throw new Error('Flora table rows hold four entries');
        entries.forEach(([name, weight], k) => data.set([familyId(name), weight, 0, 0], (row * 5 + k) * 4));
        data.set([entries.length, entries.reduce((sum, [, w]) => sum + w, 0), 0, 0], (row * 5 + 4) * 4);
      }),
    ),
  );
  const families = atlasJson.families as Record<string, { first: number; count: number; radius: number; tint: string }>;
  FAMILY_NAMES.forEach((name, id) => {
    const family = families[name];
    data.set([family.first, family.count, family.radius, DECIDUOUS.has(name) ? 1 : 0], ((FAMILY_ROW + id) * 5) * 4);
    data.set([...hex(GROUND_TINTS[name] ?? family.tint), 0], ((FAMILY_ROW + id) * 5 + 1) * 4);
  });
  return (floraTexture = { name: 'uPaintedFlora', width: 5, height: rows, format: 'rgba32f', data, filter: 'nearest' });
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Flora::new's map-wide part: cumulative biome edges and the blossom share of the date. */
export function floraClimate(temperature: number, rainfall: number, date: number): { biomes: number[]; flowering: number } {
  const humid = rainfall / Math.max(20 * temperature + 280, 120);
  const arid = 1 - smooth(0.3, 0.75, humid);
  const dry = 1 - smooth(0.75, 1.6, humid);
  const hot = smooth(18, 24, temperature);
  const cold = 1 - smooth(0, 6, temperature);
  const warm = smooth(11, 15, temperature);
  const semi = dry - arid;
  const shares = [(1 - hot) * (1 - dry) * (1 - cold), (1 - hot) * (1 - dry) * cold, (1 - hot) * semi * warm, (1 - hot) * semi * (1 - warm), hot * semi, arid, hot * (1 - dry)];
  const total = shares.reduce((a, b) => a + b, 0);
  let running = 0;
  const biomes = shares.map(share => (running += share / total));
  const d = ((date % 1) + 1) % 1;
  return { biomes, flowering: smooth(0.12, 0.19, d) * (1 - smooth(0.3, 0.37, d)) };
}
