/**
 * River capsules for the GPU water and land modules. Today each Rust tile receives the capsules near it (materialRivers.ts) and bins
 * them per 8 pixels (water/river.rs RiverTile). The GPU packs every world capsule once per world revision instead:
 * - uRiverCapsules (RGBA32F): 3 texels per capsule holding the 12 floats of the GPU instance record, 512 capsules per row.
 * - uRiverIndex (R32UI, 2048 words per row): per footprint level k (reference footprint 0.5 m * 2^k) a header [table base, cells per
 *   side, cell size as f32 bits], then a CSR cell table (n * n + 1 offsets) into one candidate list of capsule indices.
 * A cell lists every capsule whose box, padded as RiverTile pads it at the level's reference footprint, reaches the cell; a pixel
 * uses the first level whose reference footprint is at least its own, so it sees every capsule Rust's bins would give it.
 * Each level merges nearly collinear runs of one channel from the source records within a quarter of its reference footprint (at most half a pixel), which keeps
 * dense networks under the fixed loop bound at map scale. A cell that would still exceed it keeps its nearest capsules (counted in stats).
 */
import { riverInstances, RIVER_INSTANCE_FLOATS } from '../../../ui/terrain/riverProfiles';
import type { GroundBakeContext, GroundModule, GroundTextureData } from '../module';
import channelGlsl from './waterRiverChannel.glsl?raw';
import mouthGlsl from './waterRiverMouth.glsl?raw';
import glsl from './waterRivers.glsl?raw';

/** Must equal RIVER_CANDIDATES in waterRivers.glsl (a test checks it). */
export const RIVER_CANDIDATES = 128;
export const RIVER_FP0 = 0.5;
const SEGMENT_FLOATS = 9;
const CAPSULES_PER_ROW = 512;
const INDEX_ROW = 2048;
const MAX_INDEX_ROWS = 8192;
// Smallest cell edge in metres, and the most cells per side, so the index stays a few MB on large maps.
const MIN_CELL = 64;
const MAX_CELLS = 512;
// Merge runs at most this many records long, so the merge stays linear in practice.
const MAX_RUN = 256;

export interface RiverPackInput {
  x: number;
  y: number;
  width: number;
  rivers?: Float32Array;
  estuaries?: Float32Array;
  regime: boolean;
  visible: boolean;
  /** RiverWidth cartographic / thinned: channels draw at least 3.2 px wide (RiverWidth::radius), so the index pads that width. */
  screenWidth?: boolean;
  /** WaterLook::Cave: every channel capsule runs full (river.rs RiverTile::try_new). */
  cave?: boolean;
}

export interface RiverPackStats {
  levels: number;
  capsules: number;
  maxCandidates: number;
  truncatedCells: number;
  /** Truncated cells per level. */
  truncatedByLevel: number[];
}

export interface RiverPack {
  origin: readonly [number, number];
  levels: number;
  /** [first, end) capsule of each level's set (levels may share one). */
  levelCapsules: readonly (readonly [number, number])[];
  capsules: Float32Array;
  capsuleRows: number;
  index: Uint32Array;
  indexRows: number;
  stats: RiverPackStats;
}

const bankReach = (fp: number) => Math.min(6 * fp, Math.max(1.5 * fp, 7));

/** The world records the Rust kernel receives (MaterialRivers constructor), minus those Capsule::new rejects. */
export function riverRecords({ x, y, rivers, estuaries, regime, cave }: RiverPackInput): Float32Array {
  const segments = new Float32Array((rivers?.length ?? 0) + (estuaries?.length ?? 0));
  if (rivers) segments.set(rivers);
  // Old hydrology supplies literal RGB. Its retained widths describe an open reach.
  if (!regime) for (let at = 0; at < (rivers?.length ?? 0); at += SEGMENT_FLOATS) segments.set([1, 1, 0], at + 6);
  if (estuaries) segments.set(estuaries, rivers?.length ?? 0);
  const records = riverInstances(segments, true);
  const kept: number[] = [];
  for (let at = 0; at < records.length; at += RIVER_INSTANCE_FLOATS) {
    const record = records.subarray(at, at + RIVER_INSTANCE_FLOATS);
    if (!record.every(Number.isFinite) || Math.max(record[4], record[5]) <= 0) continue;
    // Capsule kinds by marker: < -1.5 inlet, < 0 plume, else channel.
    if (cave && record[8] >= 0) record[6] = 1;
    record[0] += x;
    record[1] += y;
    record[2] += x;
    record[3] += y;
    kept.push(at);
  }
  const out = new Float32Array(kept.length * RIVER_INSTANCE_FLOATS);
  kept.forEach((at, i) => out.set(records.subarray(at, at + RIVER_INSTANCE_FLOATS), i * RIVER_INSTANCE_FLOATS));
  return out;
}

const F = RIVER_INSTANCE_FLOATS;

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax,
    dy = by - ay;
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / Math.max(dx * dx + dy * dy, 1e-12)));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

/** Greedy merge of chained channel records (end == next start, same running / open / marker) whose vertices and widths stay within tolerance. */
export function simplifyRecords(records: Float32Array, tolerance: number, maxLength: number): Float32Array {
  const count = records.length / F;
  const out: number[] = [];
  const at = (i: number, k: number) => records[i * F + k];
  const chained = (i: number, j: number) => at(i, 2) === at(j, 0) && at(i, 3) === at(j, 1) && at(i, 6) === at(j, 6) && at(i, 7) === at(j, 7) && at(i, 8) === at(j, 8);
  const fits = (i: number, last: number): boolean => {
    const ax = at(i, 0),
      ay = at(i, 1),
      bx = at(last, 2),
      by = at(last, 3);
    if (Math.hypot(bx - ax, by - ay) > maxLength) return false;
    let total = 0;
    for (let q = i; q <= last; q++) total += Math.hypot(at(q, 2) - at(q, 0), at(q, 3) - at(q, 1));
    let along = 0;
    for (let q = i; q < last; q++) {
      along += Math.hypot(at(q, 2) - at(q, 0), at(q, 3) - at(q, 1));
      if (segmentDistance(at(q, 2), at(q, 3), ax, ay, bx, by) > tolerance) return false;
      const width = at(i, 4) + (at(last, 5) - at(i, 4)) * (along / Math.max(total, 1e-9));
      if (Math.abs(width - at(q, 5)) > 2 * tolerance || Math.abs(width - at(q + 1, 4)) > 2 * tolerance) return false;
    }
    return true;
  };
  for (let i = 0; i < count;) {
    let last = i;
    if (at(i, 8) >= 0) while (last + 1 < count && last + 1 - i < MAX_RUN && chained(last, last + 1) && fits(i, last + 1)) last++;
    const merged = Array.from(records.subarray(i * F, i * F + F));
    if (last > i) {
      merged[2] = at(last, 2);
      merged[3] = at(last, 3);
      merged[5] = at(last, 5);
      merged[10] = at(last, 10);
    }
    out.push(...merged);
    i = last + 1;
  }
  return new Float32Array(out);
}

/** RiverTile::try_new padding at footprint fp: the reach of every query of a capsule. */
function padding(record: Float32Array, at: number, fp: number, screenWidth: boolean): number {
  const radius = 0.5 * Math.max(record[at + 4], record[at + 5], 0);
  const marker = record[at + 8];
  if (marker < -1.5) return radius + fp;
  if (marker < 0) return Math.SQRT2 * (radius + fp);
  // Screen-width channels pad their display radius, at most 0.5 * 3.2 pixels (RiverWidth::radius), as RiverTile does.
  if (screenWidth) return Math.max(radius, 1.6 * fp) + bankReach(fp) * 1.25 + fp;
  // Coverage bias adds at most 0.37 fp to the wet radius, inside the bank reach.
  return radius + bankReach(fp) * 1.25 + fp;
}

export function packRivers(input: RiverPackInput): RiverPack {
  const records = input.visible ? riverRecords(input) : new Float32Array();
  const origin = [input.x, input.y] as const;
  const empty: RiverPack = { origin, levels: 0, levelCapsules: [], capsules: new Float32Array(4), capsuleRows: 1, index: new Uint32Array(1), indexRows: 1, stats: { levels: 0, capsules: 0, maxCandidates: 0, truncatedCells: 0, truncatedByLevel: [] } };
  if (!records.length) return empty;

  // Levels up to a footprint showing the whole map in 64 pixels.
  const levelCount = Math.max(1, Math.ceil(Math.log2(Math.max(input.width / 64, RIVER_FP0) / RIVER_FP0)) + 1);
  const sets: Float32Array[] = [];
  const bases: number[] = [];
  let capsuleCount = 0;
  for (let k = 0; k < levelCount; k++) {
    const fpRef = RIVER_FP0 * 2 ** k;
    const simplified = simplifyRecords(records, 0.25 * fpRef, Math.max(MIN_CELL, 8 * fpRef, input.width / MAX_CELLS));
    // A level reuses the previous (more exact) set unless merging saves a quarter of it: the texture holds at most 4x the source capsules.
    const previous = sets[k - 1];
    if (previous && simplified.length > 0.75 * previous.length) {
      sets.push(previous);
      bases.push(bases[k - 1]);
    } else {
      sets.push(simplified);
      bases.push(capsuleCount);
      capsuleCount += simplified.length / F;
    }
  }

  const capsuleRows = Math.ceil(capsuleCount / CAPSULES_PER_ROW);
  const capsules = new Float32Array(capsuleRows * CAPSULES_PER_ROW * F);
  sets.forEach((set, k) => capsules.set(set, bases[k] * F));
  const levelCapsules = sets.map((set, k) => [bases[k], bases[k] + set.length / F] as const);
  // An eight-texel bucket can discard water hundreds of metres from its centre. Use the finest grid that fits the index texture.
  for (const bucketTexels of [1, 2, 4, 8]) {
    const packed = indexRiverLevels(input, sets, bases, capsuleCount, bucketTexels);
    if (packed) return { origin, levels: levelCount, levelCapsules, capsules, capsuleRows, ...packed };
  }
  throw new Error(`River index exceeds ${MAX_INDEX_ROWS} rows of ${INDEX_ROW} words`);
}

function indexRiverLevels(input: RiverPackInput, sets: readonly Float32Array[], bases: readonly number[], capsuleCount: number, bucketTexels: number): Pick<RiverPack, 'index' | 'indexRows' | 'stats'> | undefined {
  const origin = [input.x, input.y],
    levelCount = sets.length;
  const cells = sets.map((_, k) => {
    const cell = Math.max(MIN_CELL, bucketTexels * RIVER_FP0 * 2 ** k, input.width / MAX_CELLS);
    return { cell, n: Math.max(1, Math.ceil(input.width / cell)) };
  });
  const words: number[] = [];
  const tables: number[][] = [];
  const lists: number[] = [];
  let maxCandidates = 0;
  let truncatedCells = 0;
  const truncatedByLevel: number[] = [];
  const headerWords = 3 * levelCount;
  let tableWords = 0;
  for (const { n } of cells) tableWords += n * n + 1;
  const listStart = headerWords + tableWords;
  const bits = new DataView(new ArrayBuffer(4));
  for (let k = 0; k < levelCount; k++) {
    const set = sets[k];
    const { n, cell } = cells[k];
    // Over-estimate the pixel footprint so float rounding in the shader's level choice never under-pads.
    const fp = RIVER_FP0 * 2 ** k * 1.01;
    const buckets = new Map<number, number[]>();
    for (let at = 0; at < set.length; at += F) {
      const pad = padding(set, at, fp, !!input.screenWidth);
      const x0 = Math.max(0, Math.floor((Math.min(set[at], set[at + 2]) - pad - origin[0]) / cell));
      const x1 = Math.min(n - 1, Math.floor((Math.max(set[at], set[at + 2]) + pad - origin[0]) / cell));
      const y0 = Math.max(0, Math.floor((Math.min(set[at + 1], set[at + 3]) - pad - origin[1]) / cell));
      const y1 = Math.min(n - 1, Math.floor((Math.max(set[at + 1], set[at + 3]) + pad - origin[1]) / cell));
      for (let cy = y0; cy <= y1; cy++)
        for (let cx = x0; cx <= x1; cx++) {
          const key = cy * n + cx;
          const bucket = buckets.get(key);
          if (bucket) bucket.push(at / F);
          else buckets.set(key, [at / F]);
        }
    }
    let levelWords = 0;
    for (const bucket of buckets.values()) levelWords += Math.min(RIVER_CANDIDATES, bucket.length);
    if (listStart + lists.length + levelWords > MAX_INDEX_ROWS * INDEX_ROW) return undefined;
    truncatedByLevel.push(0);
    bits.setFloat32(0, cell, true);
    words.push(listStart, n, bits.getUint32(0, true));
    const table = new Array<number>(n * n + 1);
    for (let key = 0; key < n * n; key++) {
      table[key] = listStart + lists.length;
      let bucket = buckets.get(key);
      if (!bucket) continue;
      if (bucket.length > RIVER_CANDIDATES) {
        // Score once while packing; the bounded shader loop needs the nearest channels in source order.
        const cx = origin[0] + ((key % n) + 0.5) * cell,
          cy = origin[1] + (Math.floor(key / n) + 0.5) * cell;
        bucket = bucket
          .map(id => {
            const at = id * F;
            const radius = 0.5 * Math.max(set[at + 4], set[at + 5]);
            return { id, distance: segmentDistance(cx, cy, set[at], set[at + 1], set[at + 2], set[at + 3]) - radius };
          })
          .sort((a, b) => a.distance - b.distance || a.id - b.id)
          .slice(0, RIVER_CANDIDATES)
          .map(candidate => candidate.id)
          .sort((a, b) => a - b);
        truncatedCells++;
        truncatedByLevel[k]++;
      }
      maxCandidates = Math.max(maxCandidates, bucket.length);
      for (const i of bucket) lists.push(bases[k] + i);
    }
    table[n * n] = listStart + lists.length;
    tables.push(table);
  }
  // Header bases point at each level's table; tables follow the header in level order.
  let base = headerWords;
  for (let k = 0; k < levelCount; k++) {
    words[3 * k] = base;
    base += tables[k].length;
  }
  const total = listStart + lists.length;
  const indexRows = Math.ceil(total / INDEX_ROW);
  const index = new Uint32Array(indexRows * INDEX_ROW);
  index.set(words, 0);
  let at = headerWords;
  for (const table of tables) {
    index.set(table, at);
    at += table.length;
  }
  index.set(lists, listStart);
  const stats = { levels: levelCount, capsules: capsuleCount, maxCandidates, truncatedCells, truncatedByLevel };
  // A truncated cell drops its farthest capsules (a small look change at coarse footprints): say so once per pack.
  if (truncatedCells) reportTruncation(stats);
  return { index, indexRows, stats };
}

/** One performance mark and one console warning per pack with truncated cells (the stats say at which footprint levels). */
export function reportTruncation(stats: RiverPackStats): void {
  const levels = stats.truncatedByLevel.flatMap((n, k) => (n ? [`${RIVER_FP0 * 2 ** k} m/px: ${n}`] : []));
  performance.mark('ground-rivers:truncated', { detail: stats });
  console.warn(`Ground rivers: ${stats.truncatedCells} index cells exceed ${RIVER_CANDIDATES} capsules and keep their nearest (${levels.join(', ')})`);
}

// One pack per water geometry (its key and the height grid), not per configuration: a recipe-only revision (season, a
// slider) reuses it, and the textures it returns keep their data buffers, so nothing is re-binned or re-uploaded.
let held: { key: string; height: object; pack: RiverPack } | undefined;

export function riverPack(ctx: GroundBakeContext): RiverPack {
  const { rivers, estuaries, riverRegime, waterGeometryKey } = ctx.configuration;
  const water = ctx.recipe.water;
  const screenWidth = water.visible && !!water.riverWidth && water.riverWidth !== 'physical';
  const cave = water.look?.kind === 'cave';
  const key = JSON.stringify([waterGeometryKey, riverRegime, water.visible, screenWidth, cave, rivers?.length ?? 0, estuaries?.length ?? 0]);
  const height = ctx.source.height;
  if (held?.key !== key || held.height !== height) held = { key, height, pack: packRivers({ x: height.x, y: height.y, width: height.width, rivers, estuaries, regime: riverRegime, visible: water.visible, screenWidth, cave }) };
  return held.pack;
}

export const riversModule: GroundModule = {
  name: 'rivers',
  glsl,
  // Coverage and root dryness use physical radii; only the channel (riverChannel) takes the RiverWidth display radius.
  requires: ['noise'],
  inputs: [],
  uniforms: ctx => {
    const pack = riverPack(ctx);
    return { uRiverGrid: [pack.origin[0], pack.origin[1], pack.levels, 0] };
  },
  textures: (ctx): readonly GroundTextureData[] => {
    const pack = riverPack(ctx);
    return [
      { name: 'uRiverCapsules', width: pack.levels ? CAPSULES_PER_ROW * 3 : 1, height: pack.capsuleRows, format: 'rgba32f', data: pack.capsules, filter: 'nearest' },
      { name: 'uRiverIndex', width: pack.levels ? INDEX_ROW : 1, height: pack.indexRows, format: 'r32ui', data: pack.index, filter: 'nearest' },
    ];
  },
};

/** The cave recipe drops the channel coverage bias, as RiverTile::try_new does. */
export const riverChannelModule: GroundModule = { name: 'riverChannel', glsl: channelGlsl, requires: ['rivers', 'riverState', 'waterLook', 'waterLookWidth'], inputs: [], uniforms: () => ({}) };

/** RiverTile::mouth (water-fresh lake inlets, water-compose estuary plumes). */
export const riverMouthModule: GroundModule = { name: 'riverMouth', glsl: mouthGlsl, requires: ['rivers'], inputs: [], uniforms: () => ({}) };
