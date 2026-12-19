import { describe, expect, it } from 'vitest';
import { projectEngineTerrain, type V2TerrainLayer } from '../src/v2/terrainProjection';
import type { World, River, Vec2 } from '../src/gen/types';
import type { RiverLine, RiverNetwork } from '../src/ui/riverVectors';
import type { RoadOutput, RoadSegment } from '../../rust/bridge/settlements';
import { forCellsNearPolyline } from '../src/gen/core/field';
import { addRoad, deleteRiver, deleteRoad, planRiverDeletion, roadAt, roadCrossings, setRoadClass, setRoadPath, translateRoad } from '../src/v2/networkEdits';
import { decorRasterOf, retainedDecorOf } from '../src/v2/decorTerrain';
import { editableRoadGeometry, roadBorderPoint, roadGeometry } from '../src/v2/roadControlModel';
import { addRoadEntries, commitRoutedRoads, connectedRoadControls, cutRoadControl, deleteRoadEntry, entryForControl, insertRoadWaypoint, roadEntryDeletionPlan, roadExitReports, translatedRoadControls, withRoadExitReports } from '../src/v2/roadEditing';
import { regionalExitResults } from '../src/v2/regionalExits';
import { defaultSettings } from '../src/v2/settings';
import { parseProject, serializeProject } from '../src/v2/project';

const N = 40,
  CELL = 5,
  SIZE = N * CELL;
type Spec = { points: number[]; width: number; id?: number; joins?: number };
const line = (s: Spec): RiverLine => ({ points: s.points, area: s.points.filter((_, i) => i % 2 === 0).map(() => 1e6), level: s.points.filter((_, i) => i % 2 === 0).map(() => 0), kind: s.points.filter((_, i) => i % 2 === 0).map(() => 0), id: s.id, joins: s.joins });
const pathOf = (points: number[]): Vec2[] => Array.from({ length: points.length / 2 }, (_, j) => ({ x: points[j * 2], y: points[j * 2 + 1] }));
const cellAt = (x: number, y: number): number => Math.floor(y / CELL) * N + Math.floor(x / CELL);

// Main river 0 runs south along x = 100. Tributary 1 joins it from the west (y = 50); 2 feeds 1; 4 reaches 1 through a lake (link);
// 3 is an independent stream to the east edge. Braid and oxbow belong to 1, the distributary to 0.
const SPECS = {
  main: { points: [100, 0, 100, 100, 100, 200], width: 8, id: 0, joins: -1 },
  trib: { points: [20, 50, 60, 50, 99, 50], width: 4, id: 1, joins: 0 },
  sub: { points: [20, 10, 20, 50], width: 3, id: 2, joins: 1 },
  other: { points: [150, 160, 199, 160], width: 5, id: 3, joins: -1 },
  inflow: { points: [0, 95, 30, 85], width: 3, id: 4, joins: -1 },
  braid: { points: [40, 46, 60, 45, 80, 46], width: 2, id: 1 },
  delta: { points: [100, 180, 120, 199], width: 3, id: 0 },
  oxbow: { points: [50, 58, 60, 62, 70, 58], width: 2 },
  link: { points: [30, 85, 40, 70, 60, 51], width: 2, joins: 1 },
};
function fixture(options: { native?: 'vector' | 'hydrology' | 'none' } = {}): World {
  const mode = options.native ?? 'vector';
  const mains = [SPECS.main, SPECS.trib, SPECS.sub, SPECS.other, SPECS.inflow];
  const network: RiverNetwork = { rivers: mains.map(line), braids: [line(SPECS.braid)], distributaries: [line(SPECS.delta)], oxbows: [line(SPECS.oxbow)], lakeLinks: [line(SPECS.link)], meanderRuns: 0, lengthKm: 1, meanderKm: 0, braidedKm: 0, avulsions: 0, deltas: 1, ms: 0 };
  const projected: River[] = (mode === 'vector' ? [...mains, SPECS.braid, SPECS.delta, SPECS.oxbow] : mains).map((s: Spec, index) => ({
    path: pathOf(s.points),
    width: pathOf(s.points).map(() => s.width),
    id: s.id ?? 100 + index,
    host: s.joins !== undefined && s.joins >= 0 ? s.joins : undefined,
    main: s.width >= 8,
  }));
  const water = new Uint8Array(N * N);
  for (const river of projected)
    for (let j = 1; j < river.path.length; j++)
      forCellsNearPolyline([river.path[j - 1], river.path[j]], N, N, CELL, Math.max(CELL * 0.6, river.width[j] / 2), i => {
        if (!water[i]) water[i] = 3;
      });
  let native: unknown;
  // VectorWater.lakeField is required: bridge snapping now probes lake shores (no lake here: negative field).
  if (mode === 'vector') native = { water: { rivers: network, hydro: { n: N, width: SIZE, sea: new Uint8Array(N * N) }, lake: new Uint8Array(N * N), lakeField: { n: N, values: new Float32Array(N * N).fill(-4), distance: new Float32Array(N * N).fill(1e9) } } };
  if (mode === 'hydrology') {
    const points: number[] = [],
      offsets = [0],
      meta: number[] = [];
    for (const s of mains) {
      for (const p of pathOf(s.points)) points.push(p.x, p.y, s.width, 0);
      offsets.push(points.length / 4);
      meta.push(s.id!, 0, 0, s.joins! >= 0 ? s.joins! + 1 : 0, 0, 0);
    }
    native = { hydrology: { riverPoints: Float32Array.from(points), riverOffsets: Uint32Array.from(offsets), riverMeta: Uint32Array.from(meta), riverCount: mains.length } };
  }
  const road = [
    { x: 40, y: 130 },
    { x: 170, y: 130 },
  ];
  const terrain = {
    height: { w: N, h: N, cell: CELL, data: new Float32Array(N * N).fill(10) },
    slope: { w: N, h: N, cell: CELL, data: new Float32Array(N * N) },
    flow: { w: N, h: N, cell: CELL, data: new Float32Array(N * N) },
    water,
    seaLevel: 0,
    seaFraction: 0,
    coastline: [],
    lakes: [],
    rivers: projected,
    receiver: new Int32Array(N * N).fill(-1),
    filled: new Float32Array(N * N),
    downSide: 'S',
    seaSide: null,
    ...(native ? { v2NativeTerrain: native } : {}),
    v2CityGround: { retained: true },
  } as unknown as World['terrain'];
  const crossings = roadCrossings(terrain, road, 'main');
  const segment: RoadSegment = { class: 'main', surface: 'gravel', profile: 'medieval', width: 5, a: 0, b: 1, path: road, crossings, length: 130, grade: 0, importance: 40 };
  const output: RoadOutput = {
    segments: [segment],
    junctions: [
      { point: road[0], degree: 1, site: 'main' },
      { point: road[1], degree: 1, site: 'village:0' },
    ],
    warnings: [],
    unreachable: [],
    routes: 1,
    lengthByClass: { main: 130 },
    lengthBySurface: { gravel: 130 },
    ms: 0,
    nodes: [{ id: 'inn', x: 140, y: 133, access: { x: 140, y: 130 } } as unknown as NonNullable<RoadOutput['nodes']>[number]],
  };
  const base = crossings.filter(c => c.kind === 'bridge').map(c => ({ a: c.path[0], b: c.path[c.path.length - 1], width: 5 }));
  const town = { a: { x: 94, y: 185 }, b: { x: 106, y: 185 }, width: 4 };
  return {
    seed: 'test',
    options: {} as World['options'],
    mapSize: SIZE,
    terrain,
    roads: [{ path: road, kind: 'major', width: 5 }],
    bridges: [...base, town],
    settlements: [
      { key: 'main', main: true, center: road[0] },
      { key: 'village:0', center: road[1] },
    ] as unknown as World['settlements'],
    landuse: { areas: [], farmsteads: [], reserve: [], forestCorridors: [{ path: road, half: 5 }] },
    names: {
      family: 'english',
      town: 'Test',
      entries: [
        { id: 'r', kind: 'road', text: 'Old Road', rank: 1, anchor: { x: 105, y: 130 }, path: road.map(p => ({ ...p })) },
        { id: 'trib', kind: 'river', text: 'Brook', rank: 3, anchor: { x: 60, y: 50 }, path: pathOf(SPECS.trib.points) },
        { id: 'main', kind: 'river', text: 'Great River', rank: 1, anchor: { x: 100, y: 100 }, path: pathOf(SPECS.main.points) },
      ],
    },
    site: {
      fields: { riverMask: Uint8Array.from(water, v => (v === 3 ? 2 : 0)), bridgeZone: new Uint8Array(N * N), dWater: new Float32Array(N * N), dSea: new Float32Array(N * N).fill(1e9), dMain: new Float32Array(N * N), hab: new Float32Array(N * N), slopeS: new Float32Array(N * N) },
    } as unknown as World['site'],
    debug: { v2RustRegion: { placement: { settlements: [] }, roads: output }, v2BaseBridges: base, v2TownBridges: { main: [town] } },
    stats: { 'v2.terrainKey': 'k' },
  };
}
const region = (w: World): RoadOutput => (w.debug!.v2RustRegion as { roads: RoadOutput }).roads;

describe('V2 regional road edits', () => {
  it('keeps the fixture road bridged over the main river', () => {
    const w = fixture();
    expect(region(w).segments[0].crossings.map(c => c.kind)).toEqual(['bridge']);
    expect(roadAt(w, { x: 120, y: 131 }, 2)?.index).toBe(0);
  });
  it('adds a road with a T junction, crossings, bridges and aligned native segments, leaving the source world intact', () => {
    const w = fixture(),
      before = structuredClone({ roads: w.roads, out: region(w) });
    const { world, road } = addRoad(
      w,
      [
        { x: 70, y: 10 },
        { x: 70, y: 129 },
      ],
      { snap: 4, cls: 'track' },
    );
    const out = region(world);
    expect(world.roads!.length).toBe(3);
    expect(out.segments.length).toBe(3);
    expect(road).toBe(2);
    // The old road is split at the T: the bridge stays on the half that spans the river.
    expect(world.roads![0].path.at(-1)).toEqual({ x: 70, y: 130 });
    expect(world.roads![1].path[0]).toEqual({ x: 70, y: 130 });
    expect(out.segments[0].crossings).toEqual([]);
    expect(out.segments[1].crossings.map(c => c.kind)).toEqual(['bridge']);
    const tee = out.junctions.findIndex(j => j.point.x === 70 && j.point.y === 130);
    expect(out.junctions[tee].degree).toBe(3);
    expect(out.segments[2].b).toBe(tee);
    // The new track crosses the tributary and its braid.
    expect(out.segments[2].crossings.length).toBeGreaterThan(0);
    expect(out.segments[2].class).toBe('track');
    expect(world.roads![2].kind).toBe('track');
    expect(world.bridges!.at(-1)).toEqual({ a: { x: 94, y: 185 }, b: { x: 106, y: 185 }, width: 4 });
    expect(world.debug!.v2BaseBridges).toEqual(out.segments.flatMap(s => s.crossings.filter(c => c.kind === 'bridge').map(c => ({ a: c.path[0], b: c.path.at(-1), width: s.width }))));
    expect(world.stats['v2.regionalRoads']).toBe(3);
    expect({ roads: w.roads, out: region(w) }).toEqual(before);
    expect(world.terrain).toBe(w.terrain);
    expect(world.landuse).not.toBe(w.landuse);
  });
  it('snaps a new road end to a settlement junction', () => {
    const w = fixture();
    const { world } = addRoad(
      w,
      [
        { x: 168, y: 127 },
        { x: 180, y: 20 },
      ],
      { snap: 6 },
    );
    const out = region(world),
      segment = out.segments.at(-1)!;
    expect(world.roads!.at(-1)!.path[0]).toEqual({ x: 170, y: 130 });
    expect(out.junctions[segment.a].site).toBe('village:0');
    expect(out.junctions[segment.a].degree).toBe(2);
  });
  it('moves a road, re-derives its crossings, corridor, label and network nodes', () => {
    const w = fixture();
    const { world } = translateRoad(w, 0, 0, -100);
    const moved = world.roads![0].path;
    expect(moved).toEqual([
      { x: 40, y: 30 },
      { x: 170, y: 30 },
    ]);
    expect(region(world).segments[0].crossings.map(c => c.kind)).toEqual(['bridge']);
    // Cleared regional roads hold crowns back (forestRoom.ts roadCorridor, crownSetback).
    expect(world.landuse!.forestCorridors).toEqual([{ path: moved, half: 5 / 2 + 2.5, crownSetback: true }]);
    const label = world.names!.entries.find(e => e.id === 'r')!;
    expect(label.path).toEqual(moved);
    expect(label.anchor).toEqual({ x: 105, y: 30 });
    expect(region(world).nodes).toEqual([]);
    // Both ends moved: settlement junctions stay (degree 0), the road gets free ends.
    expect(
      region(world)
        .junctions.filter(j => j.site)
        .map(j => j.degree),
    ).toEqual([0, 0]);
    expect(w.roads![0].path[0]).toEqual({ x: 40, y: 130 });
  });
  it('reshapes, reclassifies and deletes a road, pruning free junctions', () => {
    const w = fixture();
    const reshaped = setRoadPath(w, 0, [
      { x: 40, y: 130 },
      { x: 105, y: 150 },
      { x: 170, y: 130 },
    ]).world;
    expect(region(reshaped).segments[0].a).toBe(0);
    expect(region(reshaped).segments[0].b).toBe(1);
    expect(region(reshaped).segments[0].path.length).toBe(3);
    const trail = setRoadClass(reshaped, 0, 'trail').world;
    expect(region(trail).segments[0].class).toBe('trail');
    expect(trail.roads![0].kind).toBe('track');
    const added = addRoad(trail, [
      { x: 10, y: 190 },
      { x: 60, y: 190 },
    ]).world;
    expect(region(added).junctions.length).toBe(4);
    const removed = deleteRoad(added, 1).world;
    expect(region(removed).junctions.length).toBe(2);
    expect(removed.roads!.length).toBe(1);
    expect(region(removed).lengthByClass.trail).toBeCloseTo(region(trail).segments[0].length);
  });
});

describe('persistent road controls and connected edits', () => {
  const routed = (controls: Vec2[]) =>
    roadGeometry(
      controls.map(p => ({ ...p })),
      controls,
    );
  it('seeds a straight road with a stable middle control and preserves all controls through save/reopen and reclassification', () => {
    const w = fixture({ native: 'none' }),
      g = editableRoadGeometry(w.roads![0], w.mapSize);
    expect(g.controls).toEqual([
      { x: 40, y: 130 },
      { x: 105, y: 130 },
      { x: 170, y: 130 },
    ]);
    const saved = setRoadPath(w, 0, g.path, { controls: g.controls }).world;
    const changed = setRoadClass(saved, 0, 'track').world;
    expect(changed.roads![0].controls).toEqual(g.controls);
    const settings = defaultSettings();
    changed.mapSize = 1000;
    changed.options = settings.options;
    const reopened = parseProject(serializeProject(settings, changed)).world!;
    expect(editableRoadGeometry(reopened.roads![0], 1000)).toEqual(g);
    expect(w.roads![0].controls).toBeUndefined();
  });
  it('moves the interior controls while keeping town attachments fixed', () => {
    const w = fixture(),
      g = editableRoadGeometry(w.roads![0], w.mapSize);
    const controls = translatedRoadControls(w, 0, g.controls, 0, -30),
      next = commitRoutedRoads(w, [{ index: 0, geometry: routed(controls) }]);
    expect(controls).toEqual([g.controls[0], { x: 105, y: 100 }, g.controls[2]]);
    expect(region(next).segments[0].a).toBe(region(w).segments[0].a);
    expect(region(next).segments[0].b).toBe(region(w).segments[0].b);
    expect(region(next).junctions.map(j => j.point)).toEqual(region(w).junctions.map(j => j.point));
    const two = w.roads![0].path;
    expect(translatedRoadControls(w, 0, two, 0, -30)).toEqual([two[0], { x: 105, y: 100 }, two[1]]);
  });
  it('moves a shared junction with all three incident roads in one immutable commit', () => {
    const w = addRoad(
      fixture(),
      [
        { x: 70, y: 10 },
        { x: 70, y: 130 },
      ],
      { snap: 1, cls: 'track' },
    ).world;
    const g = editableRoadGeometry(w.roads![0], w.mapSize),
      controls = g.controls.map(p => ({ ...p }));
    controls[controls.length - 1] = { x: 75, y: 120 };
    const changes = connectedRoadControls(w, 0, controls);
    expect(changes.map(c => c.index).sort()).toEqual([0, 1, 2]);
    const next = commitRoutedRoads(
      w,
      changes.map(c => ({ index: c.index, geometry: routed(c.controls) })),
    );
    const junction = region(next).junctions.findIndex(j => j.point.x === 75 && j.point.y === 120);
    expect(region(next).junctions[junction].degree).toBe(3);
    for (const s of region(next).segments) {
      expect(s.a === junction || s.b === junction).toBe(true);
      expect(s.a === junction ? s.path[0] : s.path.at(-1)).toEqual({ x: 75, y: 120 });
    }
    expect(region(w).junctions.some(j => j.point.x === 70 && j.point.y === 130)).toBe(true);
  });
  it('keeps an isolated activity attached when it is a native site outside the settlement list', () => {
    const w = fixture(),
      g = editableRoadGeometry(w.roads![0], w.mapSize);
    region(w).junctions[1].site = 'activity:mill';
    w.settlements = w.settlements!.slice(0, 1);
    const moved = translatedRoadControls(w, 0, g.controls, 0, -30);
    expect(moved.at(-1)).toEqual(g.controls.at(-1));
    expect(() => connectedRoadControls(w, 0, [...g.controls.slice(0, -1), { x: 180, y: 100 }])).toThrow('Road connections to places stay fixed.');
  });
  it('inserts along the actual routed leg and removes the constraint without cutting the road', () => {
    const g = roadGeometry(
      [
        { x: 0, y: 0 },
        { x: 30, y: 40 },
        { x: 60, y: 0 },
        { x: 90, y: 0 },
      ],
      [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 90, y: 0 },
      ],
    );
    const inserted = insertRoadWaypoint(g, { x: 30, y: 40 });
    expect(inserted.index).toBe(1);
    expect(inserted.controls).toEqual([
      { x: 0, y: 0 },
      { x: 30, y: 40 },
      { x: 60, y: 0 },
      { x: 90, y: 0 },
    ]);
    expect(insertRoadWaypoint(g, { x: 60, y: 0 }).controls).toEqual(g.controls);
  });
  it('cuts a real gap with separate free tips and preserves the outer town attachments', () => {
    const w = fixture(),
      g = editableRoadGeometry(w.roads![0], w.mapSize),
      prepared = setRoadPath(w, 0, g.path, { controls: g.controls }).world;
    const next = cutRoadControl(prepared, 0, 1, 12),
      out = region(next),
      [left, right] = next.roads!;
    expect(next.roads).toHaveLength(2);
    expect(left.path.at(-1)!.x).toBeCloseTo(99);
    expect(right.path[0].x).toBeCloseTo(111);
    expect(out.segments[0].a).toBe(0);
    expect(out.segments[1].b).toBe(1);
    expect(out.segments[0].b).not.toBe(out.segments[1].a);
    expect(out.junctions[out.segments[0].b].degree).toBe(1);
    expect(out.junctions[out.segments[1].a].degree).toBe(1);
    expect(w.roads).toHaveLength(1);
  });
  it('projects outside clicks and entry movement onto the nearest geometric edge', () => {
    expect(roadBorderPoint({ x: -20, y: 80 }, 200)).toEqual({ x: 0, y: 80 });
    expect(roadBorderPoint({ x: 230, y: 80 }, 200)).toEqual({ x: 200, y: 80 });
    expect(roadBorderPoint({ x: 60, y: -20 }, 200)).toEqual({ x: 60, y: 0 });
    expect(roadBorderPoint({ x: 60, y: 240 }, 200)).toEqual({ x: 60, y: 200 });
    expect(roadBorderPoint({ x: -10, y: 240 }, 200)).toEqual({ x: 0, y: 200 });
    expect(roadBorderPoint({ x: 120, y: 2 }, 200)).toEqual({ x: 120, y: 0 });
  });
  it('deletes only the private entry stem and updates the report while preserving the shared main road', () => {
    const w = addRoad(
      fixture(),
      [
        { x: 70, y: 0 },
        { x: 70, y: 130 },
      ],
      { snap: 0.1, cls: 'main' },
    ).world;
    const withEntry = addRoadEntries(w, 2, [0]);
    expect(entryForControl(withEntry, 2, 0)).toBe(0);
    expect(roadEntryDeletionPlan(withEntry, 0)).toEqual([2]);
    const next = deleteRoadEntry(withEntry, 0);
    expect(next.roads).toHaveLength(2);
    expect(roadExitReports(next)).toEqual([]);
    expect(region(next).junctions.some(j => j.point.y === 0)).toBe(false);
    expect(next.roads!.every(r => r.path.every(p => p.y === 130))).toBe(true);
    expect(roadExitReports(withEntry)).toHaveLength(1);
  });
  it('updates a moved entry and counts a cut gateway as disconnected', () => {
    const w = addRoad(
      fixture(),
      [
        { x: 40, y: 0 },
        { x: 40, y: 130 },
      ],
      { snap: 0.1, cls: 'main' },
    ).world;
    const withEntry = withRoadExitReports(w, [{ requested: 'main', class: 'main', point: { x: 40, y: 0 }, gateway: 'main', reason: null }]);
    const g = editableRoadGeometry(withEntry.roads![1], w.mapSize),
      controls = g.controls.map(p => ({ ...p }));
    controls[0] = { x: 50, y: 0 };
    const moved = commitRoutedRoads(withEntry, [{ index: 1, geometry: routed(controls) }]);
    expect(roadExitReports(moved)[0].point).toEqual({ x: 50, y: 0 });
    expect(regionalExitResults(roadExitReports(moved)).main.obtained).toBe(1);
    const cut = cutRoadControl(moved, 1, 1, 10);
    expect(regionalExitResults(roadExitReports(cut)).main).toEqual({ requested: 1, obtained: 0 });
    expect(entryForControl(cut, 1, 0)).toBe(0);
  });
});

describe('V2 river deletion', () => {
  it('identifies native streams by drainage anchors when drawn endpoint keys coincide', () => {
    const w = fixture(),
      data = (w.terrain as V2TerrainLayer).v2NativeTerrain!,
      network = data.water!.rivers!;
    const tributary = network.rivers[1],
      other = network.rivers[3];
    tributary.reachCells = [404, 412, 419];
    other.reachCells = [1310, 1319];
    other.points = [...tributary.points];
    w.terrain = projectEngineTerrain({ ...data, x: 0, y: 0, width: SIZE, resolution: N, height: w.terrain.height.data, caveMask: new Uint8Array(0) });
    expect(w.terrain.rivers[3].reachCells).toEqual(other.reachCells);
    expect(w.terrain.rivers[5].reachCells).toBeUndefined();

    const plan = planRiverDeletion(w, 3);
    expect(plan.streams).toEqual([3]);
    expect(plan.rivers).toEqual([3]);
    expect(planRiverDeletion(w, 1).rivers).not.toContain(3);
    const settings = defaultSettings();
    const reopened = parseProject(serializeProject(settings, { ...w, mapSize: 1000, options: settings.options })).world!;
    expect(planRiverDeletion(reopened, 3)).toEqual(plan);
  });
  it('plans the selected course with every upstream tributary, its braid, oxbow and lake-fed inflow', () => {
    const w = fixture(),
      trib = w.terrain.rivers.findIndex(r => r.id === 1 && r.host === 0);
    const plan = planRiverDeletion(w, trib);
    const removed = plan.rivers.map(i => w.terrain.rivers[i]);
    expect(plan.source).toBe('vector');
    expect(plan.streams.sort()).toEqual([1, 2, 4]);
    expect(removed.map(r => r.path[0])).toEqual(
      expect.arrayContaining([
        { x: 20, y: 50 },
        { x: 20, y: 10 },
        { x: 0, y: 95 },
        { x: 40, y: 46 },
        { x: 50, y: 58 },
      ]),
    );
    expect(removed.some(r => r.id === 0 || r.id === 3)).toBe(false);
    expect(planRiverDeletion(w, trib, { throughLakes: false }).streams.sort()).toEqual([1, 2]);
  });
  it('rewrites projected and native water, masks, site fields and names; the source world stays pristine', () => {
    const w = fixture(),
      trib = w.terrain.rivers.findIndex(r => r.id === 1 && r.host === 0),
      water = w.terrain.water.slice();
    const oldForest = { key: 'forest beside the old river', rgba: new Uint8Array(4) };
    Object.assign(w.terrain, { v2ForestField: oldForest, v2NaturalForest: new Float32Array(4) });
    const { world, plan } = deleteRiver(w, trib);
    const native = (world.terrain as unknown as { v2NativeTerrain: { water: { rivers: RiverNetwork } } }).v2NativeTerrain.water.rivers;
    expect(native.rivers.map(l => l.id)).toEqual([0, 3]);
    expect(native.braids).toEqual([]);
    expect(native.oxbows).toEqual([]);
    expect(native.lakeLinks).toEqual([]);
    expect(native.distributaries.length).toBe(1);
    expect(world.terrain.rivers.length).toBe(w.terrain.rivers.length - plan.rivers.length);
    expect(world.terrain.water[cellAt(40, 50)]).toBe(0);
    expect(world.terrain.water[cellAt(100, 50)]).toBe(3);
    expect(world.terrain.water[cellAt(100, 150)]).toBe(3);
    expect(world.site!.fields.riverMask[cellAt(40, 50)]).toBe(0);
    expect(world.site!.fields.riverMask[cellAt(100, 150)]).toBe(2);
    expect(world.names!.entries.map(e => e.id)).toEqual(['r', 'main']);
    expect('v2CityGround' in world.terrain).toBe(false);
    expect(world.terrain).not.toHaveProperty('v2ForestField');
    expect(world.terrain).not.toHaveProperty('v2NaturalForest');
    expect(w.terrain).toHaveProperty('v2ForestField', oldForest);
    expect(world.stats['v2.waterEditRevision']).toBe(1);
    expect(world.stats['v2.terrainKey']).toBe('k');
    expect(region(world).segments[0].crossings.length).toBe(1);
    expect(world.bridges!.length).toBe(2);
    expect(w.terrain.water).toEqual(water);
    expect(w.terrain.rivers.length).toBe(8);
    expect((w.terrain as unknown as { v2NativeTerrain: { water: { rivers: RiverNetwork } } }).v2NativeTerrain.water.rivers.rivers.length).toBe(5);
  });
  it('drops the crossings and bridges of a deleted main river, regional and urban', () => {
    const w = fixture(),
      main = w.terrain.rivers.findIndex(r => r.id === 0 && r.path[0].y === 0);
    const { world, plan } = deleteRiver(w, main);
    expect(plan.streams.sort()).toEqual([0, 1, 2, 4]);
    expect(world.terrain.rivers.map(r => r.id)).toEqual([3]);
    expect(region(world).segments[0].crossings).toEqual([]);
    expect(world.bridges).toEqual([]);
    expect(world.debug!.v2TownBridges).toEqual({ main: [] });
    expect(world.names!.entries.map(e => e.id)).toEqual(['r']);
  });
  it('updates both water representations of a saved decor after deleting a river', () => {
    const w = fixture();
    const trib = w.terrain.rivers.findIndex(r => r.id === 1 && r.host === 0);
    const raster = {
      width: w.mapSize,
      n: w.terrain.height.w,
      height: w.terrain.height.data,
      water: w.terrain.water.slice(),
      waterLevel: new Float32Array(w.terrain.water.length).fill(10),
      riverIds: new Int32Array(w.terrain.water.length).fill(1),
      riverWidth: new Float32Array(w.terrain.water.length).fill(5),
    };
    const lake = '<path class="water-lakes" d="M1,1L2,1L2,2Z"/>';
    Object.assign(w.terrain, { v2DecorRaster: raster, v2Decor: { raster, meta: { waterSvg: `${lake}<path id="deleted-bank" d="M1,3L2,3L2,4Z"/>` } } });
    const { world } = deleteRiver(w, trib);
    const next = decorRasterOf(world.terrain)!;
    const removed = cellAt(40, 50);
    expect(next.height).toBe(raster.height);
    expect(next.water[removed]).toBe(0);
    expect(next.riverIds[removed]).toBe(-1);
    expect(raster.water[removed]).toBe(3);
    const decor = retainedDecorOf(world.terrain)!;
    expect(decor.raster).toBe(next);
    expect(decor.meta.waterSvg).toContain(lake);
    expect(decor.meta.waterSvg).not.toContain('deleted-bank');
  });
  it('removes the native crossing without rewriting the road graph when a projected road has no native segment', () => {
    const w = fixture();
    const otherBridge = { a: { x: 165, y: 154 }, b: { x: 165, y: 166 }, width: 2 };
    w.roads = [...w.roads!, { kind: 'track', width: 2, path: [otherBridge.a, otherBridge.b] }];
    w.bridges!.push(otherBridge);
    (w.debug!.v2BaseBridges as (typeof otherBridge)[]).push(otherBridge);
    const original = region(w);
    const { world } = deleteRiver(w, 0);
    const updated = region(world);
    expect(original.segments[0].crossings).toHaveLength(1);
    expect(updated.segments[0]).toEqual({ ...original.segments[0], crossings: [] });
    expect(updated.junctions).toBe(original.junctions);
    expect(world.roads).toBe(w.roads);
    expect(world.bridges).toEqual([otherBridge]);
  });
  it('filters the packed native hydrology by host', () => {
    const w = fixture({ native: 'hydrology' }),
      trib = w.terrain.rivers.findIndex(r => r.id === 1);
    const { world, plan } = deleteRiver(w, trib);
    const h = (world.terrain as unknown as { v2NativeTerrain: { hydrology: { riverOffsets: Uint32Array; riverMeta: Uint32Array; riverCount: number } } }).v2NativeTerrain.hydrology;
    expect(plan.source).toBe('hydrology');
    expect(plan.streams.sort()).toEqual([1, 2]);
    expect(h.riverCount).toBe(3);
    expect(Array.from(h.riverOffsets)).toEqual([0, 3, 5, 7]);
    expect([0, 1, 2].map(r => h.riverMeta[r * 6])).toEqual([0, 3, 4]);
  });
  it('uses projected ids and hosts without a native network', () => {
    const w = fixture({ native: 'none' }),
      trib = w.terrain.rivers.findIndex(r => r.id === 1);
    expect(deleteRiver(w, trib).world.terrain.rivers.map(r => r.id)).toEqual([0, 3, 4]);
  });
});
