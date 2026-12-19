import { describe, expect, it } from 'vitest';
import type { VectorWater } from '../src/ui/vectorWater';
import type { RiverLine } from '../src/ui/riverVectors';
import type { World } from '../src/gen/types';
import { DRAWN_RIVER_ID_BASE, deletedStreams, drawnRiverOf, manualEditsOf, reapplyManualEdits, riverCapability, withManualEdits, type ManualWater } from '../src/v2/riverManualEdits';

const line = (id: number, joins: number, source: number, points: number[]): RiverLine => ({
  id,
  joins,
  reachCells: [source, source + 1],
  points,
  area: points.filter((_, i) => i % 2 === 0).map(() => 1),
  level: points.filter((_, i) => i % 2 === 0).map(() => 0),
  kind: points.filter((_, i) => i % 2 === 0).map(() => 0),
});
const network = (rivers: RiverLine[], extra: Partial<NonNullable<VectorWater['rivers']>> = {}) => ({ rivers, oxbows: [], braids: [], distributaries: [], lengthKm: 10, meanderRuns: 0, meanderKm: 0, braidedKm: 0, avulsions: 0, deltas: 0, ms: 0, ...extra });
const water = (rivers: RiverLine[], extra: Partial<NonNullable<VectorWater['rivers']>> = {}): VectorWater => ({ hydro: { n: 4 }, rivers: network(rivers, extra) }) as unknown as VectorWater;

// A: main course (source 10); B: tributary of A (source 20); C: tributary of B (source 30); D: unrelated (source 40).
const A = line(1, -1, 10, [0, 0, 100, 0]),
  B = line(2, 1, 20, [50, 50, 50, 0]),
  C = line(3, 2, 30, [80, 80, 50, 50]),
  D = line(4, -1, 40, [0, 200, 100, 200]);
const drawnLine: RiverLine = { id: DRAWN_RIVER_ID_BASE, joins: -1, points: [0, 300, 100, 300], area: [1, 1], level: [0, 0], kind: [0, 0] };
const drawn = {
  id: DRAWN_RIVER_ID_BASE,
  controls: [
    { x: 0, y: 300 },
    { x: 100, y: 300 },
  ],
  width: 8,
  line: drawnLine,
};

describe('manual river edits over native replays', () => {
  it('removes a deleted course with its upstream tributaries and keeps unrelated rivers', () => {
    expect([...deletedStreams(network([A, B, C, D]), [20])].sort()).toEqual([2, 3]);
    const replay = water([A, B, C, D]);
    const previous = withManualEdits(water([A, D]), { deletedSources: [20], drawn: [] });
    const next = reapplyManualEdits(replay, previous);
    expect(next.rivers!.rivers.map(l => l.id)).toEqual([1, 4]);
    expect(next.editedNetwork).toBe(true);
    expect(next.manualRiverEdits?.deletedSources).toEqual([20]);
  });

  it('never resurrects a deleted river and keeps drawn channels exactly once after repeated replays', () => {
    const previous = withManualEdits(water([D, drawnLine]), { deletedSources: [10], drawn: [drawn] });
    const once = reapplyManualEdits(water([A, B, C, D]), previous);
    const twice = reapplyManualEdits(once, once);
    for (const result of [once, twice]) {
      expect(result.rivers!.rivers.map(l => l.id)).toEqual([4, DRAWN_RIVER_ID_BASE]);
      expect(result.manualRiverEdits?.drawn.map(d => d.id)).toEqual([DRAWN_RIVER_ID_BASE]);
    }
  });

  it('drops braids, distributaries, lake links and oxbows of deleted streams only', () => {
    const braid = { ...line(2, 1, 99, [50, 40, 50, 10]), reachCells: undefined };
    const keptBraid = { ...line(4, -1, 98, [0, 210, 100, 210]), reachCells: undefined };
    const oxbow: RiverLine = { points: [40, 60, 50, 65, 60, 60, 50, 55], area: [1, 1, 1, 1], level: [0, 0, 0, 0], kind: [0, 0, 0, 0] };
    const link: RiverLine = { joins: 2, points: [80, 80, 90, 90], area: [1, 1], level: [0, 0], kind: [0, 0] };
    const result = reapplyManualEdits(water([A, B, C, D], { braids: [braid, keptBraid], oxbows: [oxbow], lakeLinks: [link] }), withManualEdits(water([]), { deletedSources: [20], drawn: [] }));
    expect(result.rivers!.braids).toEqual([keptBraid]);
    expect(result.rivers!.oxbows).toEqual([]);
    expect(result.rivers!.lakeLinks).toEqual([]);
  });

  it('returns the native result unchanged when nothing was edited by hand', () => {
    const replay = water([A, D]);
    const result = reapplyManualEdits(replay, water([A, D]));
    expect(result.rivers).toBe(replay.rivers);
    expect((result as ManualWater).manualRiverEdits).toBeUndefined();
    expect(manualEditsOf(undefined)).toEqual({ deletedSources: [], drawn: [] });
  });

  it('finds the drawn river behind a projected river and reports capabilities with reasons', () => {
    const vector = { ...withManualEdits(water([A, drawnLine]), { deletedSources: [], drawn: [drawn] }), editSource: { height: new Float32Array(16), creations: [] } };
    const world = {
      terrain: {
        rivers: [
          { id: 1, reachCells: [10, 11], path: [], width: [] },
          { id: DRAWN_RIVER_ID_BASE, path: [], width: [] },
        ],
        v2NativeTerrain: { water: vector },
      },
    } as unknown as World;
    expect(drawnRiverOf(world, 1)?.width).toBe(8);
    expect(drawnRiverOf(world, 0)).toBeUndefined();
    expect(riverCapability(world)).toEqual({ draw: 'vector', create: true });
    expect(riverCapability(undefined).draw).toBe('unavailable');
    const grid = { terrain: { rivers: [], v2NativeTerrain: { water: { hydro: { n: 4 } } } } } as unknown as World;
    expect(riverCapability(grid)).toMatchObject({ draw: 'convert', create: false });
    const packed = { terrain: { rivers: [], v2NativeTerrain: { hydrology: {} } } } as unknown as World;
    expect(riverCapability(packed)).toMatchObject({ draw: 'unavailable', reason: expect.stringContaining('packed') });
  });
});
