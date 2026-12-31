import type { LandDetail } from '../../../../rust/bridge/terrainForest';
import { rowAxisOfByte } from '../orchardRows';
import { LAND_CLASSES, LAND_CLASS_LOOKS, ROW_LEVEL_SHIFT, rowSpacingOfLevel } from '../style/landClasses';
import { smoothstep } from '../util';
import { gridByte, onGrid } from '../vegetation/placement';
import { TUFT } from './sward';

// Exact shape.y values between rushes and the ledge mesh. The upper byte
// of shape.w is the amount of bloom or panicle development.
export const CROP = { rice: 3.5, terrace: 3.5625, rape: 3.625, sunflower: 3.6875, clover: 3.75, beans: 3.8125, garden: 3.875 } as const;
type Crop = (typeof CROP)[keyof typeof CROP];

function texel(grid: { x: number; y: number; n: number; width: number }, x: number, y: number): number {
  const i = Math.min(grid.n - 1, Math.floor(((x - grid.x) * grid.n) / grid.width));
  const j = Math.min(grid.n - 1, Math.floor(((y - grid.y) * grid.n) / grid.width));
  return j * grid.n + i;
}

const margin = (x: number, period: number) => Math.abs(x - period * Math.round(x / period));

export function ricePhase(rows: LandDetail, x: number, y: number): number {
  return rows.rgba[texel(rows, x, y) * 4] >> 5;
}

/** Match landClass.glsl marks and landDetail.ts crop stops. 0 = clear,
 * -1 = worked soil/stubble, TUFT.crop = the existing cereal stand. */
export function plantingAt(rows: LandDetail | undefined, garden: boolean, x: number, y: number): Crop | typeof TUFT.crop | 0 | -1 {
  if (!rows) return garden || Math.cos(y * 3.3069 * 4) < -0.15 ? 0 : TUFT.crop;
  if (!onGrid(rows, x, y)) return 0;
  const at = texel(rows, x, y) * 4;
  if (rows.rgba[at + 2] < 128) return 0;
  const classes = rows.classes;
  const byte = classes && onGrid(classes, x, y) ? classes.data[texel(classes, x, y)] : 0;
  const id = LAND_CLASSES[(byte & ((1 << ROW_LEVEL_SHIFT) - 1)) - 1];
  const [u, v] = rowAxisOfByte(rows.rgba[at + 1]);
  const across = y * u - x * v,
    along = x * u + y * v;
  if (id) {
    const level = byte >> ROW_LEVEL_SHIFT;
    const period = rowSpacingOfLevel(id, level);
    const edge = LAND_CLASS_LOOKS[id].ground.width * period * 0.5;
    if (id === 'paddy' && !garden) {
      // The parcel and every interior return share a single distance field.
      const cell = rows.width / rows.n;
      // Take the lower edge of the quantised bin. Byte 128 touches
      // the berm even when the map cell is tens of metres across.
      if (((rows.rgba[at + 3] - 128) * Math.max(6, 2.5 * cell)) / 127.5 < edge + 0.1) return 0;
      // Candidates are already jittered in both directions. A second gate
      // along the drill punched holes in the stand, especially at grazing angles.
      return margin(across, 0.52) < 0.15 ? CROP.rice : 0;
    }
    if (id === 'terrace' && !garden) {
      // Level 7 uses the real curved risers in the strip-distance field.
      if (level === 7) {
        const alpha = gridByte(rows, x, y, 3);
        const distance = (alpha - 0.5) * 2 * Math.max(6, (2.5 * rows.width) / rows.n);
        // On wide treads the distance saturates. Continue with the parcel
        // direction there rather than filling or clearing a whole plateau.
        return distance > 0.96 && margin(alpha >= 0.999 ? across : distance, 0.56) < 0.18 ? CROP.terrace : 0;
      }
      return margin(across, period) > edge + 0.1 && margin(across, 0.55) < 0.16 ? CROP.terrace : 0;
    }
    if ((id === 'market-garden' || id === 'huerta') && garden) {
      if (Math.min(margin(across, period), margin(along, 2 * period)) < edge + 0.1) return 0;
    } else if (id !== 'swidden' || garden) return 0; // Vines and orchard trees have their own placement.
  }
  if (garden) return margin(across, 0.57) < 0.15 ? CROP.garden : 0;
  const drill = id === 'swidden' ? across + 0.38 * Math.sin(along * 0.71) : across;
  if (Math.cos(drill * 3.3069 * 4) < -0.15) return 0;
  const tone = rows.rgba[at] / 255;
  if (tone < 0.27) return -1;
  if (tone > 0.46 && tone < 0.675) return tone < 0.57 ? CROP.rape : CROP.sunflower;
  if (tone > 0.82) return tone < 0.945 ? CROP.clover : CROP.beans;
  return TUFT.crop;
}

/** One calendar per block, shared by all candidates. Oilseed bloom follows
 * yellowCrop in landHolding.glsl, rapeseed preceding the sunflowers. */
export function cropCalendar(date: number) {
  const stage = (start: number, full: number, bloom: number, end: number, cut: number, height: number, density: number) => {
    const growth = smoothstep(start, full, date);
    const harvest = smoothstep(cut, cut + 0.07, date);
    const flowers = smoothstep(bloom - 0.07, bloom, date) * (1 - smoothstep(end, end + 0.06, date));
    return { growth, harvest, flowers, height, density: density * (0.13 + 0.87 * growth) * (1 - 0.68 * harvest) };
  };
  return {
    [CROP.rice]: stage(0.16, 0.45, 0.46, 0.72, 0.66, 0.96, 1),
    [CROP.terrace]: stage(0.14, 0.4, 0.49, 0.69, 0.63, 0.72, 0.88),
    [CROP.rape]: stage(0.09, 0.29, 0.31, 0.4, 0.58, 1.09, 0.87),
    [CROP.sunflower]: stage(0.25, 0.49, 0.5, 0.6, 0.76, 1.68, 0.56),
    [CROP.clover]: stage(0.1, 0.34, 0.43, 0.57, 0.69, 0.32, 1),
    [CROP.beans]: stage(0.17, 0.43, 0.44, 0.53, 0.67, 0.63, 0.93),
    [CROP.garden]: stage(0.12, 0.36, 0.52, 0.58, 0.73, 0.43, 1),
  };
}
