import { afterEach, describe, it, expect, vi } from 'vitest';
import { commitTownMoves, moveTown, setTownMoveRoadPreference, townMoveRoadPreference, type TownMoveRoadChoice, type TownMoveRoadPreference } from '../src/v2/townMove';
import { defaultSettings } from '../src/v2/settings';
import { generationValidityKeys, recordGenerationValidity, savedGenerationKey } from '../src/v2/stageValidity';
import { rerouteRegion, terrainCacheKey } from '../src/v2/engine';
import { translateTownEdits, translateTownKey } from '../src/v2/townMoveKeys';
import { blockEditId } from '../../rust/bridge/urbanBlockEdits';
import type { Layout } from '../../rust/bridge/urban';
import type { SettlementRequest, SettlementResponse } from '../../rust/bridge/settlements';
import type { UrbanStreet, World } from '../src/gen/types';

const runRegion = vi.hoisted(() => vi.fn<(request: SettlementRequest) => Promise<SettlementResponse>>());
vi.mock('../../rust/bridge/settlementEngine', () => ({ createSettlementEngine: async () => ({ run: runRegion }) }));

afterEach(() => vi.unstubAllGlobals());

const poly = [
  { x: 100, y: 100 },
  { x: 200, y: 100 },
  { x: 200, y: 200 },
  { x: 100, y: 200 },
];
function fixture(): World {
  const grid = { w: 20, h: 20, cell: 50, data: new Float32Array(400).fill(10) };
  const street: UrbanStreet = {
    path: [
      { x: 125, y: 125 },
      { x: 175, y: 125 },
    ],
    width: 4,
    kind: 'street',
    rank: 2,
    role: 'street',
    phase: 0,
  };
  const urban = { footprint: [poly], streets: [street], quarters: [{ poly: { outer: poly, holes: [] } }], buildings: [{ poly, orientation: 1, kind: 'house' }], walls: [{ gateInfo: [{ p: { x: 150, y: 100 }, dir: { x: 1, y: 0 } }] }] };
  return {
    mapSize: 1000,
    terrain: { height: grid, water: new Uint8Array(400), rivers: [] },
    urban,
    settlements: [
      { key: 'main', main: true, center: { x: 150, y: 150 }, radius: 60, extent: poly, region: poly, urban, population: 200, culture: 'european-organic' },
      { key: 'other', center: { x: 850, y: 850 }, radius: 20, extent: poly },
    ],
    roads: [
      {
        path: [
          { x: 150, y: 150 },
          { x: 500, y: 400 },
        ],
        kind: 'minor',
        width: 4,
      },
      {
        path: [
          { x: 350, y: 250 },
          { x: 350, y: 450 },
        ],
        kind: 'minor',
        width: 4,
      },
    ],
    stats: {},
    names: {
      entries: [
        { id: 'town', kind: 'town', text: 'Town', anchor: { x: 150, y: 150 } },
        { id: 'quarter', kind: 'quarter', text: 'Quarter', anchor: { x: 125, y: 125 } },
        { id: 'river', kind: 'river', text: 'River', anchor: { x: 125, y: 125 } },
      ],
    },
  } as unknown as World;
}
describe('direct town movement', () => {
  it('moves the built plan and local names, preserving regional roads, terrain, vectors and other cities', () => {
    const source = fixture(),
      next = moveTown(source, 'main', { x: 350, y: 350 });
    expect(next.settlements![0].center).toEqual({ x: 350, y: 350 });
    expect(next.urban!.buildings[0].poly[0]).toEqual({ x: 300, y: 300 });
    expect(next.urban!.walls![0].gateInfo![0].dir).toEqual({ x: 1, y: 0 });
    expect(next.roads).toEqual(source.roads);
    expect(next.urban!.streets[0].path).toEqual([
      { x: 325, y: 325 },
      { x: 375, y: 325 },
    ]);
    expect(next.names!.entries[1].anchor).toEqual({ x: 325, y: 325 });
    expect(next.names!.entries[2].anchor).toEqual({ x: 125, y: 125 });
    expect(next.terrain).toBe(source.terrain);
    expect(next.settlements![1]).toBe(source.settlements![1]);
    expect(source.urban!.buildings[0].poly[0]).toEqual({ x: 100, y: 100 });
  });
  it('translates native cadastral geometry without altering local axes or opaque house plans', () => {
    const source = fixture(),
      resolved = { format: 'compact-plan-1', localPoint: { x: 1, y: 2 } };
    const b = { id: 'house', transform: { origin: { x: 150, y: 150 } }, footprint: [{ outer: poly, holes: [] }], roof_footprint: [], courtyards: [], circulation: [], entrance: { x: 150, y: 150 }, volumes: [], structural_features: [], resolved };
    const layout: Layout = { key: 'main', culture: 'european-organic', center: { x: 150, y: 150 }, quarters: [], streets: [], blocks: [], warnings: [] };
    source.debug = { v2RustCities: { main: { layouts: [layout], partitions: [{ parcels: [{ axis: { x: 1, y: 0 }, shape: { outer: poly, holes: [] } }] }], scene: { buildings: [b], open_spaces: [] } } } };
    const next = moveTown(source, 'main', { x: 350, y: 350 }),
      city = (next.debug!.v2RustCities as any).main;
    expect(city.layouts[0].center).toEqual({ x: 350, y: 350 });
    expect(city.partitions[0].parcels[0].axis).toEqual({ x: 1, y: 0 });
    expect(city.scene.buildings[0].transform.origin).toEqual({ x: 350, y: 350 });
    expect(city.scene.buildings[0].resolved).toBe(resolved);
  });

  it('reroutes from the moved settlements when the world has no placement snapshot', async () => {
    const source = fixture(),
      settings = defaultSettings(),
      target = { x: 350, y: 350 };
    settings.extent = source.mapSize;
    settings.region = { resolution: 64 };
    source.seed = settings.options.seed;
    source.options = settings.options;
    source.terrain.coastline = [];
    source.terrain.lakes = [];
    source.stats['v2.terrainKey'] = terrainCacheKey(settings);
    Object.assign(source.settlements![0], { cls: 'village', archetype: 'plain' });
    const other = source.settlements![1];
    Object.assign(other, { cls: 'hamlet', population: 40, culture: 'european-organic', archetype: 'plain' });
    const path = [target, other.center];
    runRegion.mockResolvedValueOnce({
      id: 1,
      roads: {
        segments: [{ class: 'local', surface: 'dirt', profile: 'medieval', width: 4, a: 0, b: 1, path, crossings: [], length: 707, grade: 0, importance: 40 }],
        junctions: [],
        warnings: [],
        unreachable: [],
        routes: 1,
        lengthByClass: { local: 707 },
        lengthBySurface: { dirt: 707 },
        ms: 1,
      },
    });
    let displayed = source;
    await commitTownMoves(source, settings, new Map([['main', target]]), {
      apply: async moved => {
        displayed = moved;
      },
      askRoads: async () => ({ value: 'yes', remember: false }),
      generate: async action => {
        expect(action).toBe('roads');
        expect(displayed.debug?.v2RustRegion).toBeUndefined();
        displayed = await rerouteRegion(displayed, settings);
        return true;
      },
    });

    expect(runRegion).toHaveBeenCalledOnce();
    const [request] = runRegion.mock.calls[0];
    expect(request.place).toBeUndefined();
    expect(request.sites).toMatchObject([
      { key: 'main', center: target, population: 200, culture: 'european-organic', radius: 60 },
      { key: other.key, center: other.center, population: 40, culture: 'european-organic', radius: 20 },
    ]);
    expect(displayed.roads).toEqual([{ path, width: 4, kind: 'minor' }]);
    expect(displayed.settlements).toMatchObject([
      { cls: 'village', center: target },
      { cls: 'hamlet', center: other.center },
    ]);
    expect(displayed.urban!.buildings[0].poly[0]).toEqual({ x: 300, y: 300 });
  });

  it.each<{ preference?: TownMoveRoadPreference; choice?: TownMoveRoadChoice['value']; remember?: boolean; saved: TownMoveRoadPreference; reroute: boolean }>([
    { choice: 'yes', remember: false, saved: 'ask', reroute: true },
    { choice: 'no', remember: false, saved: 'ask', reroute: false },
    { choice: 'yes', remember: true, saved: 'always-yes', reroute: true },
    { choice: 'no', remember: true, saved: 'always-no', reroute: false },
    { choice: undefined, remember: true, saved: 'ask', reroute: false },
    { preference: 'always-yes', saved: 'always-yes', reroute: true },
    { preference: 'always-no', saved: 'always-no', reroute: false },
  ])('commits the position before the road decision (%j)', async ({ preference, choice, remember, saved, reroute }) => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) });
    expect(townMoveRoadPreference()).toBe('ask');
    if (preference) setTownMoveRoadPreference(preference);
    const source = fixture(),
      settings = defaultSettings(),
      target = { x: 350, y: 350 };
    recordGenerationValidity(source, settings, 'region');
    recordGenerationValidity(source, settings, 'town', 'main');
    const apply = vi.fn(async (_next: World) => {}),
      askRoads = vi.fn(async (): Promise<TownMoveRoadChoice> => {
        expect(apply).toHaveBeenCalledOnce();
        return { value: choice, remember: !!remember };
      }),
      generate = vi.fn(async (_action: string) => {
        expect(apply).toHaveBeenCalledOnce();
        return true;
      });

    await commitTownMoves(source, settings, new Map([['main', target]]), { apply, askRoads, generate });

    const next = apply.mock.calls[0][0];
    expect(next.settlements![0].center).toEqual(target);
    expect(next.settlements![1]).toBe(source.settlements![1]);
    expect(next.urban!.buildings[0].poly[0]).toEqual({ x: 300, y: 300 });
    expect(next.roads![0].path).toEqual(source.roads![0].path);
    expect(settings.region?.customPlaces?.[0].position).toEqual(target);
    expect(savedGenerationKey(next, 'settle-sites')).toBe(generationValidityKeys(settings, next).get('settle-sites'));
    expect(savedGenerationKey(next, 'settle-roads')).not.toBe(generationValidityKeys(settings, next).get('settle-roads'));
    expect(savedGenerationKey(next, 'city-houses', 'main')).toBe(generationValidityKeys(settings, next, 'main').get('city-houses'));
    expect(askRoads).toHaveBeenCalledTimes(preference ? 0 : 1);
    expect(generate.mock.calls).toEqual(reroute ? [['roads']] : []);
    expect(townMoveRoadPreference()).toBe(saved);
  });
});

describe('the plan of a moved town', () => {
  const shape = { outer: poly.map(p => ({ x: p.x + 0.123, y: p.y + 0.456 })), holes: [] };
  it('knows its edits at the new place, and keeps the centre it was drawn for', () => {
    const center = { x: 150, y: 150 },
      pair = (x: number, y: number): [number, number] => [x, y],
      edits = () => ({ quarters: { '1': { shape } }, walls: { a: { path: [pair(1, 2), pair(3, 4)], gates: [{ at: pair(1, 2) }] } }, parcels: { p: { parts: [shape, shape] } } }),
      key = (e: object) => JSON.stringify([JSON.stringify([center, e, 'roads:x']), 'street-old']),
      moved = edits();
    translateTownEdits(moved, 200, 30);
    expect(moved.quarters['1'].shape.outer[0]).toEqual({ x: shape.outer[0].x + 200, y: shape.outer[0].y + 30 });
    expect(moved.walls.a).toEqual({ path: [pair(201, 32), pair(203, 34)], gates: [{ at: pair(201, 32) }] });
    expect(translateTownKey(key(edits()), 200, 30, center, new Map([['street-old', 'street-new']]))).toBe(key(moved).replace('street-old', 'street-new'));
  });
  it('keeps the names of its blocks', () => {
    const source = fixture(),
      layout = { key: 'main', config: {}, center: { x: 150, y: 150 }, quarters: [], streets: [], blocks: [{ shape }], warnings: [] } as unknown as Layout,
      name = blockEditId(layout, shape);
    source.debug = { v2RustCities: { main: { layoutKey: '[]', layouts: [layout] } } };
    let world = source;
    for (const to of [
      { x: 351.237, y: 402.111 },
      { x: 299, y: 610.5 },
    ]) {
      world = moveTown(world, 'main', to);
      const [there] = (world.debug!.v2RustCities as Record<string, { layouts: Layout[] }>).main.layouts;
      expect(there.blocks[0].shape.outer[0]).not.toEqual(shape.outer[0]);
      expect(blockEditId(there, there.blocks[0].shape)).toBe(name);
    }
  });
});
