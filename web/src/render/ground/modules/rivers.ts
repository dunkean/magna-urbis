/**
 * River capsules for the GPU water and land modules. Every world capsule is packed once per world revision:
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
  /** WaterLook::Cave: every channel capsule runs full. */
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
  const out = new Float32Array(records.length);
  let length = 0;
  // Metres from the first record to the start of each one.
  const metres = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) metres[i + 1] = metres[i] + Math.hypot(records[i * F + 2] - records[i * F], records[i * F + 3] - records[i * F + 1]);
  const chained = (i: number, j: number) => records[i + 2] === records[j] && records[i + 3] === records[j + 1] && records[i + 6] === records[j + 6] && records[i + 7] === records[j + 7] && records[i + 8] === records[j + 8];
  const near = tolerance * tolerance;
  // Whether one record from the start of `i` to the end of `last` stays within tolerance of every vertex between them. The vertices
  // are read from the last one back: the newest is the likeliest to stray.
  const fits = (i: number, last: number): boolean => {
    const from = i * F,
      to = last * F;
    const ax = records[from],
      ay = records[from + 1],
      dx = records[to + 2] - ax,
      dy = records[to + 3] - ay;
    const square = dx * dx + dy * dy;
    if (square > maxLength * maxLength) return false;
    const inverse = 1 / Math.max(square, 1e-12),
      start = metres[i],
      widening = (records[to + 5] - records[from + 4]) / Math.max(metres[last + 1] - start, 1e-9),
      first = records[from + 4];
    for (let q = last - 1, r = q * F; q >= i; q--, r -= F) {
      const px = records[r + 2] - ax,
        py = records[r + 3] - ay;
      let along = (px * dx + py * dy) * inverse;
      along = along < 0 ? 0 : along > 1 ? 1 : along;
      const ox = px - dx * along,
        oy = py - dy * along;
      if (ox * ox + oy * oy > near) return false;
      const width = first + widening * (metres[q + 1] - start);
      if (Math.abs(width - records[r + 5]) > 2 * tolerance || Math.abs(width - records[r + F + 4]) > 2 * tolerance) return false;
    }
    return true;
  };
  for (let i = 0; i < count;) {
    let last = i;
    if (records[i * F + 8] >= 0) while (last + 1 < count && last + 1 - i < MAX_RUN && chained(last * F, (last + 1) * F) && fits(i, last + 1)) last++;
    out.set(records.subarray(i * F, i * F + F), length);
    if (last > i) for (const k of [2, 3, 5, 10]) out[length + k] = records[last * F + k];
    length += F;
    i = last + 1;
  }
  return out.slice(0, length);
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
  const headerWords = 3 * levelCount;
  let listStart = headerWords;
  for (const { n } of cells) listStart += n * n + 1;
  // The cells each capsule reaches, and how many capsules each cell holds: the size is known before anything is written.
  let total = listStart;
  const levels: { spans: Int32Array; counts: Uint32Array }[] = [];
  for (let k = 0; k < levelCount; k++) {
    const set = sets[k];
    const { n, cell } = cells[k];
    // Over-estimate the pixel footprint so float rounding in the shader's level choice never under-pads.
    const fp = RIVER_FP0 * 2 ** k * 1.01;
    const spans = new Int32Array((set.length / F) * 4),
      counts = new Uint32Array(n * n);
    for (let at = 0, s = 0; at < set.length; at += F, s += 4) {
      const pad = padding(set, at, fp, !!input.screenWidth);
      const x0 = Math.max(0, Math.floor((Math.min(set[at], set[at + 2]) - pad - origin[0]) / cell));
      const x1 = Math.min(n - 1, Math.floor((Math.max(set[at], set[at + 2]) + pad - origin[0]) / cell));
      const y0 = Math.max(0, Math.floor((Math.min(set[at + 1], set[at + 3]) - pad - origin[1]) / cell));
      const y1 = Math.min(n - 1, Math.floor((Math.max(set[at + 1], set[at + 3]) + pad - origin[1]) / cell));
      spans[s] = x0;
      spans[s + 1] = x1;
      spans[s + 2] = y0;
      spans[s + 3] = y1;
      for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) counts[cy * n + cx]++;
    }
    for (const count of counts) total += Math.min(RIVER_CANDIDATES, count);
    if (total > MAX_INDEX_ROWS * INDEX_ROW) return undefined;
    levels.push({ spans, counts });
  }

  const indexRows = Math.ceil(total / INDEX_ROW);
  const index = new Uint32Array(indexRows * INDEX_ROW);
  const bits = new DataView(new ArrayBuffer(4));
  let maxCandidates = 0;
  let truncatedCells = 0;
  const truncatedByLevel: number[] = [];
  let table = headerWords;
  let list = listStart;
  for (let k = 0; k < levelCount; k++) {
    const set = sets[k];
    const { n, cell } = cells[k];
    const { spans, counts } = levels[k];
    bits.setFloat32(0, cell, true);
    index.set([table, n, bits.getUint32(0, true)], 3 * k);
    // Each cell's list starts where the one before it ends; `next` is where its next capsule goes.
    const next = new Uint32Array(n * n);
    const crowded = new Map<number, number[]>();
    for (let key = 0; key < n * n; key++) {
      const held = Math.min(RIVER_CANDIDATES, counts[key]);
      index[table + key] = next[key] = list;
      list += held;
      maxCandidates = Math.max(maxCandidates, held);
      if (counts[key] > held) crowded.set(key, []);
    }
    table += n * n;
    index[table++] = list;
    for (let id = 0, s = 0; s < spans.length; id++, s += 4)
      for (let cy = spans[s + 2]; cy <= spans[s + 3]; cy++)
        for (let cx = spans[s]; cx <= spans[s + 1]; cx++) {
          const key = cy * n + cx;
          if (counts[key] > RIVER_CANDIDATES) crowded.get(key)!.push(id);
          else index[next[key]++] = bases[k] + id;
        }
    // Score once while packing; the bounded shader loop needs the nearest channels in source order.
    for (const [key, bucket] of crowded) {
      const cx = origin[0] + ((key % n) + 0.5) * cell,
        cy = origin[1] + (Math.floor(key / n) + 0.5) * cell;
      const nearest = bucket
        .map(id => {
          const at = id * F;
          const radius = 0.5 * Math.max(set[at + 4], set[at + 5]);
          return { id, distance: segmentDistance(cx, cy, set[at], set[at + 1], set[at + 2], set[at + 3]) - radius };
        })
        .sort((a, b) => a.distance - b.distance || a.id - b.id)
        .slice(0, RIVER_CANDIDATES)
        .map(candidate => candidate.id)
        .sort((a, b) => a - b);
      for (const id of nearest) index[next[key]++] = bases[k] + id;
    }
    truncatedCells += crowded.size;
    truncatedByLevel.push(crowded.size);
  }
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

// One pack per water geometry (its key and the square it covers), not per configuration: a recipe-only revision (season, a
// slider) reuses it, and the textures it returns keep their data buffers, so nothing is re-binned or re-uploaded.
// Two are held: styles that draw rivers at their own width and at a readable one take turns on one map.
let held: { key: string; pack: RiverPack }[] = [];

export function riverPack(ctx: GroundBakeContext): RiverPack {
  const { rivers, estuaries, riverRegime, waterGeometryKey } = ctx.configuration;
  const water = ctx.recipe.water;
  const screenWidth = water.visible && !!water.riverWidth && water.riverWidth !== 'physical';
  const cave = water.look?.kind === 'cave';
  const height = ctx.source.height;
  const key = JSON.stringify([height.x, height.y, height.width, waterGeometryKey, riverRegime, water.visible, screenWidth, cave, rivers?.length ?? 0, estuaries?.length ?? 0]);
  const known = held.find(entry => entry.key === key) ?? { key, pack: packRivers({ x: height.x, y: height.y, width: height.width, rivers, estuaries, regime: riverRegime, visible: water.visible, screenWidth, cave }) };
  held = [known, ...held.filter(entry => entry !== known)].slice(0, 2);
  return known.pack;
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
