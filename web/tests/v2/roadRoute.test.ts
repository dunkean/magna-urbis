import { describe, expect, it } from 'vitest';
import { runRoadRoute, runRoadWaypoints, selectRoutedRoad } from '../../src/v2/roadRoute';
import { nearestOn, selfIntersects } from '../../src/gen/core/pline';
import { editableRoadGeometry } from '../../src/v2/roadControlModel';
import type { Polyline } from '../../src/gen/types';
import type { RoadOutput, SettlementRaster } from '../../../rust/bridge/settlements';
import type { SettlementEngine } from '../../../rust/bridge/settlementEngine';
const output: RoadOutput = {
  routes: 1,
  warnings: [],
  unreachable: [],
  lengthByClass: {},
  lengthBySurface: {},
  ms: 0,
  junctions: [
    { site: 'v2-route-start', point: { x: 1, y: 1 }, degree: 1 },
    { site: null, point: { x: 4, y: 5 }, degree: 2 },
    { site: 'v2-route-end', point: { x: 8, y: 1 }, degree: 1 },
  ],
  segments: [
    {
      a: 1,
      b: 0,
      path: [
        { x: 4, y: 5 },
        { x: 1, y: 1 },
      ],
      class: 'local',
      surface: 'dirt',
      profile: 'medieval',
      width: 4,
      crossings: [],
      length: 5,
      grade: 0,
      importance: 1,
    },
    {
      a: 1,
      b: 2,
      path: [
        { x: 4, y: 5 },
        { x: 8, y: 1 },
      ],
      class: 'local',
      surface: 'dirt',
      profile: 'medieval',
      width: 4,
      crossings: [],
      length: 5,
      grade: 0,
      importance: 1,
    },
  ],
};
const roads = { level: 'rural' as const, surface: 'auto' as const, culture: 'auto', density: 0.7, gradeWeight: 4, maxGrade: 0.2, crossingCost: 3, wobble: 0.5, sharing: 0.9, exits: { highway: 0, main: 2, local: 2, track: 0 } };
function flat(n: number): SettlementRaster {
  const cells = n * n;
  return { width: n, n, height: new Float32Array(cells), water: new Uint8Array(cells), riverWidth: new Float32Array(cells), waterLevel: new Float32Array(cells), riverIds: new Int32Array(cells) };
}
const raster = flat(10);
const runtime = { profile: 'web' as const, server: '' };
describe('two-point road routing', () => {
  it('requests just the two endpoints while preserving terrain cost options', async () => {
    let request: Parameters<SettlementEngine['run']>[0] | undefined;
    const engine: SettlementEngine = {
      run(r) {
        request = r;
        return { id: r.id, roads: output };
      },
    };
    const result = await runRoadRoute(engine, raster, roads, 'seed', 'european-organic', { x: 1, y: 1 }, { x: 8, y: 1 }, runtime);
    expect(result.path).toEqual([
      { x: 1, y: 1 },
      { x: 4, y: 5 },
      { x: 8, y: 1 },
    ]);
    expect(request?.sites?.map(s => s.key)).toEqual(['v2-route-start', 'v2-route-end']);
    expect(request?.sites?.every(s => s.radius > 0 && s.radius < 1)).toBe(true);
    expect(request?.roads).toMatchObject({ density: 0, exits: { highway: 0, main: 0, local: 0, track: 0 }, activityAccess: false, networkNodes: false, gradeWeight: 4, maxGrade: 0.2, crossingCost: 3, wobble: 0.5, sharing: 0.9 });
    expect(request?.raster).toBe(raster);
  });
  it('rejects unreachable or disconnected results instead of inventing a line', () => {
    expect(() => selectRoutedRoad({ ...output, unreachable: ['v2-route-end'] })).toThrow(/No road route/);
    expect(() => selectRoutedRoad({ ...output, segments: [output.segments[0]] })).toThrow(/No road route/);
  });
  it('rejects outside and identical endpoints before calling the engine', async () => {
    const engine: SettlementEngine = {
      run() {
        throw new Error('should not run');
      },
    };
    await expect(runRoadRoute(engine, raster, roads, 'seed', 'european-organic', { x: -1, y: 1 }, { x: 8, y: 1 }, runtime)).rejects.toThrow(/inside/);
    await expect(runRoadRoute(engine, raster, roads, 'seed', 'european-organic', { x: 1, y: 1 }, { x: 1, y: 1 }, runtime)).rejects.toThrow(/different/);
  });
  it('asks the engine for its tunnels in cave rock only, and retains exact border coordinates', async () => {
    const requests: Parameters<SettlementEngine['run']>[0][] = [],
      points = [
        { x: 0, y: 2 },
        { x: 4, y: 6 },
        { x: 10, y: 8 },
      ];
    const engine: SettlementEngine = {
      run(r) {
        requests.push(r);
        const [a, b] = r.sites!;
        return {
          id: r.id,
          roads: {
            ...output,
            unreachable: [],
            junctions: [
              { site: a.key, point: a.center, degree: 1 },
              { site: b.key, point: b.center, degree: 1 },
            ],
            segments: [{ ...output.segments[0], a: 0, b: 1, path: [a.center, { x: (a.center.x + b.center.x) / 2, y: (a.center.y + b.center.y) / 2 + 1 }, b.center] }],
          },
        };
      },
    };
    await runRoadWaypoints(engine, raster, roads, 'seed', 'european-organic', points, runtime, 'track');
    expect(requests).toHaveLength(0);
    const cave = { ...raster, rock: new Uint8Array(100) },
      result = await runRoadWaypoints(engine, cave, roads, 'seed', 'european-organic', points, runtime, 'track');
    expect(requests).toHaveLength(1);
    expect(requests[0].raster).toBe(cave);
    expect(requests[0].sites?.map(s => s.center).slice(0, 2)).toEqual(points.slice(0, 2));
    expect(requests[0].sites![2].center.x).toBeLessThan(10);
    expect(requests.every(r => r.sites?.every(s => s.population === 40))).toBe(true);
    expect(result.controls).toEqual(points);
    expect(result.controlIndices).toHaveLength(3);
    expect(result.controlIndices.map(i => result.path[i])).toEqual(points);
  });
  it('rejects the entire waypoint operation if the engine fails', async () => {
    const engine: SettlementEngine = {
      run(r) {
        return { id: r.id, error: 'blocked leg' };
      },
    };
    await expect(
      runRoadWaypoints(
        engine,
        { ...raster, rock: new Uint8Array(100) },
        roads,
        'seed',
        'european-organic',
        [
          { x: 1, y: 1 },
          { x: 8, y: 1 },
          { x: 9, y: 9 },
        ],
        runtime,
      ),
    ).rejects.toThrow('blocked leg');
  });
});

describe('ordered road on the editing grid', () => {
  const p = (x: number, y: number) => ({ x: x + 0.5, y: y + 0.5 });
  async function route(terrain: SettlementRaster, points: Polyline, existing: Polyline[] = [], crossings = 0) {
    const engine: SettlementEngine = {
      run: () => {
        throw new Error('the engine is not asked');
      },
    };
    const road = await runRoadWaypoints(engine, terrain, roads, 'seed', 'roman', points, runtime, 'local', true, existing);
    const { path, controls, controlIndices } = editableRoadGeometry({ ...road, width: 4, kind: 'minor' }, terrain.width);
    expect(controls).toEqual(points);
    expect(controlIndices.map(i => path[i])).toEqual(points);
    expect(controlIndices[0]).toBe(0);
    expect(controlIndices.at(-1)).toBe(path.length - 1);
    if (!crossings) expect(selfIntersects(path)).toBe(false);
    expect(new Set(path.map(q => [q.x, q.y].join(','))).size).toBe(path.length);
    return path;
  }
  const length = (path: Polyline) => path.reduce((sum, q, i) => sum + (i ? Math.hypot(q.x - path[i - 1].x, q.y - path[i - 1].y) : 0), 0);
  it('keeps to the lines between its points, whatever their order', async () => {
    const zigzag = [p(4, 4), p(44, 10), p(6, 20), p(44, 32), p(8, 42)],
      path = await route(flat(50), zigzag);
    expect(length(path)).toBeLessThan(length(zigzag) * 1.08);
    for (const q of path) expect(nearestOn(zigzag, q).d).toBeLessThan(4);
    // Lines that cross make one crossing, not a tour of the map.
    const tie = [p(6, 6), p(40, 40), p(40, 6), p(6, 40)];
    expect(length(await route(flat(50), tie, [], 1))).toBeLessThan(length(tie) * 1.12);
  });
  it('takes another way between the same points for another variant', async () => {
    const engine: SettlementEngine = { run: () => ({ id: 1, error: 'not asked' }) },
      solve = async (variant: number) => (await runRoadWaypoints(engine, flat(60), roads, 'seed', 'roman', [p(5, 5), p(52, 40)], runtime, 'local', true, [], undefined, variant)).path;
    expect(await solve(1)).not.toEqual(await solve(2));
    expect(await solve(1)).toEqual(await solve(1));
  });
  it('keeps the pass through a ridge and the narrow crossing over a river', async () => {
    const r = flat(30);
    for (let y = 0; y < r.n; y++) {
      if (y !== 6) r.height[y * r.n + 9] = 50;
      const i = y * r.n + 21;
      r.water[i] = 3;
      r.riverWidth[i] = y === 22 ? 3 : 350;
    }
    const path = await route(r, [p(2, 12), p(15, 14), p(27, 16)]);
    expect(nearestOn(path, p(9, 6)).d).toBeLessThan(1);
    expect(nearestOn(path, p(21, 22)).d).toBeLessThan(1e-6);
  });
  it('uses the exact shared centreline, including a bridge too wide to build here', async () => {
    const r = flat(32);
    for (let i = 15; i < r.water.length; i += r.n) {
      r.water[i] = 3;
      r.riverWidth[i] = 350;
    }
    const bridge = [
      { x: 1, y: 12.2 },
      { x: 30, y: 12.2 },
    ];
    const path = await route(r, [p(2, 11), p(28, 11)], [bridge]);
    for (const x of [9, 15, 21]) expect(nearestOn(path, { x, y: 12.2 }).d).toBeLessThan(1e-6);
  });
  it('joins a neighbouring road instead of laying a parallel native route', async () => {
    const points = [p(2, 11), p(28, 11)];
    const path = await route(flat(32), points, [
      [
        { x: 1, y: 12.2 },
        { x: 30, y: 12.2 },
      ],
    ]);
    expect(path.some((a, i) => i && path[i - 1].x <= 15 && a.x >= 15 && a.y === 12.2 && path[i - 1].y === 12.2)).toBe(true);
  });
  it('keeps distinct street controls even when the regional grid places them in one cell', async () => {
    const points = [
      { x: 4.1, y: 5.3 },
      { x: 4.5, y: 5.6 },
      { x: 4.9, y: 5.5 },
    ];
    const path = await route(flat(10), points);
    expect(path.every(q => Math.floor(q.x) === 4 && Math.floor(q.y) === 5)).toBe(true);
  });
  it('follows the valley of a mountain instead of climbing out of it', async () => {
    const r = flat(30);
    r.height.fill(80);
    const bends = [p(2, 5), p(22, 5), p(22, 12), p(5, 12), p(5, 20), p(25, 20)];
    for (let i = 1; i < bends.length; i++) {
      const a = bends[i - 1],
        b = bends[i];
      for (let y = Math.floor(a.y); y <= b.y; y++) for (let x = Math.floor(Math.min(a.x, b.x)); x <= Math.max(a.x, b.x); x++) r.height[y * r.n + x] = 0;
    }
    const path = await route(r, [bends[0], p(13, 12), bends[5]]);
    for (const bend of bends) expect(nearestOn(path, bend).d).toBeLessThan(2);
  });
  it('refuses impossible stops instead of deleting a waypoint or cutting through the sea', async () => {
    const r = flat(12);
    for (let i = 6; i < r.water.length; i += r.n) r.water[i] = 1;
    await expect(route(r, [p(1, 1), p(4, 6), p(10, 9)])).rejects.toThrow(/No road route/);
    await expect(route(r, [p(1, 1), p(4, 6), p(1, 1)])).rejects.toThrow(/different/);
  });
});
