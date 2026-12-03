import { unzlibSync } from 'fflate';
import paintedBillboards from '../../assets/vegetation/painted-billboards.png?inline';
import paintedMasks from '../../assets/vegetation/painted-masks.png?inline';
import paperBillboards from '../../assets/vegetation/paper-billboards.png?inline';
import paperMasks from '../../assets/vegetation/paper-masks.png?inline';
import type { GroundTextureData } from '../module';

/** A brush ID selects the same specimen in both styles at every elevation. */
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
} as const;

export type VegetationFamily = keyof typeof VEGETATION_FAMILIES;
export type VegetationStyle = 'painted' | 'paper';

export const VEGETATION_DIMENSIONS = {
  broadleaf: { crownDiameterM: 12, heightM: 16 },
  conifer: { crownDiameterM: 8, heightM: 18 },
  palm: { crownDiameterM: 7, heightM: 12 },
  savanna: { crownDiameterM: 12, heightM: 8 },
  dead: { crownDiameterM: 5, heightM: 12 },
  leafless: { crownDiameterM: 12, heightM: 16 },
  shrub: { crownDiameterM: 3, heightM: 2 },
  orchard: { crownDiameterM: 6, heightM: 5 },
  grass: { crownDiameterM: 0.8, heightM: 0.5 },
} as const satisfies Record<VegetationFamily, { crownDiameterM: number; heightM: number }>;

export const VEGETATION_MASK_WIDTH = 2048;
export const VEGETATION_MASK_HEIGHT = 1728;
export const VEGETATION_MASK_COLUMNS = 8;
export const VEGETATION_MASK_ROWS_PER_VIEW = 3;
export const VEGETATION_MASK_LEVELS = [
  { cell: 128, x: 0, y: 0 },
  { cell: 64, x: 0, y: 1152 },
  { cell: 32, x: 1024, y: 1152 },
  { cell: 16, x: 1536, y: 1152 },
  { cell: 8, x: 1792, y: 1152 },
] as const;
/** Positions in the largest cell, from the top left edge, in top/mid/side order. */
export const VEGETATION_MASK_ANCHORS = [
  [64, 64],
  [64, 92],
  [64, 120],
] as const;
/** Base-level texels per longer nominal family dimension, shared by all three views. */
export const VEGETATION_MASK_SPAN = 96;

export const VEGETATION_COUNT = 24;
export const VEGETATION_CROWN_COLUMNS = 16;
export const VEGETATION_CROWN_ROWS = Math.ceil(VEGETATION_COUNT / VEGETATION_CROWN_COLUMNS);
export const VEGETATION_CROWN_CELL = 64;
export const VEGETATION_BILLBOARD_COLUMNS = 8;
export const VEGETATION_BILLBOARD_ROWS = 4;
export const VEGETATION_BILLBOARD_CELL = 128;
export const VEGETATION_BILLBOARD_BASE = 120;
// Below 8 px per cell, the transparent gutter no longer isolates adjacent sprites for bilinear sampling.
export const VEGETATION_BILLBOARD_MAX_MIP = 4;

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
function decodeVegetationAtlas(url: string, width: number, height: number): AtlasPixels {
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

const masks: Partial<Record<VegetationStyle, AtlasPixels>> = {};

/** PNG values are coverage-weighted mask data so both planes can be filtered together.
 * The right plane stores wood coverage and the two ink masks. Its alpha is reserved.
 */
export function loadVegetationMasks(style: VegetationStyle): AtlasPixels {
  return (masks[style] ??= decodeVegetationAtlas(style === 'painted' ? paintedMasks : paperMasks, VEGETATION_MASK_WIDTH, VEGETATION_MASK_HEIGHT));
}

export function vegetationMaskTexture(name: string, style: VegetationStyle): GroundTextureData {
  return { name, ...loadVegetationMasks(style), format: 'rgba8', filter: 'nearest' };
}

/** The PNG holds straight RGB. This descriptor holds premultiplied bytes, suitable for GL mip generation and ONE blending. */
export interface VegetationBillboardAtlas extends AtlasPixels {
  maxMipLevel: number;
}

const billboards: Partial<Record<VegetationStyle, Promise<VegetationBillboardAtlas>>> = {};

export function loadVegetationBillboards(style: VegetationStyle): Promise<VegetationBillboardAtlas> {
  return (billboards[style] ??= Promise.resolve().then(() => {
    const atlas = decodeVegetationAtlas(style === 'painted' ? paintedBillboards : paperBillboards, VEGETATION_BILLBOARD_COLUMNS * VEGETATION_BILLBOARD_CELL, VEGETATION_BILLBOARD_ROWS * VEGETATION_BILLBOARD_CELL);
    const { data } = atlas;
    for (let i = 0; i < data.length; i += 4) {
      const coverage = data[i + 3] / 255;
      data[i] = Math.round(data[i] * coverage);
      data[i + 1] = Math.round(data[i + 1] * coverage);
      data[i + 2] = Math.round(data[i + 2] * coverage);
    }
    return { ...atlas, maxMipLevel: VEGETATION_BILLBOARD_MAX_MIP };
  }));
}

/** Crown mips are individually packed so filtering never pulls in the neighbouring specimen. */
export function vegetationCrownTexture(name: string, url: string, firstCell: 4 | 8): GroundTextureData {
  const width = VEGETATION_CROWN_COLUMNS * VEGETATION_CROWN_CELL;
  const height = VEGETATION_CROWN_ROWS * (2 * VEGETATION_CROWN_CELL - firstCell);
  return { name, ...decodeVegetationAtlas(url, width, height), format: 'rgba8', filter: 'nearest' };
}
