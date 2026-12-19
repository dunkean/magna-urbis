import { describe, expect, it } from 'vitest';
import type { Partition } from '../../rust/bridge/urban';
import { achievedPopulation, capacityBasis, capacitySignature, capacitySubset, changedCapacityParcels, capacityFacts, reconcileBuiltCapacity, type CapacityScene } from '../src/v2/urbanCapacityDelta';

type Square = { outer: { x: number; y: number }[]; holes: { x: number; y: number }[][] };
const square = (x: number, side: number): Square => ({
  outer: [
    { x, y: 0 },
    { x: x + side, y: 0 },
    { x: x + side, y: side },
    { x, y: side },
  ],
  holes: [],
});
const area = (shape: Square): number => Math.abs(shape.outer.reduce((n, p, i) => n + p.x * shape.outer[(i + 1) % shape.outer.length].y - shape.outer[(i + 1) % shape.outer.length].x * p.y, 0)) / 2;
const PREFIXES = ['Building refusal: ', 'Architectural deficit: '];
const isShortfall = (w: string): boolean => w.startsWith('Population ') && w.endsWith(' — housing shortfall');

/** TS mirror of Rust `reconcile_built` (buildings, refusals, intended open ground) and `report_population`. */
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
    const warnings = (programme.warnings ?? []).filter(w => !isShortfall(w));
    const intent = (programme.context as { intent?: string } | undefined)?.intent;
    if (intent !== 'activity') {
      const achieved = achievedPopulation({ demands, population: programme.population });
      if (achieved < programme.population) warnings.push(`Population ${achieved}/${programme.population} — housing shortfall`);
    }
    return { ...partition, programme: { ...programme, demands, warnings }, warnings: [...partition.warnings.filter(w => !isShortfall(w)), ...warnings.filter(isShortfall)] };
  });
}

const HOMES = 10;
function town(population = 100, intent = 'town'): { partitions: Partition[]; scene: CapacityScene } {
  const ids = Array.from({ length: HOMES + 2 }, (_, i) => `p${i}`);
  const partitions = [
    {
      key: 'layout-a',
      warnings: ['kept warning'],
      parcels: ids.map((id, i) => ({ id, block: 0, shape: square(i * 10, 10) })),
      programme: {
        population,
        context: { intent },
        demands: [
          { id: 'homes', function: 'domestic', unit: 'domesticUnits', requested: HOMES + 1, builtCapacity: 0, openCapacity: 0, deficit: HOMES + 1, reasons: ['original request'] },
          { id: 'market', function: 'market', unit: 'usefulAreaM2', requested: 50, builtCapacity: 0, openCapacity: 0, deficit: 50, reasons: [] },
        ],
        allocations: ids.map((id, i) => ({ parcelId: id, demandId: i === HOMES + 1 ? 'market' : 'homes', function: i === HOMES + 1 ? 'market' : 'domestic' })),
        adjacency: [],
        warnings: ['programme note'],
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
/** Built results in Rust's order (reasons unsorted), and both warning lists. */
const results = (partitions: Partition[]) => ({ demands: partitions[0].programme!.demands, programmeWarnings: partitions[0].programme!.warnings, warnings: partitions[0].warnings });
/** What `urbanEditMerge.mergePartitions` gives back for a house edit: new arrays and objects, same content. */
const remerged = (partitions: Partition[]): Partition[] => partitions.map(p => ({ ...p, programme: { ...p.programme!, allocations: p.programme!.allocations.map(a => ({ ...a })) } }));

describe('targeted built-capacity reconciliation', () => {
  it('reuses the reconciled partitions when only style fields changed (no Rust call)', async () => {
    const { partitions, scene } = town(),
      { calls, run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    expect(first).toMatchObject({ mode: 'full', fallback: 'no basis' });
    const restyled = { ...scene, buildings: scene.buildings.map(b => ({ ...b, roof: 'hip', volumes: [] })) } as CapacityScene;
    const second = await reconcileBuiltCapacity(first.partitions, restyled, run, first.basis);
    expect(second).toMatchObject({ mode: 'reused', parcels: 0 });
    expect(second.partitions).toBe(first.partitions);
    // Unchanged facts keep the basis lists themselves (a no-op diff across the worker boundary).
    expect(second.basis!.buildings).toBe(first.basis!.buildings);
    expect(calls).toHaveLength(1);
  });

  it('reconciles one changed house alone and matches the complete reconciliation', async () => {
    // Population 5: 10 → 10.5 units of 11 keeps the achieved population at 4.
    const { partitions, scene } = town(5),
      { calls, run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    const edited = withBuilding(scene, 'p3', { domestic_units: 1.5, useful_area_m2: 90 });
    calls.length = 0;
    const second = await reconcileBuiltCapacity(first.partitions, edited, run, first.basis);
    expect(second).toMatchObject({ mode: 'delta', parcels: 1 });
    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.partitions[0].programme!.allocations.map(a => a.parcelId)).toEqual(['p3']);
      expect(call.partitions[0].parcels.map(p => p.id)).toEqual(['p3']);
      expect(call.scene.buildings.map(b => b.parcel_id)).toEqual(['p3']);
    }
    expect(calls[0].scene.buildings[0].domestic_units).toBe(1);
    expect(calls[1].scene.buildings[0].domestic_units).toBe(1.5);
    expect(results(second.partitions)).toEqual(results(reconcile(partitions, edited)));
    expect(second.partitions[0].programme!.demands[0]).toMatchObject({ builtCapacity: HOMES + 0.5, deficit: 0.5 });
    expect(second.partitions[0].parcels).toBe(partitions[0].parcels);
    expect(second.partitions[0].programme!.demands[1]).toBe(first.partitions[0].programme!.demands[1]);
  });

  it('keeps Rust’s reason order when a refused lot becomes a house and another lot is refused', async () => {
    const { partitions, scene } = town(0),
      { run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    const built = { ...scene, refusals: [], buildings: [...scene.buildings, { ...scene.buildings[0], parcel_id: `p${HOMES}` }] } as CapacityScene;
    const second = await reconcileBuiltCapacity(first.partitions, built, run, first.basis);
    expect(second.mode).toBe('delta');
    expect(results(second.partitions)).toEqual(results(reconcile(partitions, built)));
    expect(second.partitions[0].programme!.demands[0].reasons).toEqual(['original request']);
    // Two refusals around a kept one: lines follow the allocation order, as in Rust.
    const refused = {
      ...built,
      buildings: built.buildings.filter(b => !['p1', 'p7'].includes(b.parcel_id)),
      refusals: [
        { parcel_id: 'p7', message: 'Seven.' },
        { parcel_id: 'p1', message: 'One.' },
      ],
    } as unknown as CapacityScene;
    const third = await reconcileBuiltCapacity(second.partitions, refused, run, second.basis);
    expect(third.mode).toBe('delta');
    expect(results(third.partitions)).toEqual(results(reconcile(partitions, refused)));
    expect(third.partitions[0].programme!.demands[0].reasons).toEqual(['original request', 'Building refusal: One.', 'Building refusal: Seven.']);
  });

  it('updates the population shortfall in place, with Rust’s wording, and none for a town that never reports one', async () => {
    const { partitions, scene } = town(100),
      { calls, run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    expect(first.partitions[0].warnings).toEqual(['kept warning', 'Population 90/100 — housing shortfall']);
    const lost = withBuilding(scene, 'p2', { domestic_units: 0 });
    calls.length = 0;
    const second = await reconcileBuiltCapacity(first.partitions, lost, run, first.basis);
    expect(second).toMatchObject({ mode: 'delta', parcels: 1 });
    expect(calls).toHaveLength(2);
    expect(results(second.partitions)).toEqual(results(reconcile(partitions, lost)));
    expect(second.partitions[0].warnings).toEqual(['kept warning', 'Population 81/100 — housing shortfall']);
    // Back to the full housing of a smaller town: the line leaves.
    const small = town(10);
    const a = await reconcileBuiltCapacity(small.partitions, withBuilding(small.scene, 'p2', { domestic_units: 0 }), run);
    const b = await reconcileBuiltCapacity(a.partitions, withBuilding(small.scene, 'p2', { domestic_units: 2 }), run, a.basis);
    expect(b.mode).toBe('delta');
    expect(results(b.partitions)).toEqual(results(reconcile(small.partitions, withBuilding(small.scene, 'p2', { domestic_units: 2 }))));
    expect(b.partitions[0].warnings).toEqual(['kept warning']);
    // An activity site never reports a shortfall: Rust's subset reply says so.
    const camp = town(100, 'activity');
    const c = await reconcileBuiltCapacity(camp.partitions, camp.scene, run);
    const d = await reconcileBuiltCapacity(c.partitions, withBuilding(camp.scene, 'p2', { domestic_units: 0 }), run, c.basis);
    expect(d.mode).toBe('delta');
    expect(results(d.partitions)).toEqual(results(reconcile(camp.partitions, withBuilding(camp.scene, 'p2', { domestic_units: 0 }))));
  });

  it('keeps the targeted path over four consecutive edits through clones and the local-edit merge', async () => {
    const { partitions, scene } = town(100),
      { calls, run } = recorder();
    let outcome = await reconcileBuiltCapacity(partitions, scene, run);
    let current = scene;
    const edits: ((s: CapacityScene) => CapacityScene)[] = [
      s => withBuilding(s, 'p1', { domestic_units: 2, roof: 'hip' }),
      s => withBuilding(s, 'p4', { domestic_units: 0 }),
      s => ({ ...s, buildings: s.buildings.filter(b => b.parcel_id !== 'p6'), refusals: [...s.refusals, { parcel_id: 'p6', message: 'No model.' }] }) as unknown as CapacityScene,
      s => withBuilding(s, 'p1', { domestic_units: 1, useful_area_m2: 75 }),
    ];
    for (const [i, edit] of edits.entries()) {
      current = edit(current);
      // Worker transfer and project reopening clone the snapshot; the local-edit merge rebuilds the arrays.
      const sent = i % 2 ? remerged(outcome.partitions) : structuredClone(outcome.partitions);
      const basis = structuredClone(outcome.basis);
      calls.length = 0;
      outcome = await reconcileBuiltCapacity(sent, structuredClone(current), run, basis);
      expect(outcome).toMatchObject({ mode: 'delta', parcels: 1 });
      expect(calls).toHaveLength(2);
      expect(calls.every(call => call.partitions[0].programme!.allocations.length === 1)).toBe(true);
      expect(results(outcome.partitions)).toEqual(results(reconcile(partitions, current)));
    }
  });

  it('runs the complete call when many lots change, the programme changed, or the basis is missing', async () => {
    const { partitions, scene } = town(),
      { run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    const many = { ...scene, buildings: scene.buildings.map(b => ({ ...b, useful_area_m2: 61 })) } as CapacityScene;
    expect(await reconcileBuiltCapacity(first.partitions, many, run, first.basis)).toMatchObject({ mode: 'full', fallback: `${HOMES} changed lots` });
    // A programme rerun (new demand results) does not match the basis signature.
    const rerun = partitions.map(p => ({ ...p, programme: { ...p.programme!, demands: p.programme!.demands.map(d => ({ ...d, requested: d.requested + 1 })) } }));
    const edited = withBuilding(scene, 'p1', { useful_area_m2: 70 });
    const stale = await reconcileBuiltCapacity(rerun, edited, run, first.basis);
    expect(stale).toMatchObject({ mode: 'full', fallback: 'partitions changed since their reconciliation' });
    expect(results(stale.partitions)).toEqual(results(reconcile(rerun, edited)));
    expect((await reconcileBuiltCapacity(structuredClone(first.partitions), edited, run)).mode).toBe('full');
  });

  it('lets Rust refuse a scene with two outcomes for one lot', async () => {
    const { partitions, scene } = town(),
      { calls, run } = recorder();
    const first = await reconcileBuiltCapacity(partitions, scene, run);
    const duplicate = { ...scene, refusals: [...scene.refusals, { parcel_id: 'p0', message: 'dup' }] } as CapacityScene;
    expect(capacityFacts(duplicate)).toBeUndefined();
    calls.length = 0;
    const outcome = await reconcileBuiltCapacity(first.partitions, duplicate, run, first.basis);
    expect(outcome.mode).toBe('full');
    expect(outcome.basis).toBeUndefined();
    expect(calls).toHaveLength(1);
  });

  it('detects added, removed and changed open ground by its capacity fields only', () => {
    const { scene } = town();
    const basis = capacityFacts(scene)!;
    const moved = { ...scene, open_spaces: [{ ...scene.open_spaces[0], surface: [square(200, 6)] }], buildings: scene.buildings.slice(1) } as unknown as CapacityScene;
    expect([...changedCapacityParcels(basis, capacityFacts(moved)!)].sort()).toEqual(['p0', `p${HOMES + 1}`]);
    expect(changedCapacityParcels(basis, capacityFacts(structuredClone(scene))!).size).toBe(0);
  });

  it('keeps a compact, clone-stable basis and signature', () => {
    const { partitions, scene } = town();
    const basis = capacityBasis(scene, capacitySignature(partitions));
    expect(Object.keys(basis.buildings[0]).sort()).toEqual(['domestic_units', 'function', 'parcel_id', 'useful_area_m2']);
    expect(capacitySignature(structuredClone(partitions))).toBe(basis.signature);
    expect(capacitySignature(remerged(partitions))).toBe(basis.signature);
    const moved = structuredClone(partitions);
    moved[0].programme!.allocations[0].demandId = 'market';
    expect(capacitySignature(moved)).not.toBe(basis.signature);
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
