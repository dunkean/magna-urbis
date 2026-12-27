import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeOptions } from '../src/gen/options';
import { generateRustTown, rustSettlementRaster } from '../src/v2/rustUrban';
import { townSeats } from '../src/v2/townNeighbours';
import type { World } from '../src/gen/types';
import type { V2Settings } from '../src/v2/contracts';
import type { PlacementBatch, PlacementBatchRequest, PlacedBuilding, PlacementRequest } from '../../rust/bridge/urbanArchitecture';
import type { Partition } from '../../rust/bridge/urban';
import deficitFixture from './fixtures/open-deficit-roman04-bridge-native.json';
import { showCityStageOutput } from '../src/v2/cityStageOutput';
import { nativeCitiesOf, nativeCityRecords } from '../src/v2/nativeProducts';
import { assertUrbanPhysicalCapability } from '../src/v2/terrainProjection';

const native = vi.hoisted(() => ({ run: vi.fn(), plan: vi.fn() }));
vi.mock('../../rust/bridge/urban', () => ({ createUrbanEngine: async () => ({ run: native.run }) }));
vi.mock('../../rust/bridge/architecture', () => ({ planUrbanBuildings: native.plan }));
// Parcel packs with the bridge's contract (materialisation memoised per buffer, `packOf` registry), as JSON bytes.
const pack = vi.hoisted(() => {
  const memo = new WeakMap<ArrayBuffer, unknown[]>(),
    packs = new WeakMap<object, ArrayBuffer>();
  return {
    encode: (partitions: unknown[]): ArrayBuffer => new TextEncoder().encode(JSON.stringify(partitions)).buffer as ArrayBuffer,
    partitionsFromPack(buffer: ArrayBuffer): unknown[] {
      let partitions = memo.get(buffer);
      if (!partitions) {
        partitions = JSON.parse(new TextDecoder().decode(buffer)) as unknown[];
        memo.set(buffer, partitions);
        packs.set(partitions, buffer);
      }
      return partitions;
    },
    packOf: (partitions: object): ArrayBuffer | undefined => packs.get(partitions),
  };
});
vi.mock('../../rust/bridge/urbanParcelPack', () => ({ partitionsFromPack: pack.partitionsFromPack, packOf: pack.packOf }));
const square = (x = 0) => ({
  outer: [
    { x, y: 0 },
    { x: x + 8, y: 0 },
    { x: x + 8, y: 8 },
    { x, y: 8 },
  ],
  holes: [],
});
function building(parcel: string, floors: number): PlacedBuilding {
  return {
    id: `building-${parcel}`,
    parcel_id: parcel,
    function: 'domestic',
    culture: { culture: 'roman-core', pack: 'EUR-MED', mode: 'historical_inspired', borrowing: null },
    recipe_id: 'EUR-MED-B01',
    variant_id: 'default',
    transform: { origin: { x: 0, y: 0 }, orientation_deg: 0 },
    ground_z_m: 0,
    footprint: [square()],
    roof_footprint: [square()],
    courtyards: [],
    circulation: [],
    entrance: { x: 0, y: 0 },
    access_id: 'front',
    volumes: [{ id: 'body', z_m: 0, wall_height_m: floors * 3, roof_height_m: 2, roof_system: 'RF-GABLE', levels: Array.from({ length: floors }, () => ({})), materials: { infill: 'stone' } }],
    useful_area_m2: 64,
    domestic_units: 1,
    structural_features: [],
    simplification: 'architectural_plan',
    diagnostics: [],
    resolved: { archive_id: 'native-retained-plan' },
  } as unknown as PlacedBuilding;
}
function fixture() {
  const options = makeOptions({ seed: 'COW-native-retention', culture: 'roman-core', population: 50, coast: 'none', river: 'none' });
  const settings: V2Settings = { options, extent: 100, settlementCount: 1, local: {}, generation: 'procedural', urban: { backend: 'rust', architecture: 'detailed' } } as V2Settings;
  const heights = new Float32Array(4),
    world = {
      seed: options.seed,
      options,
      mapSize: 100,
      terrain: { height: { w: 2, h: 2, cell: 50, data: heights }, water: new Uint8Array(4), filled: heights, seaLevel: 0, coastline: [], lakes: [], rivers: [] },
      settlements: [{ key: 'main', center: { x: 50, y: 50 }, population: 50, radius: 20, culture: 'roman-core' }],
      stats: { 'v2.terrainKey': options.seed },
    } as unknown as World;
  return { settings, world };
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
beforeEach(() => {
  native.run.mockReset().mockImplementation(async request => {
    if (request.kind === 'quarters') return { layouts: [{ key: 'main', culture: 'roman-core', center: { x: 0, y: 0 }, quarters: [{ shape: square(), phase: 0 }], blocks: [], streets: [], warnings: [] }] };
    if (request.kind === 'parcels') return { partitions: [{ key: 'main', parcels: [], warnings: [] }] };
    if (request.kind === 'programme' || request.kind === 'builtCapacity') return { partitions: request.partitions.map((partition: object) => ({ ...partition, programme: { demands: [], builtBalance: request.kind === 'builtCapacity' ? { exactScene: true } : undefined } })) };
    if (request.kind === 'buildingSites')
      return {
        placementRequests: ['p0', 'p1'].map((parcel, i) => ({
          id: `${parcel}/request`,
          parcel_id: parcel,
          seed: parcel,
          culture: { pack: 'EUR-MED', mode: 'historical_inspired' },
          cadastral: [square(i * 20)],
          buildable: [square(i * 20)],
          accesses: [],
          terrain: { ground_z_m: 0 },
          neighbors: [],
        })),
      };
    throw new Error(`Unexpected native request ${request.kind}`);
  });
  native.plan
    .mockReset()
    .mockImplementation(async (batch: PlacementBatchRequest): Promise<PlacementBatch> => ({
      schema_version: '1',
      generator_version: 'architectural-plans-2',
      buildings: batch.requests.map(request => building(request.parcel_id, batch.settings?.floors ?? request.config?.overrides.floors ?? 1)),
      refusals: [],
      open_spaces: [],
      plan_archives: { 'native-retained-plan': 'exact-retained-native-archive' },
    }));
});
describe('immutable retained native stages', () => {
  it('generates only the edited quarter’s city volumes while keeping the adjoining lot as party-wall context', async () => {
    const { world, settings } = fixture();
    settings.urban!.architecture = 'silhouette';
    const run = native.run.getMockImplementation()!;
    const parcels = ['p0', 'p1'].map((id, block) => ({ id, block, use: 'plot', shape: square(block * 8) }));
    const adjacency = [{ a: 'p0', b: 'p1', sharedLength: 8 }];
    const generated: string[][] = [];
    native.run.mockImplementation(async request => {
      if (request.kind === 'quarters') {
        const layout = (await run(request)).layouts[0];
        return { layouts: [{ ...layout, config: request.layoutConfig, quarters: parcels.map(p => ({ shape: p.shape, phase: 0 })), blocks: parcels.map(p => ({ shape: p.shape, quarter: p.block, kind: 'block' })) }] };
      }
      if (request.kind === 'parcels') return { partitions: [{ key: 'main', parcels, warnings: [] }] };
      if (request.kind === 'programme') return { partitions: [{ key: 'main', parcels, warnings: [], programme: { demands: [], allocations: parcels.map(p => ({ parcelId: p.id, role: 'dwelling' })), adjacency, environment: [], reservations: [] } }] };
      if (request.kind === 'buildingSites') {
        const partition = request.partitions[0] as Partition;
        const ids = partition.programme!.allocations.map(a => a.parcelId);
        expect(partition.parcels.map(p => p.id)).toEqual(['p0', 'p1']);
        expect(partition.programme!.adjacency).toEqual(adjacency);
        generated.push(ids);
        const wealth = request.layouts[0].config.overrides?.quarters?.['1']?.wealth;
        return { placementRequests: (await run(request)).placementRequests.filter((r: PlacementRequest) => ids.includes(r.parcel_id)).map((r: PlacementRequest) => ({ ...r, programme: { wealth } })) };
      }
      return run(request);
    });
    const first = await generateRustTown(world, settings, 'main');
    world.debug = { v2RustCities: { main: freeze(first.snapshot) } };
    settings.urban!.local = { main: { layout: { overrides: { quarters: { '1': { wealth: 0.9 } } } } } };
    const edited = await generateRustTown(world, settings, 'main');
    delete world.debug.v2RustCities;
    const full = await generateRustTown(world, settings, 'main');
    expect(generated).toEqual([['p0', 'p1'], ['p1'], ['p0', 'p1']]);
    expect(edited.snapshot.sites![1]).toEqual(full.snapshot.sites![1]);
    expect(edited.snapshot.scene!.buildings[1]).toEqual(full.snapshot.scene!.buildings[1]);
    expect(edited.snapshot.sites![0]).toBe(first.snapshot.sites![0]);
    expect(edited.snapshot.scene!.buildings[0]).toBe(first.snapshot.scene!.buildings[0]);
  });
  it('rerolls a house on its saved native plan after an engine update and upgrades the plan on a whole-town run', async () => {
    const { world, settings } = fixture();
    settings.urban = { backend: 'native', architecture: 'silhouette' };
    settings.runtime = { backend: 'native', source: 'procedural', compute: 'cpu', engineBuilds: { native: 'first' } };
    const baseRun = native.run.getMockImplementation()!;
    const parcels = ['p0', 'p1'].map((id, block) => ({ id, block, use: 'plot', shape: square(block * 20) }));
    const programme = { demands: [], allocations: parcels.map(p => ({ parcelId: p.id, role: 'dwelling' })), adjacency: [], environment: [], reservations: [] };
    native.run.mockImplementation(async request => {
      if (request.kind === 'quarters') {
        const layout = (await baseRun(request)).layouts[0];
        return { layouts: [{ ...layout, blocks: parcels.map(p => ({ shape: p.shape, quarter: 0, kind: 'block' })) }] };
      }
      if (request.kind === 'parcels' || request.kind === 'programme') return { partitions: [{ key: 'main', parcels, programme, warnings: [] }] };
      if (request.kind === 'buildingSites') {
        const partition = request.partitions[0] as Partition;
        const ids = partition.programme!.allocations.map(a => a.parcelId);
        const all: PlacementRequest[] = (await baseRun(request)).placementRequests;
        return { placementRequests: all.filter(r => ids.includes(r.parcel_id)).map(r => ({ ...r, preview: partition.config?.overrides?.parcels?.[r.parcel_id]?.salt ? [square(1)] : r.cadastral })) };
      }
      return baseRun(request);
    });
    const first = await generateRustTown(world, settings, 'main');
    const saved = JSON.parse(JSON.stringify(first.snapshot)) as typeof first.snapshot;
    world.debug = { v2RustCities: { main: saved } };
    settings.runtime.engineBuilds = { native: 'second' };
    settings.urban.buildings = { 'main/p0/request': { seed: 'house-roll' } };
    native.run.mockClear();
    const edited = await generateRustTown(world, settings, 'main', undefined, { localEdit: 'buildings' });
    expect(native.run.mock.calls.map(([r]) => r.kind)).toEqual(['buildingSites']);
    expect(native.run.mock.calls[0][0].partitions[0].programme.allocations.map((a: { parcelId: string }) => a.parcelId)).toEqual(['p0']);
    expect(edited.snapshot.compositionKey).toBe(saved.compositionKey);
    expect(edited.snapshot.scene!.buildings.find(b => b.parcel_id === 'p0')!.footprint).toEqual([square(1)]);
    expect(edited.snapshot.scene!.buildings.find(b => b.parcel_id === 'p1')).toBe(saved.scene!.buildings[1]);
    world.debug.v2RustCities = { main: edited.snapshot };
    // The ground was sculpted since: the edit still keeps the plan.
    world.stats['v2.waterEditRevision'] = 1;
    settings.urban.buildings = { 'main/p0/request': { seed: 'another-roll' } };
    native.run.mockClear();
    const sculpted = await generateRustTown(world, settings, 'main', undefined, { localEdit: 'buildings' });
    expect(native.run.mock.calls.map(([r]) => r.kind)).not.toContain('quarters');
    expect(sculpted.snapshot.compositionKey).toBe(saved.compositionKey);
    world.debug.v2RustCities = { main: sculpted.snapshot };
    native.run.mockClear();
    const full = await generateRustTown(world, settings, 'main');
    expect(full.snapshot.compositionKey).not.toBe(saved.compositionKey);
    expect(native.run.mock.calls.map(([r]) => r.kind)).toContain('quarters');
  });
  it('changes one house culture without planning its neighbours again', async () => {
    const run = native.run.getMockImplementation()!;
    native.run.mockImplementation(async request => {
      const response = await run(request);
      if (request.kind === 'buildingSites' && request.architectureCulture) {
        const specific = JSON.parse(request.architectureCulture).houses?.buildings ?? {};
        for (const site of response.placementRequests) if (specific[site.id]) site.culture = { ...site.culture, culture: specific[site.id].styles[0].culture, pack: 'AF-MAG' };
      }
      return response;
    });
    const { world, settings } = fixture(),
      first = await generateRustTown(world, settings, 'main');
    world.debug = { v2RustCities: { main: freeze(first.snapshot) } };
    settings.urban!.buildings = { 'main/p0/request': { culture: 'medina' } };
    native.run.mockClear();
    native.plan.mockClear();
    const edited = await generateRustTown(world, settings, 'main');
    expect(native.plan.mock.calls.flatMap(([batch]) => batch.requests.map((request: PlacementRequest) => request.id))).toEqual(['p0/request']);
    // reconcileBuiltCapacity (urbanCapacityDelta.ts, cde3756ce) reuses the reconciled partitions when no capacity fact (function, area, units) changed.
    expect(native.run.mock.calls.map(([request]) => request.kind)).toEqual(['buildingSites']);
    expect(edited.stats['v2.builtCapacityMode:main']).toMatch(/^reused:/);
    expect(edited.snapshot.scene!.buildings.find(b => b.parcel_id === 'p1')).toBe(first.snapshot.scene!.buildings.find(b => b.parcel_id === 'p1'));
  });
  it('replans only the changed house and retains the previous scene when its roof is refused', async () => {
    const { world, settings } = fixture();
    settings.urban!.buildings = { 'main/p0/request': { seed: 'a' }, 'main/p1/request': { seed: 'b' } };
    const first = await generateRustTown(world, settings, 'main');
    world.debug = { v2RustCities: { main: freeze(first.snapshot) } };
    native.plan.mockClear();
    native.run.mockClear();
    settings.urban!.buildings['main/p0/request'] = { seed: 'a', overrides: { roof: 'RF-HIP' } as never };
    const edited = await generateRustTown(world, settings, 'main');
    expect(native.plan).toHaveBeenCalledTimes(1);
    expect(native.plan.mock.calls[0][0].requests.map((r: PlacementRequest) => r.id)).toEqual(['p0/request']);
    // reconcileBuiltCapacity (urbanCapacityDelta.ts, cde3756ce) reuses the reconciled partitions when no capacity fact (function, area, units) changed.
    expect(native.run.mock.calls.map(([r]) => r.kind)).toEqual([]);
    expect(edited.stats['v2.builtCapacityMode:main']).toMatch(/^reused:/);
    world.debug = { v2RustCities: { main: freeze(edited.snapshot) } };
    const source = JSON.stringify(edited.snapshot);
    settings.urban!.buildings['main/p0/request'] = { overrides: { roof: 'RF-INVALID' } as never };
    native.plan.mockResolvedValue({ schema_version: '1', generator_version: 'architectural-plans-2', buildings: [], refusals: [{ id: 'p0/request', parcel_id: 'p0', code: 'invalid_roof', message: 'Roof unavailable.' }], open_spaces: [] });
    await expect(generateRustTown(world, settings, 'main')).rejects.toThrow('invalid_roof: Roof unavailable.');
    expect(JSON.stringify(edited.snapshot)).toBe(source);
  });
  it('changes a quarter house parameter without rerunning streets, parcels or programme', async () => {
    const { world, settings } = fixture(),
      first = await generateRustTown(world, settings, 'main');
    world.debug = { v2RustCities: { main: freeze(first.snapshot) } };
    settings.urban!.local = { main: { layout: { overrides: { quarters: { '0': { houseConfig: { overrides: { floors: 3 } as never } } } } } } };
    native.run.mockClear();
    native.plan.mockClear();
    const edited = await generateRustTown(world, settings, 'main');
    // reconcileBuiltCapacity (urbanCapacityDelta.ts, cde3756ce) reuses the reconciled partitions when no capacity fact (function, area, units) changed.
    expect(native.run.mock.calls.map(([r]) => r.kind)).toEqual([]);
    expect(edited.stats['v2.builtCapacityMode:main']).toMatch(/^reused:/);
    expect(native.plan.mock.calls[0][0].requests.map((r: PlacementRequest) => r.parcel_id)).toEqual(['p0']);
    expect(edited.snapshot.scene!.buildings.find(b => b.parcel_id === 'p0')!.volumes[0].levels).toHaveLength(3);
  });
  it('shows the chosen city stage as layers without discarding native downstream products', async () => {
    const { world, settings } = fixture(),
      first = await generateRustTown(world, settings, 'main');
    const layout = first.snapshot.layouts[0];
    layout.streets = [0, 2].map(rank => ({
      rank,
      role: 'street',
      path: [
        { x: 1, y: 1 },
        { x: 7, y: 7 },
      ],
      widths: [3, 3],
    }));
    layout.blocks = [{ shape: square(), quarter: 0, kind: 'block', zone: 'core', axis: { x: 1, y: 0 } }];
    world.debug = { v2RustCities: { main: freeze(first.snapshot) } };
    world.settlements![0].main = true;
    const source = structuredClone(world);
    const composition = showCityStageOutput(world, 'city-composition', ['main']);
    const streets = showCityStageOutput(world, 'city-roads', ['main']);
    const blocks = showCityStageOutput(world, 'city-quarters', ['main']);
    expect(composition.urban!.streets).toHaveLength(1);
    expect(composition.urban!.blocks).toHaveLength(0);
    expect(streets.urban!.streets).toHaveLength(2);
    expect(streets.urban!.blocks).toHaveLength(0);
    expect(blocks.urban!.blocks).toHaveLength(1);
    expect(nativeCitiesOf(composition)[0].layouts[0].blocks).toHaveLength(0);
    expect(nativeCitiesOf(composition)[0].layouts[0].streets).toHaveLength(1);
    expect(nativeCitiesOf(streets)[0].partitions).toBeUndefined();
    expect(nativeCitiesOf(blocks)[0].layouts[0].blocks).toHaveLength(1);
    expect(nativeCityRecords(composition)!.main.scene).toBe(first.snapshot.scene);
    expect(first.snapshot.scene!.buildings).toHaveLength(2);
    expect(world).toEqual(source);
  });
  it('rerolls internal streets with native quarter salts while retaining the exact composition snapshot and seed', async () => {
    const { world, settings } = fixture(),
      first = await generateRustTown(world, settings, 'main');
    world.debug = { v2RustCities: { main: freeze(first.snapshot) } };
    native.run.mockClear();
    settings.urban!.local = { main: { seeds: { streets: 'streets-only' } } };
    const next = await generateRustTown(world, settings, 'main');
    expect(next.snapshot.compositionLayouts).toBe(first.snapshot.compositionLayouts);
    expect(next.snapshot.compositionKey).toBe(first.snapshot.compositionKey);
    expect(next.snapshot.layoutKey).not.toBe(first.snapshot.layoutKey);
    const redraw = native.run.mock.calls[0][0];
    expect(redraw.kind).toBe('quarters');
    expect(redraw.seed).toBe(settings.options.seed);
    expect(redraw.layoutConfig.overrides.quarters['0'].salt).toBeGreaterThan(0);
    expect(native.run.mock.calls.filter(([r]) => r.kind === 'quarters')).toHaveLength(1);
  });
  it.each(['parcels', 'programme', 'buildings', 'houses'] as const)('rerolls %s without touching earlier retained stages', async stage => {
    const { world, settings } = fixture(),
      first = await generateRustTown(world, settings, 'main');
    world.debug = { v2RustCities: { main: freeze(first.snapshot) } };
    native.run.mockClear();
    native.plan.mockClear();
    settings.urban!.local = { main: { seeds: { [stage]: `${stage}-only` } } };
    const next = await generateRustTown(world, settings, 'main');
    expect(next.snapshot.layouts).toBe(first.snapshot.layouts);
    const kinds = native.run.mock.calls.map(([r]) => r.kind);
    expect(kinds).not.toContain('quarters');
    if (stage !== 'parcels') {
      expect(kinds).not.toContain('parcels');
      expect(next.snapshot.cadastralPartitions).toBe(first.snapshot.cadastralPartitions);
    }
    if (stage === 'buildings' || stage === 'houses') {
      expect(kinds).not.toContain('programme');
      expect(next.snapshot.programmePartitions).toBe(first.snapshot.programmePartitions);
    }
    if (stage === 'houses') {
      expect(kinds).not.toContain('buildingSites');
      expect(next.snapshot.requests).toBe(first.snapshot.requests);
      expect(native.plan.mock.calls[0][0].requests.every((r: PlacementRequest) => r.seed.startsWith('houses-only/'))).toBe(true);
    } else expect(native.run.mock.calls.find(([r]) => r.kind === (stage === 'buildings' ? 'buildingSites' : stage))![0].seed).toBe(`${stage}-only`);
  });
  it('restarts the native urban chain with the city seed and reuses the exact regional inputs', async () => {
    const { world, settings } = fixture();
    world.roads = [
      {
        path: [
          { x: 0, y: 50 },
          { x: 100, y: 50 },
        ],
        width: 4,
        kind: 'major',
      },
    ];
    const original = structuredClone(world),
      first = await generateRustTown(world, settings, 'main');
    world.debug = { v2RustCities: { main: freeze(first.snapshot) } };
    native.run.mockClear();
    native.plan.mockClear();
    settings.urban!.local = { main: { seed: 'try-another-street-layout' } };
    const next = await generateRustTown(world, settings, 'main');
    expect(next.snapshot.layoutKey).not.toBe(first.snapshot.layoutKey);
    expect(native.run.mock.calls.map(([request]) => request.kind)).toEqual(['quarters', 'parcels', 'programme', 'buildingSites', 'builtCapacity']);
    expect(native.run.mock.calls.every(([request]) => request.seed === 'try-another-street-layout')).toBe(true);
    const request = native.run.mock.calls[0][0];
    expect(request.roads[0].path).toEqual(original.roads![0].path);
    expect(request.sites[0].center).toEqual(original.settlements![0].center);
    expect(world.terrain).toEqual(original.terrain);
    expect(world.roads).toEqual(original.roads);
    world.debug.v2RustCities = { main: freeze(next.snapshot) };
    const calls = native.run.mock.calls.length;
    const again = await generateRustTown(world, settings, 'main');
    expect(again.snapshot.layouts).toBe(next.snapshot.layouts);
    expect(native.run).toHaveBeenCalledTimes(calls);
  });
  it('uses the new urban radius for a farmstead promoted locally to a town', async () => {
    const { world, settings } = fixture();
    const place = { ...world.settlements![0], key: 'farmstead-0', cls: 'farmstead' as const, detail: 'farmstead' as const, radius: 45, population: 10, culture: 'newar', fixed: true };
    world.settlements!.push(place);
    world.stats['v2.population:farmstead-0'] = 10;
    settings.local['farmstead-0'] = { population: 1500, culture: 'rynek-town' };

    await generateRustTown(world, settings, place.key, undefined, 'layout');

    const request = native.run.mock.calls[0][0];
    expect(request.kind).toBe('quarters');
    expect(request.sites).toMatchObject([{ key: place.key, population: 1500, culture: 'rynek-town', center: place.center }]);
    expect(request.layoutConfig.fixedSites).toEqual([place.key]);
    const radius = request.sites[0].radius;
    expect(radius).toBeCloseTo(354.718, 2);
    expect(townSeats(world, settings)[1]).toMatchObject({ population: 1500, radius, footprint: radius });
    expect(place.radius).toBe(45);

    // The published town population can change while its regional radius and population stay retained.
    place.population = 1500;
    expect(townSeats(world, settings)[1].radius).toBe(radius);
  });
  it('retains heavy scene/geometry/archives by identity on a cache hit without mutating the previous snapshot', async () => {
    const { world, settings } = fixture(),
      first = await generateRustTown(world, settings, 'main');
    const previous = freeze(first.snapshot),
      bytes = JSON.stringify(previous);
    world.debug = { v2RustCities: { main: previous } };
    const calls = native.run.mock.calls.length,
      plans = native.plan.mock.calls.length;
    const hit = await generateRustTown(world, settings, 'main');
    expect(hit.snapshot).not.toBe(previous);
    expect(hit.snapshot.scene).toBe(previous.scene);
    expect(hit.snapshot.layouts).toBe(previous.layouts);
    expect(hit.snapshot.partitions).toBe(previous.partitions);
    expect(hit.snapshot.requests).toBe(previous.requests);
    expect(hit.snapshot.lastBuildingRequests).toBe(0);
    expect(JSON.stringify(previous)).toBe(bytes);
    expect(native.run).toHaveBeenCalledTimes(calls);
    expect(native.plan).toHaveBeenCalledTimes(plans);
  });
  it('edits one house with copy-on-write baseline bookkeeping and leaves frozen neighbours and earlier stages exact', async () => {
    const { world, settings } = fixture(),
      first = await generateRustTown(world, settings, 'main');
    const previous = freeze(first.snapshot),
      bytes = JSON.stringify(previous);
    world.debug = { v2RustCities: { main: previous } };
    settings.urban!.buildings = { 'main/p0/request': { overrides: { floors: 2 } } as never };
    const next = await generateRustTown(world, settings, 'main');
    expect(next.snapshot.layouts).toBe(previous.layouts);
    expect(next.snapshot.requests).toBe(previous.requests);
    expect(next.snapshot.houseBaseline!.originals).not.toBe(previous.houseBaseline!.originals);
    expect(next.snapshot.scene!.buildings.find(b => b.parcel_id === 'p1')).toBe(previous.scene!.buildings.find(b => b.parcel_id === 'p1'));
    expect(next.snapshot.scene!.buildings.find(b => b.parcel_id === 'p0')!.volumes[0].levels).toHaveLength(2);
    expect(next.snapshot.lastBuildingRequests).toBe(1);
    expect(JSON.stringify(previous)).toBe(bytes);
    expect(next.snapshot.partitions![0].parcels).toBe(previous.partitions![0].parcels);
  });
  it('recovers only the selected detailed house input after reopening and can reset the edit', async () => {
    const { world, settings } = fixture();
    const run = native.run.getMockImplementation()!;
    const parcels = ['p0', 'p1'].map((id, block) => ({ id, block, use: 'plot', shape: square(block * 20) }));
    const programme = { demands: [], allocations: parcels.map(p => ({ parcelId: p.id, role: 'dwelling' })), adjacency: [], environment: [], reservations: [] };
    const recovered: string[][] = [];
    native.run.mockImplementation(async request => {
      if (request.kind === 'quarters') {
        const layout = (await run(request)).layouts[0];
        return { layouts: [{ ...layout, blocks: parcels.map(p => ({ shape: p.shape, quarter: 0, kind: 'block' })) }] };
      }
      if (request.kind === 'parcels' || request.kind === 'programme' || request.kind === 'builtCapacity') return { partitions: [{ key: 'main', parcels, programme, warnings: [] }] };
      if (request.kind === 'buildingSites') {
        const ids = (request.partitions[0] as Partition).programme!.allocations.map(a => a.parcelId);
        recovered.push(ids);
        const all: PlacementRequest[] = (await run(request)).placementRequests;
        return { placementRequests: all.filter(r => ids.includes(r.parcel_id)) };
      }
      return run(request);
    });
    const first = await generateRustTown(world, settings, 'main');
    const cold = (snapshot: typeof first.snapshot) => {
      const saved = JSON.parse(JSON.stringify(snapshot)) as typeof snapshot;
      delete saved.requests;
      delete saved.siteQuery;
      delete saved.houseBaseline;
      world.debug = { v2RustCities: { main: saved } };
      return saved;
    };
    const saved = cold(first.snapshot);
    native.plan.mockClear();
    settings.urban!.buildings = { 'main/p0/request': { overrides: { floors: 2 } } as never };
    const edited = await generateRustTown(world, settings, 'main', undefined, { localEdit: 'buildings' });
    expect(edited.snapshot.scene!.buildings[0].volumes[0].levels).toHaveLength(2);
    expect(edited.snapshot.scene!.buildings[1]).toBe(saved.scene!.buildings[1]);
    expect(edited.snapshot.requests).toBeUndefined();
    const reopened = cold(edited.snapshot);
    delete settings.urban!.buildings;
    const reset = await generateRustTown(world, settings, 'main', undefined, { localEdit: 'buildings' });
    expect(reset.snapshot.scene!.buildings[0]).toEqual(first.snapshot.scene!.buildings[0]);
    expect(reset.snapshot.scene!.buildings[1]).toBe(reopened.scene!.buildings[1]);
    expect(recovered).toEqual([['p0', 'p1'], ['p0'], ['p0']]);
    expect(native.plan.mock.calls.map(([batch]) => batch.requests.map((r: PlacementRequest) => r.id))).toEqual([['p0/request'], ['p0/request']]);
  });
  it('hides downstream display at an earlier stop and preserves retained products; failures cannot mutate the previous snapshot', async () => {
    const { world, settings } = fixture(),
      first = await generateRustTown(world, settings, 'main');
    const previous = freeze(first.snapshot),
      bytes = JSON.stringify(previous);
    world.debug = { v2RustCities: { main: previous } };
    const stopped = await generateRustTown(world, settings, 'main', undefined, 'layout');
    expect(stopped.urban.buildings).toHaveLength(0);
    expect(stopped.snapshot.scene).toBe(previous.scene);
    expect(previous.stage).toBe('buildings');
    // A refused stage is retried once with the uploaded geometry; both attempts are refused here.
    settings.urban!.parcels = { density: 0.7 };
    native.run.mockResolvedValueOnce({ error: 'Native stage refused' }).mockResolvedValueOnce({ error: 'Native stage refused' });
    await expect(generateRustTown(world, settings, 'main')).rejects.toThrow('Native stage refused');
    expect(JSON.stringify(previous)).toBe(bytes);
  });
  it('shares exact physical rasters across copied river-name headers and invalidates for changed physical input', () => {
    const { world } = fixture(),
      first = rustSettlementRaster(world);
    expect(rustSettlementRaster({ ...world, terrain: { ...world.terrain, rivers: [...world.terrain.rivers] } })).toBe(first);
    const sea = { ...world, terrain: { ...world.terrain, water: new Uint8Array([1, 0, 0, 0]), seaLevel: 6 } };
    const changed = rustSettlementRaster(sea);
    expect(changed).not.toBe(first);
    expect(changed.waterLevel[0]).toBe(6);
    const source = new Float32Array(16).fill(23);
    const physical = { ...world, terrain: { ...world.terrain, v2NativeTerrain: { physical: { n: 4, height: source } } } } as unknown as World;
    const finer = rustSettlementRaster(physical);
    expect(finer.physical).toEqual({ n: 4, height: source });
    expect(finer.n).toBe(2);
    expect(finer.water.length).toBe(4);
    expect(rustSettlementRaster(physical)).toBe(finer);
    expect(() => assertUrbanPhysicalCapability(physical, 'typescript')).toThrow('physical terrain heights');
    expect(() => assertUrbanPhysicalCapability(physical, 'rust')).not.toThrow();
    const sameN = { ...world, terrain: { ...world.terrain, v2NativeTerrain: { physical: { n: 2, height: new Float32Array([1, 2, 3, 4]) } } } } as unknown as World;
    expect(rustSettlementRaster(sameN).physical?.height[3]).toBe(4);
    expect(() => assertUrbanPhysicalCapability(sameN, 'typescript')).toThrow('physical terrain heights');
    const controls = new Float32Array(16).fill(44);
    const spline = { ...world, terrain: { ...world.terrain, v2NativeTerrain: { physical: { n: 4, height: source }, field: { n: 4, data: controls, exact: true, floor: 0.3 } } } } as unknown as World;
    expect(rustSettlementRaster(spline).physical).toEqual({ n: 4, height: controls, interpolation: 'bspline', floor: 0.3 });
  });
  it('caps a large Rust town planning grid at 1024 while retaining finer physical metres', () => {
    const { world } = fixture();
    const physical = new Float32Array(1025 * 1025).fill(10);
    const wide = {
      ...world,
      mapSize: 200_000,
      terrain: { ...world.terrain, height: { w: 2, h: 2, cell: 100_000, data: world.terrain.height.data }, v2NativeTerrain: { width: 200_000, resolution: 2, height: world.terrain.height.data, caveMask: new Uint8Array(), physical: { n: 1025, height: physical } } },
    } as unknown as World;
    const raster = rustSettlementRaster(wide);
    expect(raster.n).toBe(1024);
    expect(raster.height.length).toBe(1024 ** 2);
    expect(raster.physical?.height).toBe(physical);
    const smallSource = new Float32Array(64 * 64).fill(10);
    const small = { ...wide, terrain: { ...wide.terrain, v2NativeTerrain: { width: 200_000, resolution: 2, height: world.terrain.height.data, caveMask: new Uint8Array(), physical: { n: 64, height: smallSource } } } } as unknown as World;
    const bounded = rustSettlementRaster(small);
    expect(bounded.n).toBe(64);
    expect(bounded.height.length).toBe(bounded.n ** 2);
    expect(bounded.water.length).toBe(bounded.n ** 2);
  });
  it('sends built capacity a scene whose deficit open spaces carry their actual Core declaration', async () => {
    // Real native roman04 rows: two non-market parcels whose Core request is an
    // open_space deficit declaration and whose Houses outcome is an open space.
    const { partitions, requests, scene } = JSON.parse(JSON.stringify(deficitFixture)) as { partitions: Partition[]; requests: PlacementRequest[]; scene: PlacementBatch };
    const run = native.run.getMockImplementation()!;
    native.run.mockImplementation(async request => {
      if (request.kind === 'parcels') return { partitions };
      if (request.kind === 'programme') return { partitions: request.partitions };
      if (request.kind === 'buildingSites') return { placementRequests: requests };
      if (request.kind === 'builtCapacity') {
        // Mirror of the Rust reconcile_built rule (programme.rs): an open space
        // on a non market/common allocation must carry its architectural deficit.
        const applied = new Map(request.partitions.flatMap((p: Partition) => p.programme!.allocations.map(a => [a.parcelId, a])));
        for (const space of (request.scene as PlacementBatch).open_spaces) {
          const allocation = applied.get(space.parcel_id) as { function: string } | undefined;
          if (allocation && !['market', 'common'].includes(allocation.function) && !space.deficit) return { error: 'Open space does not match an applied open function' };
        }
      }
      return run(request);
    });
    native.plan.mockImplementation(async () => structuredClone(scene));
    const { world, settings } = fixture(),
      town = await generateRustTown(world, settings, 'main');
    const sent = native.run.mock.calls.map(call => call[0]).find(request => request.kind === 'builtCapacity')!;
    expect(sent.scene).toBe(town.snapshot.scene);
    expect(town.snapshot.scene!.open_spaces.map(space => space.deficit?.request_id)).toEqual(scene.open_spaces.map(space => space.id));
  });
  it('materialises packed parcel, programme and built-capacity replies exactly like plain ones', async () => {
    const plain = fixture(),
      reference = await generateRustTown(plain.world, plain.settings, 'main');
    const run = native.run.getMockImplementation()!,
      packs: ArrayBuffer[] = [];
    native.run.mockImplementation(async request => {
      const { partitions, ...reply } = await run(request);
      if (!partitions) return reply;
      const buffer = pack.encode(partitions);
      packs.push(buffer);
      return { ...reply, partitionsPack: buffer };
    });
    const { world, settings } = fixture(),
      town = await generateRustTown(world, settings, 'main');
    expect(packs).toHaveLength(3);
    expect(town.snapshot.cadastralPartitions).toBe(pack.partitionsFromPack(packs[0]));
    expect(town.snapshot.programmePartitions).toBe(pack.partitionsFromPack(packs[1]));
    expect(town.snapshot.partitions).toEqual(reference.snapshot.partitions);
    expect(town.urban).toEqual(reference.urban);
    world.debug = { v2RustCities: { main: freeze(town.snapshot) } };
    const calls = native.run.mock.calls.length,
      hit = await generateRustTown(world, settings, 'main');
    expect(native.run).toHaveBeenCalledTimes(calls);
    expect(hit.snapshot.programmePartitions).toBe(town.snapshot.programmePartitions);
    expect(hit.snapshot.cadastralPartitions).toBe(town.snapshot.cadastralPartitions);
  });
  it('takes the uses the lot cutting allocated, and asks for them again when only the programme changes', async () => {
    const plain = fixture(),
      reference = await generateRustTown(plain.world, plain.settings, 'main');
    const run = native.run.getMockImplementation()!;
    // The browser engine: its cut lots carry the programme.
    native.run.mockImplementation(async request => (request.kind === 'parcels' ? { ...(await run(request)), partitions: reference.snapshot.programmePartitions } : run(request)));
    native.run.mockClear();
    const { world, settings } = fixture(),
      town = await generateRustTown(world, settings, 'main');
    expect(native.run.mock.calls.map(call => call[0].kind)).not.toContain('programme');
    expect(town.snapshot.programmePartitions).toBe(town.snapshot.cadastralPartitions);
    expect(town.urban).toEqual(reference.urban);
    world.debug = { v2RustCities: { main: town.snapshot } };
    settings.urban!.local ??= {};
    settings.urban!.local.main = { ...settings.urban!.local.main, seeds: { ...settings.urban!.local.main?.seeds, programme: 'other' } };
    native.run.mockClear();
    await generateRustTown(world, settings, 'main');
    expect(native.run.mock.calls.map(call => call[0].kind)).toContain('programme');
  });
  it('gives one lot another use within the cut of its whole town', async () => {
    const { world, settings } = fixture(),
      run = native.run.getMockImplementation()!;
    native.run.mockImplementation(async request => {
      if (request.kind === 'quarters') {
        const layout = (await run(request)).layouts[0];
        return { layouts: [{ ...layout, config: request.layoutConfig, blocks: [0, 1].map(i => ({ shape: square(i * 20), quarter: 0, kind: 'block' })) }] };
      }
      if (request.kind === 'parcels') return { partitions: [{ key: 'main', parcels: ['p0', 'p1'].map((id, block) => ({ id, block, use: 'plot', shape: square(block * 20) })), warnings: [] }] };
      return run(request);
    });
    const town = await generateRustTown(world, settings, 'main', undefined, 'programme');
    world.debug = { v2RustCities: { main: town.snapshot } };
    settings.urban!.local = { ...settings.urban!.local, main: { ...settings.urban!.local?.main, parcels: { overrides: { parcels: { p0: { role: 'defence.tower' } } } } } };
    native.run.mockClear();
    await generateRustTown(world, settings, 'main', undefined, 'programme');
    // A block cut alone, with the people of its share of the town, gave a small town other lots: the edited one was gone.
    const cut = native.run.mock.calls.map(call => call[0]).filter(request => request.kind === 'parcels');
    expect(cut).toHaveLength(1);
    expect(cut[0].layouts![0].blocks).toHaveLength(2);
  });
  it('sends the neighbours only when there are some, and regenerates a town only when their claims change', async () => {
    const plain = fixture(),
      alone = await generateRustTown(plain.world, plain.settings, 'main');
    expect(native.run.mock.calls.find(call => call[0].kind === 'quarters')![0].sites[0]).not.toHaveProperty('neighbours');
    const claim = { key: 'big', land: [square(30)], streets: [] },
      { world, settings } = fixture();
    native.run.mockClear();
    const first = await generateRustTown(world, settings, 'main', undefined, undefined, undefined, [claim]);
    expect(native.run.mock.calls.find(call => call[0].kind === 'quarters')![0].sites[0].neighbours).toEqual([claim]);
    expect(first.snapshot.layoutKey).not.toBe(alone.snapshot.layoutKey);
    world.debug = { v2RustCities: { main: first.snapshot } };
    const calls = native.run.mock.calls.length,
      same = await generateRustTown(world, settings, 'main', undefined, undefined, undefined, [structuredClone(claim)]);
    expect(native.run).toHaveBeenCalledTimes(calls);
    expect(same.snapshot.layoutKey).toBe(first.snapshot.layoutKey);
    await generateRustTown(world, settings, 'main', undefined, undefined, undefined, [{ ...claim, land: [square(31)] }]);
    expect(native.run.mock.calls.slice(calls).some(call => call[0].kind === 'quarters')).toBe(true);
  });
  it('does not alias editable input patches into retained house provenance', async () => {
    const { world, settings } = fixture();
    settings.urban!.buildings = { 'main/p0/request': { overrides: { floors: 2 } } as never };
    const first = await generateRustTown(world, settings, 'main'),
      previous = freeze(first.snapshot),
      bytes = JSON.stringify(previous);
    settings.urban!.buildings!['main/p0/request'].overrides!.floors = 3;
    expect(previous.houseOverrides!['p0/request'].overrides!.floors).toBe(2);
    world.debug = { v2RustCities: { main: previous } };
    const next = await generateRustTown(world, settings, 'main');
    expect(next.snapshot.scene!.buildings.find(b => b.parcel_id === 'p0')!.volumes[0].levels).toHaveLength(3);
    expect(JSON.stringify(previous)).toBe(bytes);
  });
});
