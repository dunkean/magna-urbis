/**
 * Targeted built-capacity reconciliation (`builtCapacity`, Rust `programme/built_capacity.rs::reconcile_built`).
 *
 * The Rust reconciliation is a pure function of the partitions' programmes (allocations, demands, parcel shapes for open
 * ground) and of four capacity facts per parcel: the building's function/useful area/domestic units, the refusal
 * message, or the open space (id, surface, deficit). Everything else in the scene (massing, roofs, style, enclosure)
 * never reaches it (`rust/bridge/urban.ts::capacityInput`). Each demand total is a sum over its allocations, so:
 *
 * - no capacity fact changed since the partitions were reconciled → the reconciliation is idempotent: reuse them;
 * - a few parcels changed → Rust reconciles those parcels alone twice (old facts, new facts) and each demand takes
 *   `total − old + new`; deficits follow Rust's formula;
 * - anything else (new partitions, many parcels, a parcel without allocation, a duplicate outcome, a change of the
 *   population shortfall) → the complete Rust call, as before.
 *
 * The basis (the scene facts a reconciled partition array was computed from) is kept by array identity in this realm
 * only, never in the snapshot: a structured clone simply loses it and the next edit runs the complete call.
 */
import type { Partition } from '../../../rust/bridge/urban';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';

export type CapacityScene = Pick<PlacementBatch, 'buildings' | 'refusals' | 'open_spaces'>;
type Building = CapacityScene['buildings'][number];
type Refusal = CapacityScene['refusals'][number];
type OpenSpace = CapacityScene['open_spaces'][number];
type Demand = NonNullable<Partition['programme']>['demands'][number];
/** The capacity outcome of one parcel, by reference to the scene objects. */
interface Facts {
  building?: Building;
  refusal?: Refusal;
  open?: OpenSpace;
}
/** One Rust `builtCapacity` call; the scene keeps every field of the retained scene, only its three lists are cut. */
export type CapacityRun = (partitions: Partition[], scene: CapacityScene) => Promise<Partition[]>;
export interface CapacityOutcome {
  partitions: Partition[];
  /** `reused`: no capacity fact changed; `delta`: `parcels` reconciled alone; `full`: the complete call. */
  mode: 'reused' | 'delta' | 'full';
  parcels: number;
}

const bases = new WeakMap<Partition[], Map<string, Facts>>();
/** Above this share of changed parcels the complete call is as cheap as two partial ones. */
const DELTA_SHARE = 0.25;
const REASON_PREFIXES = ['Building refusal: ', 'Architectural deficit: '];

/** Capacity facts by parcel; `undefined` when a parcel has two outcomes (Rust refuses that scene: let it say so). */
export function capacityFacts(scene: CapacityScene): Map<string, Facts> | undefined {
  const facts = new Map<string, Facts>();
  const put = (id: string, fact: Facts): boolean => {
    if (facts.has(id)) return false;
    facts.set(id, fact);
    return true;
  };
  for (const building of scene.buildings) if (!put(building.parcel_id, { building })) return undefined;
  for (const refusal of scene.refusals) if (!put(refusal.parcel_id, { refusal })) return undefined;
  for (const open of scene.open_spaces) if (!put(open.parcel_id, { open })) return undefined;
  return facts;
}

const openKey = (open: OpenSpace): string => JSON.stringify([open.id ?? null, open.surface, open.deficit ?? null]);
/** Whether two outcomes give Rust the same capacity input (`capacityInput`): same object, or same capacity fields. */
export function sameCapacityFacts(a: Facts | undefined, b: Facts | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.building || b.building) {
    if (!a.building || !b.building) return false;
    return a.building === b.building || (a.building.function === b.building.function && Object.is(a.building.useful_area_m2, b.building.useful_area_m2) && Object.is(a.building.domestic_units, b.building.domestic_units));
  }
  if (a.refusal || b.refusal) return !!a.refusal && !!b.refusal && (a.refusal === b.refusal || a.refusal.message === b.refusal.message);
  return !!a.open && !!b.open && (a.open === b.open || openKey(a.open) === openKey(b.open));
}

/** Parcels whose capacity facts differ between the basis and the scene (added, removed or changed). */
export function changedCapacityParcels(basis: Map<string, Facts>, facts: Map<string, Facts>): Set<string> {
  const changed = new Set<string>();
  for (const [id, fact] of facts) if (!sameCapacityFacts(basis.get(id), fact)) changed.add(id);
  for (const id of basis.keys()) if (!facts.has(id)) changed.add(id);
  return changed;
}

/** The scene restricted to the outcomes of `parcels` (other fields kept, capacity reads only the three lists). */
function factScene<S extends CapacityScene>(scene: S, facts: Map<string, Facts>, parcels: Set<string>): S {
  const own = [...parcels].map(id => facts.get(id)).filter((fact): fact is Facts => !!fact);
  return {
    ...scene,
    buildings: own.flatMap(fact => (fact.building ? [fact.building] : [])),
    refusals: own.flatMap(fact => (fact.refusal ? [fact.refusal] : [])),
    open_spaces: own.flatMap(fact => (fact.open ? [fact.open] : [])),
  };
}

/** Partitions with only the allocations of `parcels` (and the parcels they and their adjacency name, as
 * `urbanEditScope.blockPartitions` sends them); partitions without such an allocation are left out. */
export function capacitySubset(partitions: readonly Partition[], parcels: Set<string>): Partition[] {
  return partitions.flatMap(partition => {
    const programme = partition.programme;
    if (!programme?.allocations?.some(a => parcels.has(a.parcelId))) return [];
    const adjacency = (programme.adjacency ?? []).filter(edge => parcels.has(edge.a) || parcels.has(edge.b));
    const kept = new Set(parcels);
    for (const edge of adjacency) kept.add(edge.a).add(edge.b);
    return [{ ...partition, parcels: partition.parcels.filter(parcel => parcel.id && kept.has(parcel.id)), programme: { ...programme, allocations: programme.allocations.filter(a => parcels.has(a.parcelId)), adjacency }, warnings: [], diagnostics: undefined }];
  });
}

const prefixed = (reason: string): boolean => REASON_PREFIXES.some(prefix => reason.startsWith(prefix));
/** Rust `generation_limits::report_population` reads only this number (and the fixed intent and population). */
export function achievedPopulation(programme: Pick<NonNullable<Partition['programme']>, 'demands' | 'population'>): number {
  let wanted = 0,
    held = 0;
  for (const demand of programme.demands)
    if (demand.unit === 'domesticUnits') {
      wanted += demand.requested;
      held += demand.builtCapacity;
    }
  return wanted > 0 ? Math.floor(programme.population * Math.min(1, Math.max(0, held / wanted)) + 1e-6) : 0;
}

/** One demand after replacing the contribution of the changed parcels (`before` → `after`, Rust replies on the subset). */
function mergeDemand(demand: Demand, before: Demand | undefined, after: Demand | undefined, whole: boolean): Demand {
  if (!before && !after) return demand;
  const delta = (total: number | undefined, old: number | undefined, fresh: number | undefined): number => (whole ? (fresh ?? 0) : Math.max(0, (total ?? 0) - (old ?? 0) + (fresh ?? 0)));
  const builtCapacity = delta(demand.builtCapacity, before?.builtCapacity, after?.builtCapacity),
    openCapacity = delta(demand.openCapacity, before?.openCapacity, after?.openCapacity);
  // Reasons of the changed parcels leave (one each), their new reasons are appended; others keep their place.
  const leaving = new Map<string, number>();
  for (const reason of before?.reasons ?? []) if (prefixed(reason)) leaving.set(reason, (leaving.get(reason) ?? 0) + 1);
  const reasons = (demand.reasons ?? []).filter(reason => {
    const left = leaving.get(reason);
    if (!left) return true;
    leaving.set(reason, left - 1);
    return false;
  });
  reasons.push(...(after?.reasons ?? []).filter(prefixed));
  return { ...demand, builtCapacity, openCapacity, deficit: Math.max(0, demand.requested - builtCapacity - openCapacity), reasons };
}

/** Apply a subset reconciliation to the reconciled partitions; `undefined` when the population shortfall would change
 * (its wording is Rust's: the complete call writes it). */
export function mergeCapacityDelta(partitions: readonly Partition[], parcels: Set<string>, before: readonly Partition[], after: readonly Partition[]): Partition[] | undefined {
  const old = new Map(before.map(p => [p.key, p])),
    fresh = new Map(after.map(p => [p.key, p]));
  const merged: Partition[] = [];
  for (const partition of partitions) {
    const programme = partition.programme;
    if (!programme?.allocations?.some(a => parcels.has(a.parcelId))) {
      merged.push(partition);
      continue;
    }
    const previous = old.get(partition.key)?.programme,
      next = fresh.get(partition.key)?.programme;
    if (!previous || !next) throw new Error(`Missing built-programme report for ${partition.key}.`);
    const local = new Map<string, number>(),
      all = new Map<string, number>();
    for (const allocation of programme.allocations) {
      all.set(allocation.demandId, (all.get(allocation.demandId) ?? 0) + 1);
      if (parcels.has(allocation.parcelId)) local.set(allocation.demandId, (local.get(allocation.demandId) ?? 0) + 1);
    }
    const demands = programme.demands.map(demand => {
      if (!local.has(demand.id)) return demand;
      const whole = local.get(demand.id) === all.get(demand.id);
      return mergeDemand(
        demand,
        previous.demands.find(d => d.id === demand.id),
        next.demands.find(d => d.id === demand.id),
        whole,
      );
    });
    const updated = { ...programme, demands };
    if (achievedPopulation(updated) !== achievedPopulation(programme)) return undefined;
    merged.push({ ...partition, programme: updated });
  }
  return merged;
}

/** Built capacity of `scene` on `partitions`: reuse, targeted update or complete Rust call (see the module comment).
 * Authoritative parcel objects are kept; only programmes and warnings come from the reconciliation. */
export async function reconcileBuiltCapacity<S extends CapacityScene>(partitions: Partition[], scene: S | undefined, run: (partitions: Partition[], scene: CapacityScene | undefined) => Promise<Partition[]>): Promise<CapacityOutcome> {
  const facts = scene && capacityFacts(scene),
    basis = bases.get(partitions);
  const remember = (result: Partition[]): Partition[] => {
    if (facts) bases.set(result, facts);
    return result;
  };
  if (scene && facts && basis) {
    const changed = changedCapacityParcels(basis, facts);
    if (!changed.size) return { partitions: remember(partitions), mode: 'reused', parcels: 0 };
    const allocated = new Set(partitions.flatMap(p => p.programme?.allocations?.map(a => a.parcelId) ?? []));
    if (changed.size <= Math.max(1, allocated.size * DELTA_SHARE) && [...changed].every(id => allocated.has(id))) {
      const subset = capacitySubset(partitions, changed);
      const before = await run(subset, factScene(scene, basis, changed));
      const after = await run(subset, factScene(scene, facts, changed));
      const merged = mergeCapacityDelta(partitions, changed, before, after);
      if (merged) return { partitions: remember(merged), mode: 'delta', parcels: changed.size };
    }
  }
  const balanced = await run(partitions, scene);
  const byKey = new Map(balanced.map(partition => [partition.key, partition]));
  const result = partitions.map(partition => {
    const report = byKey.get(partition.key);
    if (!report) throw new Error(`Missing built-programme report for ${partition.key}.`);
    return { ...partition, programme: report.programme, warnings: report.warnings };
  });
  return { partitions: remember(result), mode: 'full', parcels: facts?.size ?? 0 };
}
