/** Near-ground detail in 8 m patches. Stable world cells, independent of the camera,
 * the order patches arrive and the order in which the user visits them.
 * Uses the same 12-float instance layout as bankPlants, grasses before stones. */
import { forestHash } from '../../../../rust/bridge/terrainForest';
import { calendarSeason, seasonWeights } from '../../../../rust/bridge/terrainRenderV2Zones';
import type { TreeInputs } from '../terrain3dTrees';
import { forestBeachAt, occupationAt, wayRoomOf } from '../vegetation/placement';
import { CROP, cropCalendar, plantingAt, ricePhase } from './cropPlants';
import { RICE_OFFSETS } from '../riceCalendar';
import { smoothstep } from '../util';
import { BANK_STRIDE, type BankBlock } from './bankPlants';
import type { TreeBuildings } from './treesBuildings';
import { SITE, type TownGrass } from './townGrass';
import { gravelAt, mineralPatch, rockPatternAt, SURFACE, swardAt, TUFT } from './sward';
import { riverEdgeOf, SUBMERGED_STONE } from './riverGravel';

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
const ROCK_TAN = 0.83909965; // land.glsl, tan(40°)
const channel = (seed: number, bit: number) => ((seed >>> bit) & 255) / 256;
export interface CoverBlock extends BankBlock {
  grass: number;
}
// High only streams cultivated ground. Test the same nearest class texels
// as occupationAt before paying for the 400 candidates of an 8 m patch.
function hasCrop(o: TreeInputs['occupation'], x: number, y: number): boolean {
  if (!o) return false;
  const scale = o.n / o.width;
  const first = Math.max(0, Math.floor((x - o.x) * scale)),
    last = Math.min(o.n, Math.ceil((x + COVER_SIDE - o.x) * scale));
  const top = Math.max(0, Math.floor((y - o.y) * scale)),
    bottom = Math.min(o.n, Math.ceil((y + COVER_SIDE - o.y) * scale));
  for (let j = top; j < bottom; j++)
    for (let i = first; i < last; i++) {
      const cls = o.rgba[(j * o.n + i) * 4 + 2];
      if (cls === 1 || cls === 5) return true;
    }
  return false;
}

export function* groundCoverSteps(inputs: TreeInputs, bx: number, by: number, buildings?: TreeBuildings, towns?: TownGrass, cropsOnly = false): Generator<void, CoverBlock> {
  const { climate, field, occupation, seed } = inputs;
  const left = bx * COVER_SIDE,
    top = by * COVER_SIDE;
  if (cropsOnly && !hasCrop(occupation, left, top)) return { grass: 0, count: 0, data: new Float32Array(0) };
  const ways = occupation?.ways?.length ? wayRoomOf(occupation.ways) : undefined;
  const riverEdge = cropsOnly ? undefined : riverEdgeOf(inputs.water, left, top, COVER_SIDE);
  const mineral = cropsOnly ? undefined : mineralPatch(inputs, left, top, COVER_SIDE);
  const desert = inputs.climateZone === 'desert',
    tundra = inputs.climateZone === 'arctic';
  const townAt = towns?.patch(left, top, COVER_SIDE);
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
  let calendar: ReturnType<typeof cropCalendar> | undefined;
  let rice: ReturnType<typeof cropCalendar>[typeof CROP.rice][] | undefined;
  const snow = Math.max(0, 1 - Math.min(quarter, 4 - quarter)) * (1 - smoothstep(1, 10, climate.temperature));
  const grass: number[] = [],
    stones: number[] = [];
  const phase = channel(seed, 8) * 6.28;
  let nw: number | undefined,
    ne = 0,
    swRock = 0,
    se = 0;
  function rockPattern(dx: number, dy: number): number {
    if (nw === undefined) {
      nw = rockPatternAt(left, top, seed);
      ne = rockPatternAt(left + COVER_SIDE, top, seed);
      swRock = rockPatternAt(left, top + COVER_SIDE, seed);
      se = rockPatternAt(left + COVER_SIDE, top + COVER_SIDE, seed);
    }
    const u = dx / COVER_SIDE,
      v = dy / COVER_SIDE;
    return (nw + (ne - nw) * u) * (1 - v) + (swRock + (se - swRock) * u) * v;
  }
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
      const fieldCrop = cls === 1 || cls === 5;
      if (cropsOnly && !fieldCrop) continue;
      const site = townAt?.(x, y) ?? SITE.outside;
      if (site === SITE.hard) continue;
      // Class 8 covers every texel touched by a building. Only resolve
      // its unbuilt corners with both precise geometry indexes present.
      const precise = !!buildings && !!towns?.buildings;
      const urban = site > SITE.outside && (cls === 0 || cls === 7 || (cls === 8 && precise));
      // The tree exclusion raster can swallow an entire small garden.
      // Only a surveyed soft plot with exact foundations, access and street
      // checks below can override it. Never relax a rural clearance.
      const preciseLawn = urban && precise;
      if (room <= 0 && !preciseLawn) continue;
      if (!urban && !fieldCrop && cls !== 0 && cls !== 2 && cls !== 3 && cls !== 6 && cls !== 10) continue;
      const r = channel(h, 16);
      const sw = (cls === 0 && !urban) || fieldCrop ? undefined : swardAt(x, y, seed, cls === 10);
      if (sw && sw.pool > 0.34) continue;
      const patch = sw ? 1 - sw.grass : 0.5 + 0.24 * Math.sin(x * 0.71 + y * 0.29 + phase) + 0.17 * Math.sin(y * 1.65 - x * 0.54) + 0.09 * Math.sin(x * 3.1 + y * 2.7);
      // The short turf between tall tufts survives even in the thinner
      // parts of a meadow. Retain the gaps in heaths, marshes and pastures.
      const cover = (cls === 0 || cls === 2 ? 0.47 + 0.6 * (1 - patch) : 0.18 + 1.15 * (1 - patch)) * (1 - snow * 0.9);
      const damp = cls === 10 ? 1 : rain;
      const verge = cls === 3 ? 1 - smoothstep(0.35, 3.2, room) : 0;
      let grassChance = (0.14 + 0.84 * damp) * cover;
      if (sw) {
        if (urban) grassChance *= site === SITE.yard ? 0.48 + 0.26 * sw.tuft : site === SITE.garden ? 1.05 : 0.93;
        if (cls === 3) grassChance *= (1 - 0.88 * verge) * (0.48 + 0.52 * sw.grass);
        // A low grassy floor also fills the intervals between islands of heather.
        if (cls === 6) grassChance = Math.max(grassChance * (0.31 + 0.48 * sw.tuft), 0.33 * damp * (1 - snow));
        if (cls === 10) grassChance *= 0.47 + 0.34 * sw.grass + 0.42 * sw.bank;
      }
      let standing = false;
      let crop: ReturnType<typeof plantingAt> = 0;
      let stage: ReturnType<typeof cropCalendar>[typeof CROP.rice] | undefined;
      if (fieldCrop) {
        crop = plantingAt(occupation?.detail, cls === 5, x, y);
        if (!crop) continue;
        if (crop === CROP.rice && occupation?.detail) {
          rice ??= RICE_OFFSETS.map(delay => cropCalendar(date + delay)[CROP.rice]);
          stage = rice[ricePhase(occupation.detail, x, y)];
        } else if (crop !== TUFT.crop && crop !== -1) stage = (calendar ??= cropCalendar(date))[crop];
        standing = crop !== -1 && channel(k, 24) >= (stage?.harvest ?? harvest);
        const density = stage?.density ?? (crop === -1 ? 0.3 : (0.12 + 0.88 * growth) * (1 - 0.55 * harvest));
        grassChance = density * (0.85 + 0.15 * rain) * (1 - snow);
      }
      // On dry ground reject candidates outside a deposit before the
      // water and spline lookups. Keep this bound above all stone chances.
      const natural = cls === 0 && !urban;
      // Desert plants follow actual banks (bankPlants), never a blanket
      // of dry grass across the interfluves. Keep irrigated crops and yards.
      if (natural && desert) grassChance = 0;
      const grassy = !urban && (cls === 2 || cls === 3 || cls === 6);
      let gravel = (natural || grassy) && r < 0.8 ? gravelAt(x, y, seed, riverEdge ? 'bank' : natural ? 'scree' : 'rare') : 0;
      if (r >= grassChance && r >= 0.8 * gravel) continue;
      const wet = inputs.water(x, y) > 0.08;
      if (wet && (!riverEdge || r >= 0.8 * gravel)) continue;
      const slope = inputs.slope?.(x, y) ?? 0;
      // Loose stones collect at the foot of a cliff, not on its recessed wall.
      if (slope >= 1) continue;
      const z = inputs.height(x, y);
      // A cultivated delta can sit only centimetres above sea level.
      // The water mask above still excludes rivers, lakes and the sea.
      if (z === undefined || !Number.isFinite(z) || z <= 0) continue;
      const lowShore = crop !== CROP.rice && z < 0.8;
      if (lowShore && !riverEdge) continue;
      const mean = climate.temperature - z * 0.0065;
      // Grazing and common land are also untended in landUse.glsl.
      const surface = (natural || grassy || cls === 10) && mineral ? mineral(dx, dy, z, slope) : SURFACE.soil;
      if (!wet && surface === SURFACE.sandOrSalt) continue;
      let stone = false,
        rock = 0,
        beach = 0,
        river = false,
        stray = false;
      if (natural) {
        // Approximate landSite.glsl's substrate from the natural gradient
        // and local climate. Only confidently exposed rock sheds gravel.
        if (slope > 0.32) {
          const humid = climate.precipitation / Math.max(20 * mean + 280, 120);
          const threshold = ROCK_TAN * (0.55 + 0.45 * smoothstep(0.3, 1.3, humid));
          const alpine = 1 - smoothstep(2, 9, mean + 6);
          const c = Math.min(1, smoothstep(0.5, 1.3, slope / threshold) + 0.45 * alpine * smoothstep(0.15, 0.7, slope / threshold));
          if (c > 0.5) rock = smoothstep(0.62, 0.84, c + c * (1 - c) * rockPattern(dx, dy));
        }
      }
      if ((natural || grassy) && z < 12 && field.beach) beach = forestBeachAt(field.beach, x, y) * (1 - smoothstep(4, 12, z));
      if (natural || (grassy && gravel > 0)) {
        if (r < 0.8 * gravel) {
          river = !!riverEdge && slope < 0.8 && riverEdge(x, y, wet);
          if (river) {
            // Gravel bars are more common along sloping reaches. Keep
            // small groups where flat streams enter the lowlands too.
            stone = r < gravel * (0.67 + 0.13 * smoothstep(0.01, 0.14, slope));
          } else if (!wet && natural) {
            if (riverEdge) gravel = gravelAt(x, y, seed);
            const shingle = smoothstep(0.25, 0.8, beach) * Math.max(1 - smoothstep(4, 14, mean + 6), smoothstep(0.04, 0.22, slope));
            let chance = Math.max(0.64 * rock, 0.45 * shingle);
            // Sparse pockets on the open plain, denser on gravel. Retain
            // the usual scree and shoreline rules outside these two zones.
            if ((desert || tundra) && slope < 0.28 && beach < 0.05 && chance === 0) {
              const deposit = surface === SURFACE.stone ? 0.13 : 0.052;
              stray = r < deposit * gravel;
            }
            // Look for a nearby rock face only for potential loose stones.
            // A uniform grassy incline never qualifies as a talus by itself.
            if (slope > 0.2 && chance < 0.36 && r < 0.36 * gravel && inputs.slope) {
              const wall = Math.max(inputs.slope(x - 7, y), inputs.slope(x + 7, y), inputs.slope(x, y - 7), inputs.slope(x, y + 7));
              chance = Math.max(chance, 0.36 * smoothstep(0.8, 1.1, wall) * smoothstep(0.2, 0.45, slope));
            }
            stone = r < chance * gravel;
            stray ||= !stone && chance === 0 && beach < 0.05 && r < 0.56 * gravelAt(x, y, seed, 'rare');
            stone ||= stray;
          } else if (!wet && beach < 0.05) {
            // Meadows, pastures and commons have the same scattered
            // pockets as flat wilderness, never the dense scree mask.
            stray = r < 0.56 * (riverEdge ? gravelAt(x, y, seed, 'rare') : gravel);
            stone = stray;
          }
        }
      }
      if (lowShore && !(river && stone)) continue;
      if (!stone && (surface !== SURFACE.soil || beach > 0.5 || rock > 0.5)) continue;
      if (!stone && (wet || mean < -6 || r >= grassChance * (1 - beach) * (1 - rock) * (1 - smoothstep(0.72, 0.94, slope)))) continue;
      const size = channel(k, 0),
        angle = channel(k, 8) * Math.PI * 2;
      const shrub = cls === 6 && !!sw && sw.tuft > 0.36 && channel(k, 24) < 0.66 * sw.tuft;
      const radius = stray
        ? 0.048 + 0.041 * size
        : river && stone
          ? 0.09 + 0.18 * size ** 2
          : stone
            ? 0.052 + size ** 2 * (0.115 + 0.15 * rock)
            : crop === CROP.rice
              ? 0.135 + 0.115 * size
              : urban
                ? 0.12 + 0.075 * size
                : shrub
                  ? 0.21 + 0.14 * size
                  : cls === 0 || cls === 2 || cls === 6
                    ? 0.16 + 0.11 * size
                    : 0.11 + 0.105 * size;
      if ((!preciseLawn && room < radius) || (ways && !ways.keepsCrown(x, y, radius + (river ? 0.55 : 0.16), 0)) || (buildings && !buildings.keeps(x, y, radius + 0.18))) continue;
      // One exact 24-bit integer fits in the existing shape.w float. Two
      // signed gradients seat the contact ellipse on the local tangent.
      const gradient = (h: number | undefined) => Math.max(0, Math.min(255, Math.round(128 + ((h ?? z) - z) * 256)));
      const slopeCode = gradient(inputs.height(x + 0.25, y)) + 256 * gradient(inputs.height(x, y + 0.25));
      const variation = channel(k, 16);
      if (stone) {
        const shade = (0.32 + 0.27 * variation) * (wet ? 0.72 : river ? 0.89 : 1),
          warmth = channel(h, 24) - 0.5;
        stones.push(dx, dy, z, radius * (0.51 + channel(k, 24) * 0.58), radius, wet ? SUBMERGED_STONE : 2, angle, slopeCode + size * 16777216, shade + 0.055 * warmth, shade * 0.963, shade * 0.89 - 0.1 * warmth, wet ? 0 : snow);
      } else {
        let straw = (1 - damp) * 0.7 + patch * 0.27 + 0.17 * variation;
        let height = (0.12 + 0.36 * size) * (0.62 + 0.52 * damp);
        if (natural && tundra) height *= 0.52;
        let kind: number = TUFT.plain,
          form = variation;
        if (urban && sw) {
          const park = site === SITE.common;
          kind = park ? TUFT.meadow : TUFT.grazed;
          height = (site === SITE.yard ? 0.08 : 0.1) + (park ? 0.21 : site === SITE.garden ? 0.13 : 0.08) * size * (0.65 + 0.35 * sw.tuft);
          if (site === SITE.yard) straw += 0.12;
        } else if (stage) {
          kind = crop;
          height = standing ? 0.11 + stage.height * stage.growth * (0.85 + 0.29 * size) : 0.11 + 0.07 * size;
          const grain = crop === CROP.rice || crop === CROP.terrace;
          const age = crop === CROP.rice && occupation?.detail ? date + RICE_OFFSETS[ricePhase(occupation.detail, x, y)] : date;
          straw = standing ? (grain ? 0.62 * smoothstep(0.49, 0.64, age) : 0.055) + 0.12 * variation : 0.94;
          if (crop === CROP.rice && standing) height *= 0.91 + 0.18 * patch;
          form = standing ? stage.flowers * (0.78 + 0.21 * variation) : 0;
        } else if (fieldCrop) {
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
          } else if (cls === 6) {
            height *= 0.52 + 0.46 * sw.grass;
          } else if (cls === 10) {
            const rush = channel(k, 24) < 0.86 * sw.bank;
            kind = rush ? TUFT.rush : TUFT.sedge;
            height = rush ? 0.63 + 0.59 * size : (0.22 + 0.46 * size) * (0.6 + 0.51 * sw.tuft);
            straw = 0.08 + 0.32 * variation;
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
