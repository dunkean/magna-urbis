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
 *   `total − old + new`; deficits, reasons (in Rust's allocation order) and the population shortfall follow Rust's rules;
 * - anything else (new or re-programmed partitions, many parcels, a parcel without allocation, a duplicate outcome, an
 *   undecidable population report) → the complete Rust call, as before.
 *
 * The basis (`CapacityBasis`: the compact capacity facts a reconciled partition list was computed from, and a
 * signature of that list's allocations and demand results) is data, not an identity: it lives in the town snapshot and
 * survives structured clones, worker transfers, saved projects and the local-edit merge (`urbanEditMerge`), which
 * rebuilds the partition arrays. The signature proves the partitions still carry the reconciled results; any other
 * programme (a programme rerun, merged allocations, changed demands) misses it and takes the complete call.
 */
import type { Partition } from '../../../rust/bridge/urban';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';

export type CapacityScene = Pick<PlacementBatch, 'buildings' | 'refusals' | 'open_spaces'>;
type Building = CapacityScene['buildings'][number];
type Refusal = CapacityScene['refusals'][number];
type OpenSpace = CapacityScene['open_spaces'][number];
type Programme = NonNullable<Partition['programme']>;
type Demand = Programme['demands'][number];
type Allocation = Programme['allocations'][number];
/** What Rust reads of a building or a refusal (`capacityInput`). */
export type BuildingFact = Pick<Building, 'parcel_id' | 'function' | 'useful_area_m2' | 'domestic_units'>;
export type RefusalFact = Pick<Refusal, 'parcel_id' | 'message'>;
/** The three capacity lists, from a scene or a basis. */
export interface CapacityLists {
  buildings: readonly BuildingFact[];
  refusals: readonly RefusalFact[];
  open_spaces: readonly OpenSpace[];
}
/** The capacity outcome of one parcel. */
interface Facts {
  building?: BuildingFact;
  refusal?: RefusalFact;
  open?: OpenSpace;
}
/** The facts reconciled partitions were computed from (compact, structured-clone safe) and their programme signature. */
export interface CapacityBasis extends CapacityLists {
  signature: string;
}
/** One Rust `builtCapacity` call; the scene keeps every field of the retained scene, only its three lists are cut. */
export type CapacityRun = (partitions: Partition[], scene: CapacityScene | undefined) => Promise<Partition[]>;
export interface CapacityOutcome {
  partitions: Partition[];
  /** `reused`: no capacity fact changed; `delta`: `parcels` reconciled alone; `full`: the complete call. */
  mode: 'reused' | 'delta' | 'full';
  parcels: number;
  /** The basis of `partitions`, to keep with them (undefined when the scene has duplicate outcomes). */
  basis?: CapacityBasis;
  /** Why a complete call ran although a basis was given (measured fallbacks). */
  fallback?: string;
}

/** Above this share of changed parcels the complete call is as cheap as two partial ones. */
const DELTA_SHARE = 0.25;
const REASON_PREFIXES = ['Building refusal: ', 'Architectural deficit: '];
/** Rust `warnings::is_population_shortfall` / `population_shortfall`. */
const isShortfall = (line: string): boolean => line.startsWith('Population ') && line.endsWith(' — housing shortfall');
const shortfall = (achieved: number, target: number): string => `Population ${achieved}/${target} — housing shortfall`;

/** Capacity facts by parcel; `undefined` when a parcel has two outcomes (Rust refuses that scene: let it say so). */
export function capacityFacts(scene: CapacityLists): Map<string, Facts> | undefined {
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
const sameBuilding = (a: BuildingFact, b: BuildingFact): boolean => a === b || (a.function === b.function && Object.is(a.useful_area_m2, b.useful_area_m2) && Object.is(a.domestic_units, b.domestic_units));
/** Whether two outcomes give Rust the same capacity input (`capacityInput`): same object, or same capacity fields. */
export function sameCapacityFacts(a: Facts | undefined, b: Facts | undefined): boolean {
  if (!a || !b) return a === b;
  if (a.building || b.building) return !!a.building && !!b.building && sameBuilding(a.building, b.building);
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

/** 53-bit string hash fed piece by piece (no concatenated copy of the town). */
class Signature {
  private h1 = 0xdeadbeef;
  private h2 = 0x41c6ce57;
  add(value: string | number | undefined): this {
    const text = typeof value === 'number' ? String(value) : (value ?? '\u0000');
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      this.h1 = Math.imul(this.h1 ^ c, 2654435761);
      this.h2 = Math.imul(this.h2 ^ c, 1597334677);
    }
    this.h1 = Math.imul(this.h1 ^ 0x1f, 2654435761);
    this.h2 = Math.imul(this.h2 ^ 0x1f, 1597334677);
    return this;
  }
  digest(): string {
    const h1 = Math.imul(this.h1 ^ (this.h1 >>> 16), 2246822507) ^ Math.imul(this.h2 ^ (this.h2 >>> 13), 3266489909);
    const h2 = Math.imul(this.h2 ^ (this.h2 >>> 16), 2246822507) ^ Math.imul(this.h1 ^ (this.h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(36) + ':' + (h1 >>> 0).toString(36);
  }
}

/** Signature of what a reconciliation leaves in the partitions: allocations, population and every demand result.
 * Numbers by their exact shortest form (structured clones and the parcel pack header keep them bit for bit). */
export function capacitySignature(partitions: readonly Partition[]): string {
  const hash = new Signature().add(partitions.length);
  for (const partition of partitions) {
    const programme = partition.programme;
    hash.add(partition.key).add(programme ? 'programme' : 'none');
    if (!programme) continue;
    hash.add(programme.population).add(programme.allocations?.length ?? -1);
    for (const a of programme.allocations ?? []) hash.add(a.parcelId).add(a.demandId).add(a.function);
    hash.add(programme.demands.length);
    for (const d of programme.demands) {
      hash
        .add(d.id)
        .add(d.unit)
        .add(d.requested)
        .add(d.builtCapacity)
        .add(d.openCapacity)
        .add(d.deficit)
        .add(d.reasons?.length ?? -1);
      for (const reason of d.reasons ?? []) hash.add(reason);
    }
  }
  return hash.digest();
}

/** The compact basis of `scene`; facts unchanged since `previous` keep its objects (and whole lists when nothing
 * changed), so the snapshot diff across the worker boundary and clones stay small. */
export function capacityBasis(scene: CapacityLists, signature: string, previous?: CapacityBasis): CapacityBasis {
  const old = previous && capacityFacts(previous);
  const list = <T, F>(items: readonly T[], before: readonly F[] | undefined, fact: (item: T) => F, reuse: (item: T) => F | undefined): readonly F[] => {
    let same = !!before && before.length === items.length;
    const out = items.map((item, i) => {
      const value = reuse(item) ?? fact(item);
      if (same && before![i] !== value) same = false;
      return value;
    });
    return same ? before! : out;
  };
  const buildings = list(
    scene.buildings,
    previous?.buildings,
    ({ parcel_id, function: fn, useful_area_m2, domestic_units }): BuildingFact => ({ parcel_id, function: fn, useful_area_m2, domestic_units }),
    b => {
      const o = old?.get(b.parcel_id)?.building;
      return o && sameBuilding(o, b) ? o : undefined;
    },
  );
  const refusals = list(
    scene.refusals,
    previous?.refusals,
    ({ parcel_id, message }): RefusalFact => ({ parcel_id, message }),
    r => {
      const o = old?.get(r.parcel_id)?.refusal;
      return o && o.message === r.message ? o : undefined;
    },
  );
  const open_spaces = list(
    scene.open_spaces,
    previous?.open_spaces,
    open => open,
    open => {
      const o = old?.get(open.parcel_id)?.open;
      return o && (o === open || openKey(o) === openKey(open)) ? o : undefined;
    },
  );
  return { buildings: buildings as BuildingFact[], refusals: refusals as RefusalFact[], open_spaces: open_spaces as OpenSpace[], signature };
}

/** The scene restricted to the outcomes of `parcels` (other fields kept, capacity reads only the three lists). */
function factScene<S extends CapacityScene>(scene: S, facts: Map<string, Facts>, parcels: Set<string>): S {
  const own = [...parcels].map(id => facts.get(id)).filter((fact): fact is Facts => !!fact);
  return { ...scene, buildings: own.flatMap(fact => (fact.building ? [fact.building as Building] : [])), refusals: own.flatMap(fact => (fact.refusal ? [fact.refusal as Refusal] : [])), open_spaces: own.flatMap(fact => (fact.open ? [fact.open] : [])) };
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
export function achievedPopulation(programme: Pick<Programme, 'demands' | 'population'>): number {
  let wanted = 0,
    held = 0;
  for (const demand of programme.demands)
    if (demand.unit === 'domesticUnits') {
      wanted += demand.requested;
      held += demand.builtCapacity;
    }
  return wanted > 0 ? Math.floor(programme.population * Math.min(1, Math.max(0, held / wanted)) + 1e-6) : 0;
}

/** Whether a parcel's outcome writes a demand reason (Rust: a refusal, or an open lot with an architectural deficit). */
const writesReason = (fact: Facts | undefined): boolean => !!fact?.refusal || !!fact?.open?.deficit;

/** The demand's reasons in Rust's order: its own reasons, then one line per reason-writing allocation in allocation
 * order. Unchanged lots keep their line; changed lots take the line Rust wrote on the subset. `undefined` when the
 * lines do not pair with the facts (then the complete call writes them). */
function demandReasons(demand: Demand, after: Demand | undefined, allocations: readonly Allocation[], parcels: Set<string>, basis: Map<string, Facts>, facts: Map<string, Facts>): string[] | undefined {
  const reasons = (demand.reasons ?? []).filter(reason => !prefixed(reason));
  const old = (demand.reasons ?? []).filter(prefixed),
    fresh = (after?.reasons ?? []).filter(prefixed);
  let o = 0,
    f = 0;
  for (const allocation of allocations) {
    if (allocation.demandId !== demand.id) continue;
    const changed = parcels.has(allocation.parcelId);
    if (writesReason(basis.get(allocation.parcelId))) {
      if (o >= old.length) return undefined;
      const line = old[o++];
      if (!changed) reasons.push(line);
    }
    if (changed && writesReason(facts.get(allocation.parcelId))) {
      if (f >= fresh.length) return undefined;
      reasons.push(fresh[f++]);
    }
  }
  return o === old.length && f === fresh.length ? reasons : undefined;
}

/** One demand after replacing the contribution of the changed parcels (`before` → `after`, Rust replies on the subset). */
function mergeDemand(demand: Demand, before: Demand | undefined, after: Demand | undefined, whole: boolean, reasons: string[]): Demand {
  const delta = (total: number | undefined, old: number | undefined, fresh: number | undefined): number => (whole ? (fresh ?? 0) : Math.max(0, (total ?? 0) - (old ?? 0) + (fresh ?? 0)));
  const builtCapacity = delta(demand.builtCapacity, before?.builtCapacity, after?.builtCapacity),
    openCapacity = delta(demand.openCapacity, before?.openCapacity, after?.openCapacity);
  return { ...demand, builtCapacity, openCapacity, deficit: Math.max(0, demand.requested - builtCapacity - openCapacity), reasons };
}

/** Rust `report_population` on the merged programme: the new shortfall line, or `undefined` when whether this town
 * reports one (its intent) cannot be read from Rust's replies; `null` when no line is due. */
function populationLine(current: Programme, updated: Programme, subset: Programme): string | null | undefined {
  const target = updated.population,
    achieved = achievedPopulation(updated);
  if (achieved >= target) return null;
  // Rust reports on the subset with the same intent: a line there, or none although short, names the rule.
  if (subset.warnings?.some(isShortfall)) return shortfall(achieved, target);
  if (achievedPopulation(subset) < target) return null;
  if (current.warnings?.some(isShortfall)) return shortfall(achieved, target);
  if (achievedPopulation(current) < target) return null;
  return undefined;
}

/** Apply a subset reconciliation to the reconciled partitions; `undefined` when Rust's rules cannot be followed
 * exactly (reasons that do not pair with the facts, an undecidable population report): the complete call then runs. */
export function mergeCapacityDelta(partitions: readonly Partition[], parcels: Set<string>, before: readonly Partition[], after: readonly Partition[], basis?: Map<string, Facts>, facts?: Map<string, Facts>): Partition[] | undefined {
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
    const priorById = new Map(previous.demands.map(d => [d.id, d])),
      nextById = new Map(next.demands.map(d => [d.id, d]));
    const demands: Demand[] = [];
    for (const demand of programme.demands) {
      if (!local.has(demand.id)) {
        demands.push(demand);
        continue;
      }
      const after = nextById.get(demand.id);
      const reasons = basis && facts ? demandReasons(demand, after, programme.allocations, parcels, basis, facts) : undefined;
      if (!reasons) return undefined;
      demands.push(mergeDemand(demand, priorById.get(demand.id), after, local.get(demand.id) === all.get(demand.id), reasons));
    }
    let updated: Programme = { ...programme, demands };
    let warnings = partition.warnings;
    if (achievedPopulation(updated) !== achievedPopulation(programme)) {
      const line = populationLine(programme, updated, next);
      if (line === undefined) return undefined;
      updated = { ...updated, warnings: [...(programme.warnings ?? []).filter(w => !isShortfall(w)), ...(line ? [line] : [])] };
      warnings = [...partition.warnings.filter(w => !isShortfall(w)), ...updated.warnings.filter(isShortfall)];
    }
    merged.push({ ...partition, programme: updated, warnings });
  }
  return merged;
}

/** Built capacity of `scene` on `partitions`: reuse, targeted update or complete Rust call (see the module comment).
 * Authoritative parcel objects are kept; only programmes and warnings come from the reconciliation. Keep the returned
 * `basis` with the returned partitions (the town snapshot) for the next call. */
export async function reconcileBuiltCapacity<S extends CapacityScene>(partitions: Partition[], scene: S | undefined, run: CapacityRun, given?: CapacityBasis): Promise<CapacityOutcome> {
  const facts = scene && capacityFacts(scene);
  let fallback: string | undefined;
  const basisOf = (result: Partition[], signature?: string): CapacityBasis | undefined => (scene && facts ? capacityBasis(scene, signature ?? capacitySignature(result), given) : undefined);
  if (given && scene && facts) {
    const signature = capacitySignature(partitions);
    const basis = signature === given.signature ? capacityFacts(given) : undefined;
    if (!basis) fallback = signature === given.signature ? 'basis has duplicate outcomes' : 'partitions changed since their reconciliation';
    else {
      const changed = changedCapacityParcels(basis, facts);
      if (!changed.size) return { partitions, mode: 'reused', parcels: 0, basis: basisOf(partitions, signature) };
      const allocated = new Set(partitions.flatMap(p => p.programme?.allocations?.map(a => a.parcelId) ?? []));
      if (changed.size > Math.max(1, allocated.size * DELTA_SHARE)) fallback = `${changed.size} changed lots`;
      else if (![...changed].every(id => allocated.has(id))) fallback = 'a changed lot has no allocation';
      else {
        const subset = capacitySubset(partitions, changed);
        const before = await run(subset, factScene(scene, basis, changed));
        const after = await run(subset, factScene(scene, facts, changed));
        const merged = mergeCapacityDelta(partitions, changed, before, after, basis, facts);
        if (merged) return { partitions: merged, mode: 'delta', parcels: changed.size, basis: basisOf(merged) };
        fallback = 'reasons or population report not derivable from the subset';
      }
    }
  } else if (scene && facts) fallback = 'no basis';
  const balanced = await run(partitions, scene);
  const byKey = new Map(balanced.map(partition => [partition.key, partition]));
  const result = partitions.map(partition => {
    const report = byKey.get(partition.key);
    if (!report) throw new Error(`Missing built-programme report for ${partition.key}.`);
    return { ...partition, programme: report.programme, warnings: report.warnings };
  });
  return { partitions: result, mode: 'full', parcels: facts?.size ?? 0, basis: basisOf(result), ...(fallback ? { fallback } : {}) };
}
