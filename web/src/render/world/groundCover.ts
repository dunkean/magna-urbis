/** Near-ground detail in 8 m patches. Stable world cells, independent of the camera,
 * the order patches arrive and the order in which the user visits them.
 * Uses the same 12-float instance layout as bankPlants, grasses before stones. */
import { forestHash } from '../../../../rust/bridge/terrainForest';
import { calendarSeason, seasonWeights } from '../../../../rust/bridge/terrainRenderV2Zones';
import type { TreeInputs } from '../terrain3dTrees';
import { occupationAt, wayRoomOf, onGrid } from '../vegetation/placement';
import { rowAxisOfByte } from '../orchardRows';
import { ROW_LEVEL_SHIFT } from '../style/landClasses';
import { smoothstep } from '../util';
import { BANK_STRIDE, type BankBlock } from './bankPlants';
import type { TreeBuildings } from './treesBuildings';
import { swardAt, TUFT } from './sward';

export const COVER_SIDE = 8;
/** Nearest fade end. A stable subset of each patch extends beyond this distance. */
export const COVER_RANGE = 24;
export const STONE_RANGE = 34;
export const COVER_MAX = 112;
export const COVER_BANDS = 64;
export const coverReach = (treeDistance: number, depth: number): number => Math.min(COVER_MAX, Math.max(40, 64 * Math.sqrt((treeDistance / 600) * depth)));

/** Match WORLD_BANK_VS. Permute the phase byte before ranking, so the surviving plants still
 * point in all directions. Each prefix is independent of the camera and of the other patches. */
export function coverOrder(block: CoverBlock): { data: Float32Array; ends: Uint16Array } {
  const data = new Float32Array(block.data.length),
    ends = new Uint16Array(2 * COVER_BANDS),
    bands = new Uint8Array(block.count);
  for (let i = 0; i < block.count; i++) {
    const phase = Math.round((block.data[i * BANK_STRIDE + 6] * 128) / Math.PI);
    const band = ((phase * 73 + 19) & (COVER_BANDS - 1)) + (i < block.grass ? 0 : COVER_BANDS);
    bands[i] = band;
    ends[band]++;
  }
  let first = 0;
  for (let i = 0; i < ends.length; i++) {
    const count = ends[i];
    ends[i] = first;
    first += count;
  }
  for (let i = 0; i < block.count; i++) {
    const offset = ends[bands[i]]++ * BANK_STRIDE;
    for (let j = 0; j < BANK_STRIDE; j++) data[offset + j] = block.data[i * BANK_STRIDE + j];
  }
  return { data, ends };
}

/** Last potentially visible instance at the nearest point of the block. The shader handles
 * the exact distance of every plant and both fades before the CPU retires a band. */
export function coverEnd(ends: Uint16Array, nearest: number, stone: boolean): number {
  const full = stone ? STONE_RANGE : COVER_RANGE;
  const last = nearest <= full ? COVER_BANDS - 1 : Math.floor(COVER_BANDS * (full / nearest) ** 2);
  return ends[(stone ? COVER_BANDS : 0) + last];
}
const GRID = 20;
const channel = (seed: number, bit: number) => ((seed >>> bit) & 255) / 256;
function texel(grid: { x: number; y: number; n: number; width: number }, x: number, y: number): number {
  const i = Math.min(grid.n - 1, Math.floor(((x - grid.x) * grid.n) / grid.width));
  const j = Math.min(grid.n - 1, Math.floor(((y - grid.y) * grid.n) / grid.width));
  return j * grid.n + i;
}
export interface CoverBlock extends BankBlock {
  grass: number;
}
export function* groundCoverSteps(inputs: TreeInputs, bx: number, by: number, buildings?: TreeBuildings): Generator<void, CoverBlock> {
  const { climate, field, occupation, seed } = inputs;
  const left = bx * COVER_SIDE,
    top = by * COVER_SIDE;
  const ways = occupation?.ways?.length ? wayRoomOf(occupation.ways) : undefined;
  const year = calendarSeason(inputs.climateZone ?? 'temperate', inputs.calendar);
  const weights = seasonWeights(inputs.season);
  const tint = [0, 1, 2].map(c => weights.reduce((sum, w, k) => sum + w * year.herb[k][c], 0));
  const rain = smoothstep(120, 950, climate.precipitation);
  const heather = smoothstep(480, 930, climate.precipitation);
  const summer = 0.5 - 0.5 * Math.cos(inputs.season * 2 * Math.PI);
  const quarter = (((inputs.season % 1) + 1) % 1) * 4;
  // Follow landHolding.glsl's ripe window, advanced by winter rain and
  // delayed by a cold spring. The cut progresses across the stand.
  const date = quarter / 4 - 0.062 * year.rain - 0.036 * smoothstep(2, 12, year.cool);
  const growth = smoothstep(0.13, 0.42, date);
  const heading = smoothstep(0.34, 0.45, date);
  const gold = smoothstep(0.42, 0.5, date);
  const harvest = smoothstep(0.62, 0.68, date);
  const snow = Math.max(0, 1 - Math.min(quarter, 4 - quarter)) * (1 - smoothstep(1, 10, climate.temperature));
  const grass: number[] = [],
    stones: number[] = [];
  const phase = channel(seed, 8) * 6.28;
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const col = bx * GRID + i,
        row = by * GRID + j;
      const h = forestHash(col, row, 722, seed),
        k = forestHash(col, row, 723, seed);
      const dx = ((i + 0.05 + 0.9 * channel(h, 0)) * COVER_SIDE) / GRID,
        dy = ((j + 0.05 + 0.9 * channel(h, 8)) * COVER_SIDE) / GRID;
      const x = left + dx,
        y = top + dy;
      if (x >= field.width || y >= field.width) continue;
      const { cls, room } = occupationAt(occupation, x, y);
      const fieldCrop = cls === 1;
      if ((!fieldCrop && cls !== 0 && cls !== 2 && cls !== 3 && cls !== 6 && cls !== 10) || room <= 0) continue;
      const r = channel(h, 16);
      const sw = cls === 0 || fieldCrop ? undefined : swardAt(x, y, seed, cls === 10);
      if (sw && sw.pool > 0.34) continue;
      const patch = sw ? 1 - sw.grass : 0.5 + 0.24 * Math.sin(x * 0.71 + y * 0.29 + phase) + 0.17 * Math.sin(y * 1.65 - x * 0.54) + 0.09 * Math.sin(x * 3.1 + y * 2.7);
      const cover = (0.18 + 1.15 * (1 - patch)) * (1 - snow * 0.9);
      const scatter = 0.12 + 1.9 * patch;
      const damp = cls === 10 ? 1 : rain;
      const verge = cls === 3 ? 1 - smoothstep(0.35, 3.2, room) : 0;
      let grassChance = (0.14 + 0.84 * damp) * cover;
      if (sw) {
        if (cls === 3) grassChance *= (1 - 0.88 * verge) * (0.48 + 0.52 * sw.grass);
        if (cls === 6) grassChance *= 0.31 + 0.48 * sw.tuft;
        if (cls === 10) grassChance *= 0.36 + 0.38 * sw.grass + 0.23 * sw.bank;
      }
      let standing = false;
      if (fieldCrop) {
        const rows = occupation?.detail;
        let across = y; // Fallback for older fields without a holdings raster.
        if (rows) {
          if (!onGrid(rows, x, y)) continue;
          // A paddy, terrace or other refined use has its own ground material.
          const classes = rows.classes;
          if (classes && onGrid(classes, x, y) && classes.data[texel(classes, x, y)] & ((1 << ROW_LEVEL_SHIFT) - 1)) continue;
          const at = 4 * texel(rows, x, y);
          if (rows.rgba[at + 2] < 128) continue;
          // ui/landDetail.ts CROP_TONES and strip spreads. Keep short
          // remnants on worked soil, leave oilseeds and legumes clear.
          const tone = rows.rgba[at] / 255;
          if ((tone > 0.46 && tone < 0.675) || tone > 0.82) continue;
          standing = tone >= 0.27;
          const [u, v] = rowAxisOfByte(rows.rgba[at + 1]);
          across = y * u - x * v;
        } else standing = true;
        // Four drill lines per ground ridge (landHolding.glsl). Sample
        // angles nearest and keep positions in world space across blocks.
        if (Math.cos(across * 3.3069 * 4) < -0.15) continue;
        const cut = standing && channel(k, 24) < harvest;
        const density = standing ? (0.12 + 0.88 * growth) * (1 - 0.55 * harvest) : 0.3;
        standing = standing && !cut;
        grassChance = density * (0.85 + 0.15 * rain) * (1 - snow);
      }
      if (r >= grassChance && (cls !== 0 || r > 0.217 * scatter)) continue;
      if (inputs.water(x, y) > 0.08) continue;
      // Thin on scree and above the grass line. Small outcrops and swathes of grass share a patch boundary.
      const slope = inputs.slope?.(x, y) ?? 0;
      // Loose stones collect at the foot of a cliff, not on its recessed wall.
      if (slope >= 1) continue;
      const rock = smoothstep(0.22, 0.85, slope);
      const size = channel(k, 0),
        angle = channel(k, 8) * Math.PI * 2;
      const stone = cls === 0 && r < (0.009 + 0.18 * rock + 0.028 * (1 - damp)) * scatter;
      if (!stone && r >= grassChance * (1 - rock)) continue;
      const shrub = cls === 6 && !!sw && sw.tuft > 0.36 && channel(k, 24) < 0.66 * sw.tuft;
      const radius = stone ? 0.065 + size ** 3 * (0.29 + 0.62 * rock) : shrub ? 0.21 + 0.14 * size : 0.11 + 0.105 * size;
      if (room < radius || (ways && !ways.keeps(x, y, radius + 0.16)) || (buildings && !buildings.keeps(x, y, radius + 0.18))) continue;
      const z = inputs.height(x, y);
      if (z === undefined || !Number.isFinite(z) || z < 0.8 || (!stone && climate.temperature - z * 0.0065 < -6)) continue;
      // One exact 24-bit integer fits in the existing shape.w float. Two
      // signed gradients seat the contact ellipse on the local tangent.
      const gradient = (h: number | undefined) => Math.max(0, Math.min(255, Math.round(128 + ((h ?? z) - z) * 256)));
      const slopeCode = gradient(inputs.height(x + 0.25, y)) + 256 * gradient(inputs.height(x, y + 0.25));
      const variation = channel(k, 16);
      if (stone) {
        const shade = 0.32 + 0.27 * variation,
          warmth = channel(h, 24) - 0.5;
        stones.push(dx, dy, z, radius * (0.58 + channel(k, 24) * 1.13), radius, 2, angle, slopeCode + size * 16777216, shade + 0.055 * warmth, shade * 0.963, shade * 0.89 - 0.1 * warmth, snow);
      } else {
        let straw = (1 - damp) * 0.7 + patch * 0.27 + 0.17 * variation;
        let height = (0.12 + 0.36 * size) * (0.62 + 0.52 * damp);
        let kind: number = TUFT.plain,
          form = variation;
        if (fieldCrop) {
          kind = TUFT.crop;
          height = standing ? 0.105 + growth * (0.84 + 0.29 * size) : 0.13 + 0.09 * size;
          straw = (standing ? gold : 1) * (0.96 + 0.21 * variation);
          form = standing ? heading * (0.89 + 0.1 * variation) : 0;
        } else if (sw) {
          if (cls === 2) {
            kind = TUFT.meadow;
            height *= 0.63 + 0.71 * sw.grass;
            // Reserve the bottom of the variant byte for flowering patches.
            const flower = sw.bloom * sw.grass * summer * damp;
            form = variation < 0.29 * flower ? variation * 0.125 : 0.04 + 0.95 * variation;
          } else if (cls === 3) {
            kind = TUFT.grazed;
            const tall = sw.tuft * (1 - verge);
            height = 0.095 + 0.085 * size + 0.235 * tall;
            straw += 0.19 * (1 - tall);
          } else if (shrub) {
            kind = TUFT.shrub;
            height = (0.32 + 0.43 * size) * (0.71 + 0.29 * rain);
            // Encode climate and bloom in the variant byte. Keep all lower
            // bits of shape.w available for the two contact gradients.
            form = (variation < sw.bloom * summer * 0.81 ? 0.5 : 0) + (channel(h, 24) < heather ? 0.25 : 0) + 0.24 * variation;
            straw *= 0.57;
          } else if (cls === 10) {
            const rush = channel(k, 24) < 0.86 * sw.bank;
            kind = rush ? TUFT.rush : TUFT.sedge;
            height = rush ? 0.63 + 0.59 * size : (0.22 + 0.46 * size) * (0.6 + 0.51 * sw.tuft);
            straw = 0.13 + 0.36 * variation;
          }
        }
        const tone = 0.79 + 0.35 * channel(h, 24);
        const code = slopeCode + Math.floor(form * 256) * 65536;
        // Damp greens are cooler than dry hay. Keep the ripe straw in its own palette.
        const leaf = fieldCrop ? 0 : (1 - straw) * damp;
        grass.push(dx, dy, z, height, radius, kind, angle, code, (0.27 + 0.38 * straw - 0.024 * leaf) * tone * tint[0], (0.405 + 0.13 * straw - 0.034 * leaf) * tone * tint[1], (0.155 + 0.125 * straw + 0.051 * leaf) * tone * tint[2], snow);
      }
    }
    if (j % 2 === 1) yield;
  }
  return { data: Float32Array.from(grass.concat(stones)), grass: grass.length / BANK_STRIDE, count: (grass.length + stones.length) / BANK_STRIDE };
}

/** Three uneven polygon rings and a crown. Ring vertices are perturbed per stone in the shader. */
export function screeMesh() {
  const vertices: number[] = [],
    indices: number[] = [];
  const sides = 7;
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < sides; i++) {
      const a = (2 * Math.PI * i) / sides + 0.13 * j;
      vertices.push(Math.cos(a), Math.sin(a), [-0.65, 0.32, 0.82][j], [0.88, 1, 0.69][j]);
      const v = j * sides + i,
        w = j * sides + ((i + 1) % sides);
      if (j < 2) indices.push(v, w, v + sides, w, w + sides, v + sides);
      else indices.push(v, w, 3 * sides);
    }
  vertices.push(0.18, -0.09, 1, 0.5);
  return { vertices, indices };
}
