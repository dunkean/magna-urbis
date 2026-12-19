import { zlibSync, unzlibSync, strToU8, strFromU8 } from 'fflate';
import { parseTerrainSketch, type TerrainSketch } from '../../../rust/bridge/terrainSketch';
import { heightFromElevations, heightFromImage } from '../gen/terrain/import';
import { readHeightmap as readImage } from './heightmap';

export const HEIGHTMAP_FILE_TYPES = '.png,.jpg,.jpeg,.webp,.json,image/png,image/jpeg,image/webp,application/json';

export interface HeightmapFile {
  terrain: TerrainSketch;
  width?: number;
  dimensions?: { width: number; height: number };
  /** Black/white defaults when no metre elevations were embedded. */ elevationRange?: [number, number];
}
const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const channels: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const adam7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];
const luminance = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1;
  return i >>> 0;
});
function chunk(name: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12),
    view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(strToU8(name), 4);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < out.length - 4; i++) crc = crcTable[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  view.setUint32(out.length - 4, (crc ^ 0xffffffff) >>> 0);
  return out;
}

/** Grayscale 16-bit PNG; its embedded metre range also supports external image tools. */
export function heightmapPng(s: TerrainSketch, width: number, dimensions?: HeightmapFile['dimensions']): Uint8Array {
  let min = Infinity,
    max = -Infinity;
  for (const h of s.heights) {
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  const n = s.resolution,
    w = dimensions ? Math.max(1, Math.round((n * dimensions.width) / width)) : n,
    h = dimensions ? Math.max(1, Math.round((n * dimensions.height) / width)) : n,
    x0 = Math.floor((n - w) / 2),
    y0 = Math.floor((n - h) / 2),
    stride = w * 2 + 1,
    raw = new Uint8Array(h * stride);
  const samples = new DataView(raw.buffer),
    range = max - min;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      samples.setUint16(y * stride + 1 + x * 2, range ? Math.round(((s.heights[(y + y0) * n + x + x0] - min) / range) * 65535) : 0);
    }
  const header = new Uint8Array(13),
    view = new DataView(header.buffer);
  view.setUint32(0, w);
  view.setUint32(4, h);
  header[8] = 16;
  const parts = [signature, chunk('IHDR', header), chunk('tEXt', strToU8('magna-urbis\0' + JSON.stringify({ min, max, width, dimensions, units: 'm', seaLevel: 0 }))), chunk('IDAT', zlibSync(raw)), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

export async function readHeightmap(file: File, min = 0, max = 1200): Promise<HeightmapFile> {
  const png = /\.png$/i.test(file.name) || file.type === 'image/png';
  const maxBytes = png ? 136 * 1024 ** 2 : 32 * 1024 ** 2;
  if (file.size > maxBytes) throw new Error(`Fichier trop volumineux (${maxBytes / 1024 ** 2} Mio maximum).`);
  if (/\.json$/i.test(file.name) || file.type === 'application/json') {
    const data = JSON.parse(await file.text());
    const legacySketch = data.resolution <= 128 && Object.keys(data).every(k => ['version', 'resolution', 'heights'].includes(k));
    const terrain = parseTerrainSketch({ ...data, processing: data.processing ?? (data.kind === 'sketch' || legacySketch ? undefined : 'surface') });
    return { terrain, width: validWidth(data.width) };
  }
  const loadImage = async (): Promise<HeightmapFile> => {
    const image = await readImage(file, 4096);
    const resolution = Math.min(image.w, image.h);
    const decoded = heightFromImage(image.rgba, image.w, image.h, { mapSize: resolution, gridSize: resolution, minHeight: min, maxHeight: max });
    const terrain = parseTerrainSketch({ version: 1, resolution, heights: Array.from(decoded.data), processing: 'surface' }, false);
    return { terrain, elevationRange: [min, max] };
  };
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (signature.some((v, i) => bytes[i] !== v)) {
    if (/\.(jpe?g|webp)$/i.test(file.name) || /^image\/(jpeg|webp)$/.test(file.type)) return loadImage();
    throw new Error('Importez une heightmap PNG, JPEG, WebP ou JSON.');
  }
  const view = new DataView(bytes.buffer),
    idat: Uint8Array[] = [];
  let w = 0,
    h = 0,
    depth = 0,
    colour = 0,
    interlaced = false,
    palette: Uint8Array | undefined,
    width: number | undefined,
    dimensions: HeightmapFile['dimensions'],
    packed = 0,
    embeddedElevations = false;
  for (let p = 8; p + 12 <= bytes.length;) {
    const size = view.getUint32(p),
      name = strFromU8(bytes.subarray(p + 4, p + 8)),
      start = p + 8;
    if (size > bytes.length - p - 12) throw new Error('PNG tronqué.');
    if (name === 'IHDR') {
      if (size !== 13) throw new Error('En-tête PNG invalide.');
      w = view.getUint32(start);
      h = view.getUint32(start + 4);
      depth = bytes[start + 8];
      colour = bytes[start + 9];
      if (!w || !h || !channels[colour] || bytes[start + 10] || bytes[start + 11] || bytes[start + 12] > 1) throw new Error('En-tête PNG invalide.');
      if (depth < 8 || (depth === 8 && Math.max(w, h) > 4096)) return loadImage();
      if (![8, 16].includes(depth) || (colour === 3 && depth !== 8)) throw new Error('Utilisez un PNG 8 ou 16 bits.');
      if (Math.max(w, h) > 4096) throw new Error('La heightmap PNG doit mesurer entre 8 et 4096 pixels par côté.');
      interlaced = bytes[start + 12] === 1;
    } else if (name === 'PLTE') {
      if (!size || size > 768 || size % 3) throw new Error('Palette PNG invalide.');
      palette = bytes.subarray(start, start + size);
    } else if (name === 'tEXt') {
      const text = strFromU8(bytes.subarray(start, start + size));
      if (text.startsWith('magna-urbis\0')) {
        const meta = JSON.parse(text.slice(12));
        min = meta.min;
        max = meta.max;
        width = validWidth(meta.width);
        const d = meta.dimensions;
        if (d && validWidth(d.width) && validWidth(d.height) && Math.max(d.width, d.height) === width) dimensions = { width: d.width, height: d.height };
        embeddedElevations = true;
      }
    } else if (name === 'IDAT') {
      idat.push(bytes.subarray(start, start + size));
      packed += size;
    }
    p += size + 12;
  }
  if (!w || !h || !idat.length || (colour === 3 && !palette)) throw new Error('Données PNG invalides.');
  if ((dimensions ? Math.max(w, h) : Math.min(w, h)) < 8) throw new Error('La heightmap PNG doit mesurer entre 8 et 4096 pixels par côté.');
  if (!Number.isFinite(min) || !Number.isFinite(max) || min > max || min < -12000 || max > 12000) throw new Error('Plage d’altitude invalide (−12 000 à 12 000 m).');
  const compressed = new Uint8Array(packed);
  let offset = 0;
  for (const part of idat) {
    compressed.set(part, offset);
    offset += part.length;
  }
  const sampleBytes = depth / 8,
    bpp = channels[colour] * sampleBytes;
  const passes = (interlaced ? adam7 : [[0, 0, 1, 1]]).map(([x, y, dx, dy]) => ({ x, y, dx, dy, cols: Math.ceil((w - x) / dx), rows: Math.ceil((h - y) / dy) })).filter(pass => pass.cols > 0 && pass.rows > 0);
  const length = passes.reduce((sum, { cols, rows }) => sum + rows * (cols * bpp + 1), 0);
  const raw = unzlibSync(compressed, { out: new Uint8Array(length + 1) });
  if (raw.length !== length) throw new Error('Données PNG invalides.');
  const samples = new Float32Array(w * h);
  const limit = depth === 16 ? 65535 : 255;
  let cursor = 0;
  for (const { x, y, dx, dy, cols, rows } of passes) {
    let row = new Uint8Array(cols * bpp),
      previous = new Uint8Array(row.length);
    for (let j = 0; j < rows; j++) {
      const filter = raw[cursor++];
      if (filter > 4) throw new Error('Filtre PNG invalide.');
      for (let i = 0; i < row.length; i++) {
        const a = i >= bpp ? row[i - bpp] : 0,
          b = previous[i],
          c = i >= bpp ? previous[i - bpp] : 0;
        const p = a + b - c,
          pa = Math.abs(p - a),
          pb = Math.abs(p - b),
          pc = Math.abs(p - c);
        const predictor = filter === 1 ? a : filter === 2 ? b : filter === 3 ? Math.floor((a + b) / 2) : filter === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0;
        row[i] = raw[cursor++] + predictor;
      }
      const sample = (i: number) => (sampleBytes === 2 ? row[i] * 256 + row[i + 1] : row[i]);
      for (let i = 0; i < cols; i++) {
        const base = i * bpp;
        let value = sample(base);
        if (colour === 2 || colour === 6) value = luminance(value, sample(base + sampleBytes), sample(base + 2 * sampleBytes));
        if (colour === 3) {
          const index = value * 3;
          if (!palette || index >= palette.length) throw new Error('Indice de palette PNG invalide.');
          value = luminance(palette[index], palette[index + 1], palette[index + 2]);
        }
        samples[(y + j * dy) * w + x + i * dx] = min + (value / limit) * (max - min);
      }
      [row, previous] = [previous, row];
    }
  }
  if (dimensions) {
    // Restore the square simulation grid with replicated margins, leaving
    // every original sample in the visible frame at its exported position.
    const n = Math.max(w, h),
      x0 = Math.floor((n - w) / 2),
      y0 = Math.floor((n - h) / 2);
    const heights = Array.from({ length: n * n }, (_, i) => {
      const x = Math.max(0, Math.min(w - 1, (i % n) - x0));
      const y = Math.max(0, Math.min(h - 1, Math.floor(i / n) - y0));
      return samples[y * w + x];
    });
    return { terrain: parseTerrainSketch({ version: 1, resolution: n, heights, processing: 'surface' }, false), width, dimensions };
  }
  const n = Math.min(w, h);
  const heights = Array.from(w === n && h === n ? samples : heightFromElevations(samples, w, h, n, n).data);
  return { terrain: parseTerrainSketch({ version: 1, resolution: n, heights, processing: 'surface' }, false), width, ...(!embeddedElevations ? { elevationRange: [min, max] as [number, number] } : {}) };
}
function validWidth(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 500 && value <= 200000 ? value : undefined;
}
