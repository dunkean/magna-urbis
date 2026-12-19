import { describe, expect, it } from 'vitest';
import type { River, Vec2, World } from '../../src/gen/types';
import type { RoadOutput, RoadSegment } from '../../../rust/bridge/settlements';
import { forCellsNearPolyline } from '../../src/gen/core/field';
import { endRoadAtCrossing, roadCrossings, roadCrossingsOf, setRoadCrossingKind, setRoadPath } from '../../src/v2/networkEdits';
import { CROSSING_INVALID, proposeCrossing, waterDependencies } from '../../src/v2/waterDependencies';

const N = 40,
  CELL = 5,
  SIZE = N * CELL;

// River 0 runs south along x = 100 to the map edge; tributary 1 joins it from the west at y = 50.
// One main road crosses the river at y = 130.
function fixture(): World {
  const rivers: River[] = [
    {
      id: 0,
      path: [
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 100, y: 199 },
      ],
      width: [8, 8, 8],
      main: true,
      mouth: 'edge',
    },
    {
      id: 1,
      host: 0,
      path: [
        { x: 20, y: 50 },
        { x: 60, y: 50 },
        { x: 99, y: 50 },
      ],
      width: [4, 4, 4],
      mouth: 'river',
    },
  ];
  const water = new Uint8Array(N * N);
  for (const river of rivers)
    for (let j = 1; j < river.path.length; j++)
      forCellsNearPolyline([river.path[j - 1], river.path[j]], N, N, CELL, Math.max(CELL * 0.6, river.width[j] / 2), i => {
        water[i] = 3;
      });
  const terrain = { height: { w: N, h: N, cell: CELL, data: new Float32Array(N * N).fill(10) }, water, lakes: [], rivers, coastline: [], seaLevel: 0 } as unknown as World['terrain'];
  const road: Vec2[] = [
    { x: 40, y: 130 },
    { x: 170, y: 130 },
  ];
  const crossings = roadCrossings(terrain, road, 'main');
  const segment: RoadSegment = { class: 'main', surface: 'gravel', profile: 'medieval', width: 5, a: 0, b: 1, path: road, crossings, length: 130, grade: 0, importance: 40 };
  const output: RoadOutput = {
    segments: [segment],
    junctions: [
      { point: road[0], degree: 1, site: 'west' },
      { point: road[1], degree: 1, site: 'east' },
    ],
    exits: [],
    warnings: [],
    unreachable: [],
    routes: 1,
    lengthByClass: { main: 130 },
    lengthBySurface: { gravel: 130 },
    ms: 0,
  } as unknown as RoadOutput;
  const bridges = crossings.filter(c => c.kind === 'bridge').map(c => ({ a: c.path[0], b: c.path[c.path.length - 1], width: 5 }));
  return {
    seed: 'test',
    options: {} as World['options'],
    mapSize: SIZE,
    terrain,
    roads: [{ path: road, kind: 'major', width: 5 }],
    bridges,
    settlements: [
      { key: 'west', center: road[0] },
      { key: 'east', center: road[1] },
    ] as unknown as World['settlements'],
    debug: { v2RustRegion: { roads: output }, v2BaseBridges: bridges },
    stats: {},
  } as unknown as World;
}

describe('E25 water dependencies', () => {
  it('lists the bridge, the confluence and the mouth of a river before an edit', () => {
    const world = fixture();
    const review = waterDependencies(world, { kind: 'river', index: 0 })!;
    expect(review.subject).toBe('river');
    const bridge = review.items.find(i => i.kind === 'bridge')!;
    expect(bridge).toMatchObject({ road: 0, crossing: 0 });
    expect(bridge.proposal?.choice).toBe('bridge');
    expect(review.items.find(i => i.kind === 'tributary')?.river).toBe(1);
    expect(review.items.find(i => i.kind === 'mouth')?.mouth).toBe('edge');
    expect(review.invalid).toBe(0);
    // The tributary sees its receiving river.
    expect(waterDependencies(world, { kind: 'river', index: 1 })!.items.find(i => i.kind === 'receiving')?.river).toBe(0);
    // The picked bridge finds its road crossing and the river under it.
    const fromBridge = waterDependencies(world, { kind: 'bridge', index: 0 })!;
    expect(fromBridge.items.some(i => i.kind === 'bridge' && i.road === 0)).toBe(true);
    expect(fromBridge.items.some(i => i.kind === 'river' && i.river === 0)).toBe(true);
  });

  it('proposes a ford for a narrow stream on a track and a landing for wide water', () => {
    expect(proposeCrossing('track', 'bridge', 2).choice).toBe('ford');
    expect(proposeCrossing('trail', 'bridge', 120).choice).toBe('end');
    expect(proposeCrossing('main', 'ford', 2).choice).toBe('bridge');
    expect(proposeCrossing('main', 'causeway', 0).options).toEqual(['end']);
  });

  it('switches a crossing to a ford, flags it on a main road, and keeps it when the road moves', () => {
    const world = fixture();
    const ford = setRoadCrossingKind(world, 0, 0, 'ford');
    expect(world.bridges!.length).toBe(1);
    expect(ford.bridges!.length).toBe(0);
    expect(roadCrossingsOf(ford, 0)[0].kind).toBe('ford');
    expect(waterDependencies(ford, { kind: 'river', index: 0 })!.items.find(i => i.kind === 'ford')?.invalid).toBe(CROSSING_INVALID.fordMain);
    const moved = setRoadPath(ford, 0, [
      { x: 40, y: 130 },
      { x: 100, y: 134 },
      { x: 170, y: 130 },
    ]).world;
    expect(roadCrossingsOf(moved, 0)[0].kind).toBe('ford');
    // The original world is untouched.
    expect(roadCrossingsOf(world, 0)[0].kind).toBe('bridge');
  });

  it('stops a road at both banks without touching the water or the far junctions', () => {
    const world = fixture();
    const ended = endRoadAtCrossing(world, 0, 0);
    expect(ended.roads!.length).toBe(2);
    const [first, second] = ended.roads!;
    expect(Math.max(...first.path.map(p => p.x))).toBeLessThan(96);
    expect(Math.min(...second.path.map(p => p.x))).toBeGreaterThan(104);
    expect(first.path[0]).toEqual({ x: 40, y: 130 });
    expect(second.path.at(-1)).toEqual({ x: 170, y: 130 });
    expect(ended.bridges!.length).toBe(0);
    expect(ended.terrain).toBe(world.terrain);
    expect(world.roads!.length).toBe(1);
  });

  it('flags a road that runs through water without a crossing', () => {
    const world = fixture();
    const output = (world.debug!.v2RustRegion as { roads: RoadOutput }).roads;
    const bare = { ...world, debug: { ...world.debug, v2RustRegion: { roads: { ...output, segments: [{ ...output.segments[0], crossings: [] }] } } } } as World;
    const missing = waterDependencies(bare, { kind: 'river', index: 0 })!.items.find(i => i.kind === 'missing');
    expect(missing?.invalid).toBe(CROSSING_INVALID.missing);
    expect(missing?.road).toBe(0);
  });

  it('flags a crossing left over dry ground', () => {
    const world = fixture();
    const dry = { ...world, terrain: { ...world.terrain, water: new Uint8Array(N * N), rivers: [] } } as World;
    const review = waterDependencies(dry, { kind: 'bridge', index: 0 })!;
    expect(review.items.some(i => i.invalid === CROSSING_INVALID.dry)).toBe(true);
  });
});
