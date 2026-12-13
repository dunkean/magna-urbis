import { describe, expect, it } from 'vitest';
import type { Partition } from '../../rust/bridge/urban';
import { achievedPopulation, capacitySubset, changedCapacityParcels, capacityFacts, reconcileBuiltCapacity, type CapacityScene } from '../src/v2/urbanCapacityDelta';

type Square = { outer: { x: number; y: number }[]; holes: { x: number; y: number }[][] };
const square = (x: number, side: number): Square => ({ outer: [{ x, y: 0 }, { x: x + side, y: 0 }, { x: x + side, y: side }, { x, y: side }], holes: [] });
const area = (shape: Square): number => Math.abs(shape.outer.reduce((n, p, i) => n + p.x * shape.outer[(i + 1) % shape.outer.length].y - shape.outer[(i + 1) % shape.outer.length].x * p.y, 0)) / 2;
const PREFIXES = ['Building refusal: ', 'Architectural deficit: '];

/** TS mirror of Rust `reconcile_built` for buildings, refusals and intended open ground (the parts this test drives). */
function reconcile(partitions: Partition[], scene: CapacityScene): Partition[] {
  const buildings = new Map(scene.buildings.map(b => [b.parcel_id, b])),
    refusals = new Map(scene.refusals.map(r => [r.parcel_id, r])),
    open = new Map(scene.open_spaces.map(s => [s.parcel_id, s]));
  return partitions.map(partition => {
    const programme = partition.programme!;
    const demands = programme.demands.map(d => ({ ...d, builtCapacity: 0, openCapacity: 0, reasons: (d.reasons ?? []).filter(r => !PREFIXES.some(p => r.startsWith(p))) }));
    for (const allocation of programme.allocations) {
      const demand = demands.find(d => d.id === allocation.demandId)!;
      const building = buildings.get(allocation.parcelId);
      if (building) demand.builtCapacity += demand.unit === 'domesticUnits' ? building.domestic_units : building.useful_area_m2;
      const space = open.get(allocation.parcelId);
      if (space && ['market', 'common'].includes(allocation.function)) demand.openCapacity += (space.surface as unknown as Square[]).reduce((n, s) => n + area(s), 0);
      const refusal = refusals.get(allocation.parcelId);
      if (refusal) demand.reasons.push(`Building refusal: ${refusal.message}`);
    }
    for (const d of demands) d.deficit = Math.max(0, d.requested - d.builtCapacity - d.openCapacity);
    return { ...partition, programme: { ...programme, demands } };
  });
}

const HOMES = 10;
/** `population` sets Rust's achieved-population report: a change of it sends the complete call. */
function town(population = 100): { partitions: Partition[]; scene: CapacityScene } {
  const ids = Array.from({ length: HOMES + 2 }, (_, i) => `p${i}`);
  const partitions = [
    {
      key: 'layout-a',
      warnings: ['kept warning'],
      parcels: ids.map((id, i) => ({ id, block: 0, shape: square(i * 10, 10) })),
      programme: {
        population,
        demands: [
          { id: 'homes', function: 'domestic', unit: 'domesticUnits', requested: HOMES + 1, builtCapacity: 0, openCapacity: 0, deficit: HOMES + 1, reasons: ['original request'] },
          { id: 'market', function: 'market', unit: 'usefulAreaM2', requested: 50, builtCapacity: 0, openCapacity: 0, deficit: 50, reasons: [] },
        ],
        allocations: ids.map((id, i) => ({ parcelId: id, demandId: i === HOMES + 1 ? 'market' : 'homes', function: i === HOMES + 1 ? 'market' : 'domestic' })),
        adjacency: [],
        warnings: [],
      },
    },
  ] as unknown as Partition[];
  const scene = {
    buildings: ids.slice(0, HOMES).map(id => ({ parcel_id: id, function: 'domestic', useful_area_m2: 60, domestic_units: 1, roof: 'gable' })),
    refusals: [{ parcel_id: `p${HOMES}`, message: 'Too steep.' }],
    open_spaces: [{ parcel_id: `p${HOMES + 1}`, surface: [square((HOMES + 1) * 10 + 1, 5)] }],
  } as unknown as CapacityScene;
  return { partitions, scene };
}
function recorder() {
  const calls: { partitions: Partition[]; scene: CapacityScene }[] = [];
  const run = async (partitions: Partition[], scene: CapacityScene | undefined): Promise<Partition[]> => {
    calls.push({ partitions, scene: scene! });
    return reconcile(structuredClone(partitions), scene!);
  };
  return { calls, run };
}
const withBuilding = (scene: CapacityScene, id: string, patch: Record<string, unknown>): CapacityScene => ({ ...scene, buildings: scene.buildings.map(b => (b.parcel_id === id ? { ...b, ...patch } : b)) }) as unknown as CapacityScene;
const demands = (partitions: Partition[]) => partitions[0].programme!.demands.map(d => ({ ...d, reasons: [...(d.reasons ?? [])].sort() }));

describe('targeted built-capacity reconciliation', () => {
  it('reuses the reconciled partitions when only style fields changed (no Rust call)', async () => {
    const { partitions, scene } = town(),
      { calls, run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    expect(first.mode).toBe('full');
    const restyled = { ...scene, buildings: scene.buildings.map(b => ({ ...b, roof: 'hip', volumes: [] })) } as CapacityScene;
    const second = await reconcileBuiltCapacity(first.partitions, restyled, run);
    expect(second).toMatchObject({ mode: 'reused', parcels: 0 });
    expect(second.partitions).toBe(first.partitions);
    expect(calls).toHaveLength(1);
  });

  it('reconciles one changed house alone and matches the complete reconciliation', async () => {
    // Population 5: 10 → 10.5 units of 11 keeps the achieved population at 4 (no Rust-worded shortfall change).
    const { partitions, scene } = town(5),
      { calls, run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    const edited = withBuilding(scene, 'p3', { domestic_units: 1.5, useful_area_m2: 90 });
    calls.length = 0;
    const second = await reconcileBuiltCapacity(first.partitions, edited, run);
    expect(second).toMatchObject({ mode: 'delta', parcels: 1 });
    // Two partial calls (old and new facts), each with the edited lot only.
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.partitions[0].programme!.allocations.map(a => a.parcelId)).toEqual(['p3']);
      expect(call.partitions[0].parcels.map(p => p.id)).toEqual(['p3']);
      expect(call.scene.buildings.map(b => b.parcel_id)).toEqual(['p3']);
    }
    expect(calls[0].scene.buildings[0].domestic_units).toBe(1);
    expect(calls[1].scene.buildings[0].domestic_units).toBe(1.5);
    const expected = reconcile(partitions, edited);
    expect(demands(second.partitions)).toEqual(demands(expected));
    expect(second.partitions[0].programme!.demands[0]).toMatchObject({ builtCapacity: HOMES + 0.5, deficit: 0.5 });
    // Authoritative parcels and warnings are kept; the market's open ground is untouched.
    expect(second.partitions[0].parcels).toBe(partitions[0].parcels);
    expect(second.partitions[0].warnings).toEqual(['kept warning']);
    expect(second.partitions[0].programme!.demands[1]).toBe(first.partitions[0].programme!.demands[1]);
  });

  it('moves refusal reasons when a refused lot becomes a house', async () => {
    // Population 0: no achieved-population report to change.
    const { partitions, scene } = town(0),
      { run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    const built = { ...scene, refusals: [], buildings: [...scene.buildings, { ...scene.buildings[0], parcel_id: `p${HOMES}` }] } as CapacityScene;
    const second = await reconcileBuiltCapacity(first.partitions, built, run);
    expect(second.mode).toBe('delta');
    expect(demands(second.partitions)).toEqual(demands(reconcile(partitions, built)));
    expect(second.partitions[0].programme!.demands[0].reasons).toEqual(['original request']);
  });

  it('runs the complete call when the population shortfall changes, many lots change, or the basis is unknown', async () => {
    const { partitions, scene } = town(),
      { calls, run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    // One unit lost: achieved population 90 → 81, a Rust-worded warning: complete call.
    const lost = withBuilding(scene, 'p2', { domestic_units: 0 });
    calls.length = 0;
    const shortfall = await reconcileBuiltCapacity(first.partitions, lost, run);
    expect(shortfall.mode).toBe('full');
    expect(calls.at(-1)!.partitions).toBe(first.partitions);
    expect(demands(shortfall.partitions)).toEqual(demands(reconcile(partitions, lost)));
    // Most lots changed: complete call.
    const many = { ...scene, buildings: scene.buildings.map(b => ({ ...b, useful_area_m2: 61 })) } as CapacityScene;
    expect((await reconcileBuiltCapacity(shortfall.partitions, many, run)).mode).toBe('full');
    // A cloned partition array (another realm) has no basis: complete call.
    expect((await reconcileBuiltCapacity(structuredClone(first.partitions), withBuilding(scene, 'p1', { useful_area_m2: 70 }), run)).mode).toBe('full');
  });

  it('lets Rust refuse a scene with two outcomes for one lot', async () => {
    const { partitions, scene } = town(),
      { calls, run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    const duplicate = { ...scene, refusals: [...scene.refusals, { parcel_id: 'p0', message: 'dup' }] } as CapacityScene;
    expect(capacityFacts(duplicate)).toBeUndefined();
    calls.length = 0;
    expect((await reconcileBuiltCapacity(first.partitions, duplicate, run)).mode).toBe('full');
    expect(calls).toHaveLength(1);
  });

  it('detects added, removed and changed open ground by its capacity fields only', () => {
    const { scene } = town();
    const basis = capacityFacts(scene)!;
    const moved = { ...scene, open_spaces: [{ ...scene.open_spaces[0], surface: [square(200, 6)] }], buildings: scene.buildings.slice(1) } as unknown as CapacityScene;
    expect([...changedCapacityParcels(basis, capacityFacts(moved)!)].sort()).toEqual(['p0', `p${HOMES + 1}`]);
    const copied = structuredClone(scene);
    expect(changedCapacityParcels(basis, capacityFacts(copied)!).size).toBe(0);
  });

  it('subsets partitions to the changed allocations and computes Rust’s achieved population', () => {
    const { partitions } = town();
    expect(capacitySubset(partitions, new Set(['nowhere']))).toEqual([]);
    const subset = capacitySubset(partitions, new Set(['p0', 'p5']));
    expect(subset[0].programme!.allocations.map(a => a.parcelId)).toEqual(['p0', 'p5']);
    expect(subset[0].warnings).toEqual([]);
    const programme = { population: 100, demands: [{ unit: 'domesticUnits', requested: 11, builtCapacity: 10 }] } as never;
    expect(achievedPopulation(programme)).toBe(90);
  });
});
