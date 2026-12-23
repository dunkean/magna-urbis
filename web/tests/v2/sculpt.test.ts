import { describe, expect, it } from 'vitest';
import type { TerrainData } from '../../../rust/bridge/terrain';
import type { World } from '../../src/gen/types';
import { heightPatch, noteHeightPatch } from '../../src/render/heightPatch';
import { MAX_SLOPE, SculptStroke, type SculptBrush } from '../../src/v2/sculpt/brush';
import { canSculpt, SculptSession } from '../../src/v2/sculpt/session';
import type { V2TerrainLayer } from '../../src/v2/terrainProjection';

const N = 100,
  CELL = 10;
/** A rolling, finely grained ground. */
const ground = (n = N) => Float32Array.from({ length: n * n }, (_, i) => 50 + 6 * Math.sin((i % n) / 9) + 0.6 * Math.sin((i % n) * 2.1) * Math.cos(Math.floor(i / n) * 1.7));
const stroke = (values: Float32Array, brush: Partial<SculptBrush> & Pick<SculptBrush, 'tool'>, weight: (i: number) => number = () => 1, floor = 0.5, original = values.slice()) =>
  new SculptStroke({ n: N, cell: CELL, values }, { radius: 200, strength: 20, hardness: 0, ...brush }, original, weight, floor, 500, 500);
const steepest = (values: Float32Array): number => {
  let most = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x + 1 < N; x++) most = Math.max(most, Math.abs(values[y * N + x + 1] - values[y * N + x]) / CELL, Math.abs(values[x * N + y] - values[(x + 1) * N + y]) / CELL);
  return most;
};
/** Mean size of the second difference: the fine grain of the ground. */
const grain = (values: Float32Array): number => {
  let sum = 0;
  for (let y = 42; y < 58; y++) for (let x = 42; x < 58; x++) sum += Math.abs(values[y * N + x - 1] - 2 * values[y * N + x] + values[y * N + x + 1]);
  return sum / 256;
};

function world(): World {
  const planning = { w: N, h: N, cell: CELL, data: ground() },
    water = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) water[y * N + 70] = 3;
  const native = {
    x: 0,
    y: 0,
    width: N * CELL,
    resolution: N,
    minHeight: 40,
    maxHeight: 60,
    globalMinHeight: 40,
    globalMaxHeight: 60,
    height: ground(),
    caveMask: new Uint8Array(),
    normalX: new Float32Array(N * N),
    normalY: new Float32Array(N * N),
    normalZ: new Float32Array(N * N).fill(1),
    field: { n: 2 * N, data: ground(2 * N), exact: true, floor: 0 },
    physical: { n: 2 * N, height: ground(2 * N) },
  } as unknown as TerrainData;
  return { mapSize: N * CELL, terrain: { height: planning, slope: { ...planning, data: new Float32Array(N * N) }, filled: planning.data.slice(), water, seaLevel: 0, v2NativeTerrain: native }, landuse: { areas: [], farmsteads: [], reserve: [] } } as unknown as World;
}

describe('relief brush', () => {
  it('never makes a slope steeper than the limit, however long it is held', () => {
    const values = ground(),
      s = stroke(values, { tool: 'raise', radius: 80, strength: 60, hardness: 0.8 });
    for (let k = 0; k < 60; k++) s.dab(500, 500);
    expect(values[50 * N + 50]).toBeGreaterThan(70);
    expect(steepest(values)).toBeLessThan(MAX_SLOPE * 1.05);
  });
  it('raises ground with spurs, not a dome', () => {
    const values = new Float32Array(N * N).fill(50),
      s = stroke(values, { tool: 'raise' });
    for (let k = 0; k < 5; k++) s.dab(500, 500);
    const ring = Array.from({ length: 24 }, (_, k) => values[Math.floor(50 + 8 * Math.sin((k / 24) * 2 * Math.PI)) * N + Math.floor(50 + 8 * Math.cos((k / 24) * 2 * Math.PI))]);
    expect(Math.max(...ring) - Math.min(...ring)).toBeGreaterThan(1);
  });
  it.each(['smooth', 'flatten'] as const)('%s keeps the grain of the ground', tool => {
    const values = ground(),
      before = grain(values),
      s = stroke(values, { tool, strength: 60 });
    for (let k = 0; k < 40; k++) s.dab(500, 500);
    expect(grain(values)).toBeGreaterThan(before * 0.4);
  });
  it('restores the original ground, and stops at locked cells and at the sea', () => {
    const original = ground(),
      values = original.slice(),
      locked = (i: number) => Number(i % N < 55);
    const lower = stroke(values, { tool: 'lower', strength: 60 }, locked, 0.5, original);
    for (let k = 0; k < 40; k++) lower.dab(500, 500);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0.5);
    for (let y = 0; y < N; y++) expect(values[y * N + 55]).toBe(original[y * N + 55]);
    const restore = stroke(values, { tool: 'restore', strength: 60, hardness: 1 }, locked, 0.5, original);
    for (let k = 0; k < 60; k++) restore.dab(500, 500);
    expect(Math.abs(values[50 * N + 50] - original[50 * N + 50])).toBeLessThan(0.1);
  });
});

describe('sculpt session', () => {
  it('moves every height grid alike, keeps the river bed and the source world', () => {
    const w = world(),
      from = w.terrain as V2TerrainLayer,
      kept = from.v2NativeTerrain!.field!.data.slice();
    expect(canSculpt(w)).toBe(true);
    const session = new SculptSession(w, { tool: 'raise', radius: 200, strength: 20, hardness: 0 }, { x: 500, y: 500 });
    const first = session.preview();
    session.moveTo({ x: 700, y: 500 });
    const next = session.finish()!.terrain as V2TerrainLayer,
      native = next.v2NativeTerrain!,
      rise = next.height.data[50 * N + 50] - from.height.data[50 * N + 50];
    expect(rise).toBeGreaterThan(5);
    expect(native.height[50 * N + 50] - from.v2NativeTerrain!.height[50 * N + 50]).toBeCloseTo(rise, 3);
    expect(native.field!.data[101 * 200 + 101] - kept[101 * 200 + 101]).toBeCloseTo(native.physical!.height[101 * 200 + 101] - from.v2NativeTerrain!.physical!.height[101 * 200 + 101], 3);
    expect(next.height.data[50 * N + 70]).toBeCloseTo(from.height.data[50 * N + 70], 3);
    expect(from.v2NativeTerrain!.field!.data).toEqual(kept);
    expect(next.v2SculptBase!.height).toBe(from.v2NativeTerrain!.field!.data);
    // The display redoes the edited rectangle only, from the source and from a preview it may have skipped past.
    const rect = heightPatch(from.v2NativeTerrain!.field!.data, native.field!.data)!;
    expect(rect.x0).toBeGreaterThan(50);
    expect(heightPatch(first.field!.data, native.field!.data)).toBeDefined();
  });
});

describe('height patches', () => {
  it('joins the edits between two grids over their common origin', () => {
    const [a, b, c, d] = Array.from({ length: 4 }, () => new Float32Array(4));
    noteHeightPatch(a, b, { x0: 1, y0: 1, x1: 2, y1: 2 });
    noteHeightPatch(b, c, { x0: 5, y0: 0, x1: 6, y1: 1 });
    noteHeightPatch(a, d, { x0: 9, y0: 9, x1: 9, y1: 9 });
    expect(heightPatch(c, a)).toEqual({ x0: 1, y0: 0, x1: 6, y1: 2 });
    expect(heightPatch(c, d)).toEqual({ x0: 1, y0: 0, x1: 9, y1: 9 });
    expect(heightPatch(a, new Float32Array(4))).toBeUndefined();
  });
});
