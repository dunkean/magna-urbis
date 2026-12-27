/**
 * Local edits replace the selected house, lot, block or quarter and the buildings on it.
 * A quarter edit can also move a town-wide role to or from another quarter. Both quarters then
 * need fresh allocations and buildings. The display keeps the previous objects outside the affected blocks and lots.
 */
import type { Layout, Partition, UrbanProgramme } from '../../../rust/bridge/urban';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import type { RustTownSnapshot } from './rustUrban';
import { urbanRoadSources } from './urbanRoadEditing';
import { addBlock, addQuarter, blockCount, siteParcel, type TownBlocks } from './urbanEditScope';

/** The local edits a town snapshot was generated with (fingerprints by id), and the fingerprint of every other input. */
export interface TownEditState {
  rest: string;
  quarters: Record<string, string>;
  /** Runtime block edits (`runtimeBlockEdits` keys). */
  blocks: Record<string, string>;
  parcels: Record<string, string>;
  /** Lots whose edit reshapes them (outline, split, deletion). */
  reshaped: string[];
  buildings: Record<string, string>;
}
export interface EditTarget {
  blocks: TownBlocks;
  parcels: Set<string>;
  reshaped: Set<string>;
}

const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v) && !ArrayBuffer.isView(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map(key => [key, v[key]]),
        )
      : v,
  ) ?? '';
const prints = (entries: Record<string, unknown> | undefined): Record<string, string> => Object.fromEntries(Object.entries(entries ?? {}).map(([id, value]) => [id, stable(value)]));
const changed = (before: Record<string, string>, after: Record<string, string>): string[] => [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(id => before[id] !== after[id]);

export function townEditState(rest: string, edits: { quarters?: Record<string, unknown>; blocks?: Record<string, unknown>; parcels?: Record<string, { shape?: unknown; parts?: unknown; deleted?: unknown }>; buildings?: Record<string, unknown> }): TownEditState {
  return { rest, quarters: prints(edits.quarters), blocks: prints(edits.blocks), parcels: prints(edits.parcels), reshaped: Object.entries(edits.parcels ?? {}).flatMap(([id, edit]) => (edit.shape || edit.parts || edit.deleted ? [id] : [])), buildings: prints(edits.buildings) };
}

/** Per-quarter inputs assigned by the town-wide district pass. Splitting a district can also renumber later ones. */
function districtAssignments(layout: Layout): Map<number, string> {
  const assignments = new Map<number, string>();
  for (const district of layout.structure?.districts ?? []) {
    const signature = JSON.stringify([district.id, district.role, district.wealth, district.tissue, district.phase, district.center]);
    for (const quarter of district.quarters) assignments.set(quarter, signature);
  }
  return assignments;
}

/** Elements a local edit targets, from the edits of two runs; undefined when anything else changed (the whole result
 * then stands) or when an edit cannot be placed on the retained blocks. */
export function editTarget(before: TownEditState | undefined, after: TownEditState, layouts: readonly (readonly Layout[])[], sites: readonly (readonly { id: string; parcel_id: string }[] | undefined)[]): EditTarget | undefined {
  if (!before || before.rest !== after.rest) return;
  const target: EditTarget = { blocks: new Map(), parcels: new Set(), reshaped: new Set() };
  const editedQuarters = changed(before.quarters, after.quarters);
  for (const id of editedQuarters) for (const group of layouts) addQuarter(target.blocks, group, id);
  if (editedQuarters.length)
    for (const layout of layouts.at(-1) ?? []) {
      const old = layouts[0].find(other => other.key === layout.key);
      if (!old || old.structure?.districts === layout.structure?.districts) continue;
      const was = districtAssignments(old),
        now = districtAssignments(layout);
      const reassigned = new Set<number>();
      for (const q of new Set([...was.keys(), ...now.keys()])) if (was.get(q) !== now.get(q)) reassigned.add(q);
      if (reassigned.size)
        for (const version of [old, layout]) {
          version.blocks.forEach((block, i) => {
            if (reassigned.has(block.quarter)) addBlock(target.blocks, layout.key, i);
          });
        }
    }
  for (const id of changed(before.blocks, after.blocks)) {
    if (!/^\d+$/.test(id)) return;
    for (const own of layouts) if (own[0]) addBlock(target.blocks, own[0].key, Number(id));
  }
  for (const id of changed(before.parcels, after.parcels)) {
    target.parcels.add(id);
    if (before.reshaped.includes(id) || after.reshaped.includes(id)) target.reshaped.add(id);
  }
  for (const id of changed(before.buildings, after.buildings))
    target.parcels.add(
      siteParcel(
        sites.find(list => list?.some(site => site.id === id)),
        id,
      ),
    );
  return blockCount(target.blocks) || target.parcels.size ? target : undefined;
}

/** The redrawn quarters with their new role, every other quarter with the role, wealth and district it had. The engine
 * deals the roles of the whole town again when one is chosen by hand, which redrew quarters nobody touched. Districts
 * keep their positions (the blocks name them by index); a quarter leaving a shared district gets its own, at the end. */
export function withOwnDistricts(previous: Layout, fresh: Layout, quarterIds: readonly number[]): Layout {
  const was = previous.structure?.districts,
    now = fresh.structure?.districts;
  if (!was?.length || !now) return fresh;
  const districts = was.slice();
  for (const q of new Set(quarterIds)) {
    const at = districts.findIndex(d => d.quarters.includes(q)),
      old = districts[at],
      own = now.find(d => d.quarters.includes(q));
    if (!own) continue;
    if (!old) districts.push({ ...own, id: districts.length, quarters: [q] });
    else if (['role', 'wealth', 'tissue', 'phase', 'label'].every(key => old[key as keyof typeof old] === own[key as keyof typeof own])) continue;
    else if (old.quarters.length === 1) districts[at] = { ...own, id: old.id, center: old.center, quarters: [q] };
    else {
      districts[at] = { ...old, quarters: old.quarters.filter(other => other !== q) };
      districts.push({ ...own, id: districts.length, center: old.center, quarters: [q] });
    }
  }
  const owner = new Map(districts.flatMap((d, i) => d.quarters.map(q => [q, i] as const)));
  return { ...fresh, structure: { ...fresh.structure!, districts }, programme: fresh.programme && { ...fresh.programme, environment: fresh.programme.environment.map(e => ({ ...e, district: owner.get(fresh.blocks[e.block]?.quarter) })) } };
}

const outlineOf = (entry: string | undefined): string => stable(JSON.parse(entry || '{}').shape);
/** Whether one of the redrawn quarters has a newly pulled (or released) outline. */
export const outlineChanged = (before: TownEditState, after: TownEditState, quarterIds: readonly number[]): boolean => quarterIds.some(q => outlineOf(before.quarters[q]) !== outlineOf(after.quarters[q]));

/** A changed quarter's former and current block indices belong to different plans.
 * Pin the outside cadastral roads, including those used by an earlier local parcel edit. */
export function retainedQuarterPlan(previous: RustTownSnapshot, before: TownEditState, overrides: Record<string, unknown> | undefined): import('../../../rust/bridge/urbanConfig').LayoutConfig['retainedQuarterPlan'] {
  const ids = changed(before.quarters, prints(overrides));
  if (!ids.length || previous.layouts.length !== 1 || !ids.every(id => /^\d+$/.test(id))) return;
  const layout = previous.layouts[0];
  // A split belongs to the native split operation. A pulled outline trims the neighbouring blocks it covers, which
  // `alignQuarterEdit` takes as part of the edit.
  for (const id of ids) {
    const split = (entry: string | undefined) => {
      const { parts, deletedParts } = JSON.parse(entry || '{}');
      return stable([parts, deletedParts]);
    };
    if (split(before.quarters[id]) !== split(stable(overrides?.[id]))) return;
  }
  const quarters = ids.map(Number);
  const selected = new Set(quarters);
  const keep = new Set<number>();
  for (const list of new Set([previous.partitions, previous.programmePartitions, previous.cadastralPartitions])) {
    for (const partition of list ?? []) {
      for (const parcel of partition.parcels) {
        if (selected.has(layout.blocks[parcel.block]?.quarter)) continue;
        for (const contact of parcel.contacts ?? []) keep.add(contact.street);
        if (parcel.access?.street != null) keep.add(parcel.access.street);
      }
      for (const r of partition.programme?.reservations ?? []) if (!selected.has(layout.blocks[r.block]?.quarter)) keep.add(r.street);
    }
  }
  for (const edit of previous.streetEdits ?? [])
    for (const { street } of edit.parts) {
      const at = layout.streets.findIndex(s => s === street || near(s, street));
      if (at >= 0) keep.add(at);
    }
  // The old quarter baseline serves a whole-town replay. This request supplies its actual displayed neighbourhood.
  const source = layout.structure?.quarterBaseline ? { ...layout, structure: { ...layout.structure, quarterBaseline: undefined } } : layout;
  return { layout: source, quarters, keepStreets: [...keep] };
}

/** Deep equality, numbers within `eps` (1 mm for geometry checks, a micrometre for identity reuse). */
function near(a: unknown, b: unknown, eps = 1e-3): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= eps;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
    const x = a as unknown as ArrayLike<number>,
      y = b as unknown as ArrayLike<number>;
    if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b) || x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) > eps) return false;
    return true;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>;
  const kx = Object.keys(x).filter(k => x[k] !== undefined),
    ky = Object.keys(y).filter(k => y[k] !== undefined);
  return kx.length === ky.length && kx.every(k => near(x[k], y[k], eps));
}
/** One element read twice from the engine: its numbers can differ by a rounding of their last digits. */
const exact = (a: unknown, b: unknown): boolean => near(a, b, 1e-6);

/** Whether the run differs from the previous one by what some quarters are used for, and by nothing else. */
export function onlyUseChanged(before: TownEditState, after: TownEditState): boolean {
  const same = (a: Record<string, string>, b: Record<string, string>): boolean => !changed(a, b).length,
    rest = (print: string | undefined): string => stable({ ...(print ? (JSON.parse(print) as Record<string, unknown>) : {}), role: undefined });
  return before.rest === after.rest && same(before.blocks, after.blocks) && same(before.parcels, after.parcels) && same(before.buildings, after.buildings) && changed(before.quarters, after.quarters).every(id => rest(before.quarters[id]) === rest(after.quarters[id]));
}

/** Largest change of the wealth of a quarter that leaves its houses as they are. */
const SAME_WEALTH = 0.15;
type DrawnSite = NonNullable<RustTownSnapshot['sites']>[number];
/** The houses of a quarter given another use (`onlyUseChanged`), as they stood when their lot, their culture, their role,
 * their storeys, roofs and walls stay: every use has its own wealth, and the least change of it moves the eaves and the
 * walls of all the houses by some centimetres. They take the use and the wealth of the quarter. */
export function withKeptLooks(previous: RustTownSnapshot, fresh: RustTownSnapshot): DrawnSite[] {
  type Use = { role?: string; wealth?: number; district_role?: string; households?: number; massing?: { floors?: number; roof?: string; wall?: string }[] };
  const use = (site: DrawnSite): Use => (site.programme ?? {}) as Use,
    form = (site: DrawnSite): string => stable([site.function, site.culture, site.preview, use(site).role, use(site).massing?.map(m => [m.floors, m.roof, m.wall])]),
    sites = fresh.sites ?? [],
    asked = new Set(sites.map(site => site.parcel_id)),
    lots = (town: RustTownSnapshot): Map<string, unknown> => new Map((town.partitions ?? []).flatMap(p => p.parcels.flatMap(({ id, shape }) => (id && asked.has(id) ? [[id, shape] as const] : [])))),
    was = lots(previous),
    now = lots(fresh),
    before = new Map<string, DrawnSite | undefined>();
  for (const site of previous.sites ?? []) if (asked.has(site.parcel_id)) before.set(site.id, before.has(site.id) ? undefined : site);
  return sites.map(site => {
    const old = before.get(site.id);
    if (!old || !use(old).massing || form(old) !== form(site) || !near(was.get(site.parcel_id), now.get(site.parcel_id), 0.01)) return site;
    const { wealth, district_role, households } = use(site);
    if (!(Math.abs((use(old).wealth ?? 0.5) - (wealth ?? 0.5)) <= SAME_WEALTH)) return site;
    return { ...old, offset: site.offset, programme: { ...old.programme, district_role, wealth, households } as DrawnSite['programme'] };
  });
}

/** `old` with the items of the target groups taken from `next`, in place (first position of their group), new target
 * groups appended; items outside the target keep their `old` objects, and a target item equal to its predecessor
 * keeps it too (`same`). Returns `old` itself when nothing changed. */
export function spliceByGroup<T>(old: readonly T[], next: readonly T[], group: (item: T) => string, inTarget: (group: string) => boolean, same?: (a: T, b: T) => boolean): T[] {
  const fresh = new Map<string, T[]>(),
    previous = new Map<string, T[]>();
  for (const item of next) {
    const g = group(item);
    if (inTarget(g)) fresh.set(g, [...(fresh.get(g) ?? []), item]);
  }
  for (const item of old) {
    const g = group(item);
    if (inTarget(g)) previous.set(g, [...(previous.get(g) ?? []), item]);
  }
  const placed = new Set<string>(),
    out: T[] = [];
  const put = (g: string): void => {
    placed.add(g);
    const was = previous.get(g) ?? [];
    (fresh.get(g) ?? []).forEach((item, k) => out.push(same && was[k] !== undefined && same(was[k], item) ? was[k] : item));
  };
  for (const item of old) {
    const g = group(item);
    if (!inTarget(g)) out.push(item);
    else if (!placed.has(g)) put(g);
  }
  for (const g of fresh.keys()) if (!placed.has(g)) put(g);
  return out.length === old.length && out.every((item, i) => item === old[i]) ? (old as T[]) : out;
}

const blockGeometry = (block: Layout['blocks'][number] | undefined) => block && [block.shape, block.kind, block.quarter];
/** Rebase the retained parcel indices onto the native quarter splice. Rust preserves
 * the ordered exterior blocks and the streets still used outside the selected quarter.
 * Verify both contracts before retaining a single lot or building. With `reshaped`, the pulled outline may have trimmed
 * blocks around it: those (`trimmed`, their new positions) are drawn again with the quarter, all others are kept. */
export function alignQuarterEdit(previous: RustTownSnapshot, fresh: RustTownSnapshot, quarterIds: readonly number[], reshaped = false) {
  const old = previous.layouts[0],
    now = fresh.layouts[0];
  const selected = new Set(quarterIds);
  if (!old || !now || old.key !== now.key || old.quarters.length !== now.quarters.length) throw new Error('The quarter edit could not retain its surrounding town.');
  const outside = (layout: Layout) => layout.blocks.flatMap((block, i) => (selected.has(block.quarter) ? [] : [i]));
  const before = outside(old),
    after = outside(now);
  const blocks = new Map<number, number>();
  const keptBlocks = now.blocks.slice();
  let trimmed: number[] = [];
  if (reshaped) {
    const blockKey = (block: Layout['blocks'][number]) => JSON.stringify([block.quarter, block.kind, block.shape], (_key, v) => (typeof v === 'number' ? Math.round(v * 1000) : v));
    const slots = new Map<string, number[]>();
    for (const id of after) slots.set(blockKey(now.blocks[id]), [...(slots.get(blockKey(now.blocks[id])) ?? []), id]);
    for (const id of before) {
      const next = slots.get(blockKey(old.blocks[id]))?.shift();
      if (next === undefined) continue;
      blocks.set(id, next);
      keptBlocks[next] = old.blocks[id];
    }
    trimmed = [...slots.values()].flat();
  } else if (before.length !== after.length) throw new Error('The quarter edit changed the number of neighbouring blocks.');
  else
    before.forEach((id, i) => {
      const next = after[i];
      if (!near(blockGeometry(old.blocks[id]), blockGeometry(now.blocks[next]))) throw new Error('The quarter edit moved a neighbouring block.');
      blocks.set(id, next);
      keptBlocks[next] = old.blocks[id];
    });
  // The blocks of the quarter that the edit leaves where they were: their lots are read in the new indices.
  const inside = (layout: Layout) => layout.blocks.flatMap((block, i) => (selected.has(block.quarter) ? [i] : [])),
    was = inside(old),
    is = inside(now),
    held = new Map<number, number>();
  if (!reshaped && was.length === is.length)
    was.forEach((id, i) => {
      if (!near(blockGeometry(old.blocks[id]), blockGeometry(now.blocks[is[i]]))) return;
      held.set(id, is[i]);
      if (exact(old.blocks[id], now.blocks[is[i]])) keptBlocks[is[i]] = old.blocks[id];
    });
  // The splice removes local roads and appends new ones. Its retained streets have their
  // original paths/widths; duplicate paths consume distinct slots in their original order.
  const streetKey = (s: Layout['streets'][number]) => JSON.stringify([s.rank, s.role, s.path.map(p => [Math.round(p.x * 1000), Math.round(p.y * 1000)]), s.widths.map(w => Math.round(w * 1000))]);
  const byPath = new Map<string, number[]>();
  now.streets.forEach((s, i) => {
    const key = streetKey(s);
    const ids = byPath.get(key);
    if (ids) ids.push(i);
    else byPath.set(key, [i]);
  });
  const streets = new Map<number, number>();
  const keptStreets = now.streets.slice();
  old.streets.forEach((s, i) => {
    const id = byPath.get(streetKey(s))?.shift();
    if (id !== undefined && near(s, now.streets[id])) {
      streets.set(i, id);
      keptStreets[id] = s;
    }
  });
  const street = (id: number): number => {
    const mapped = streets.get(id);
    if (mapped === undefined) throw new Error('The quarter edit removed a street used by a neighbouring parcel.');
    return mapped;
  };
  const quarters = now.quarters.map((q, i) => {
    if (near(old.quarters[i], q)) return old.quarters[i];
    if (!selected.has(i) && !reshaped) throw new Error('The quarter edit changed a neighbouring outline.');
    return q;
  });
  // The walls stand as they did: their volumes and their moat are not made again.
  const enclosures = now.enclosures?.map((wall, i) => (exact(old.enclosures?.[i], wall) ? old.enclosures![i] : wall));
  const layouts = [{ ...now, streets: keptStreets, blocks: keptBlocks, quarters, ...(enclosures && { enclosures }) }];
  const oldLots = new Set<string>();
  const cache = new Map<Partition[], Partition[]>();
  const align = (list: Partition[] | undefined): Partition[] | undefined => {
    if (!list || !list.length) return list;
    const cached = cache.get(list);
    if (cached) return cached;
    const result = list.map(p => {
      const parcels = p.parcels.map(lot => {
        let block = blocks.get(lot.block);
        if (block === undefined) {
          // This record is removed by id, unless the new one is the same. Its former block index is never compared to new ones.
          if (lot.id) oldLots.add(lot.id);
          block = held.get(lot.block);
          if (block === undefined || [lot.access?.street, ...(lot.contacts ?? []).map(c => c.street)].some(id => id != null && !streets.has(id))) return { ...lot, block: -1 };
        }
        const access = lot.access?.street != null && street(lot.access.street) !== lot.access.street ? { ...lot.access, street: street(lot.access.street) } : lot.access;
        const contacts = lot.contacts?.some(c => street(c.street) !== c.street) ? lot.contacts.map(c => ({ ...c, street: street(c.street) })) : lot.contacts;
        return block === lot.block && access === lot.access && contacts === lot.contacts ? lot : { ...lot, block, access, contacts };
      });
      const pr = p.programme;
      const programme = pr && {
        ...pr,
        environment: pr.environment.flatMap(e => (blocks.has(e.block) ? [{ ...e, block: blocks.get(e.block)! }] : [])),
        reservations: pr.reservations.flatMap(r => (blocks.has(r.block) ? [{ ...r, block: blocks.get(r.block)!, street: street(r.street) }] : [])),
      };
      return { ...p, parcels, programme };
    });
    cache.set(list, result);
    return result;
  };
  const blockEdits = Object.fromEntries(
    Object.entries(previous.editState?.blocks ?? {}).flatMap(([id, edit]) => {
      const [source, part] = id.split('/');
      const index = blocks.get(Number(source));
      return index === undefined ? [] : [[part === undefined ? String(index) : index + '/' + part, edit]];
    }),
  );
  const baseline = { ...previous, editState: previous.editState && { ...previous.editState, blocks: blockEdits }, layouts, partitions: align(previous.partitions), cadastralPartitions: align(previous.cadastralPartitions), programmePartitions: align(previous.programmePartitions) };
  // Use fresh-block coordinates for both halves of editTarget, but compare the actual
  // previous district assignments for a role/wealth transfer.
  const addressed = [{ ...old, blocks: now.blocks }];
  return { baseline, layouts, oldLots, addressed, trimmed };
}

/** Retained layouts with the fresh target blocks and quarters, or why they cannot be kept (geometry changed outside). */
function mergeLayouts(previous: Layout[], fresh: Layout[], blocks: TownBlocks): Layout[] | string {
  if (previous === fresh) return previous;
  if (previous.length !== fresh.length) return 'the plan has another number of layouts';
  const out: Layout[] = [];
  for (let n = 0; n < fresh.length; n++) {
    const old = previous[n],
      now = fresh[n];
    if (old === now) {
      out.push(old);
      continue;
    }
    if (old.key !== now.key || old.blocks.length !== now.blocks.length || old.quarters.length !== now.quarters.length) return 'the blocks or quarters were recomposed';
    const own = blocks.get(old.key) ?? new Set<number>(),
      quarters = new Set([...own].flatMap(b => [old.blocks[b]?.quarter, now.blocks[b]?.quarter]));
    const streetGeometry = (streets: Layout['streets']) => streets.map(street => [street.path, street.widths, street.rank, street.role]);
    if (old.streets !== now.streets && !near(streetGeometry(old.streets), streetGeometry(now.streets))) return 'streets changed outside the edit';
    for (let b = 0; b < old.blocks.length; b++) if (!own.has(b) && !near(blockGeometry(old.blocks[b]), blockGeometry(now.blocks[b]))) return `block ${b} changed outside the edit`;
    for (let q = 0; q < old.quarters.length; q++) if (!quarters.has(q) && !near(old.quarters[q].shape, now.quarters[q].shape)) return `quarter ${q} changed outside the edit`;
    const merged: Layout = {
      ...now,
      streets: old.streets,
      blocks: now.blocks.map((block, b) => (!own.has(b) || exact(old.blocks[b], block) ? old.blocks[b] : block)),
      quarters: now.quarters.map((quarter, q) => (!quarters.has(q) || exact(old.quarters[q], quarter) ? old.quarters[q] : quarter)),
    };
    out.push(exact(old, merged) ? old : merged);
  }
  return out.every((layout, i) => layout === previous[i]) ? previous : out;
}

function mergeProgramme(old: UrbanProgramme | undefined, now: UrbanProgramme | undefined, lots: Set<string>, blocks: Set<number> | undefined, parcelIds: Set<string | undefined>): UrbanProgramme | undefined {
  if (!old || !now || old === now) return now;
  // A programme without allocations (an engine reply that only carries demands) has nothing to merge.
  if (!old.allocations || !now.allocations) return now;
  const allocations = spliceByGroup(
    old.allocations,
    now.allocations,
    a => a.parcelId,
    id => lots.has(id),
    exact,
  );
  const own = (block: number): boolean => !!blocks?.has(block);
  const adjacency = [...old.adjacency.filter(a => !lots.has(a.a) && !lots.has(a.b)), ...now.adjacency.filter(a => (lots.has(a.a) || lots.has(a.b)) && parcelIds.has(a.a) && parcelIds.has(a.b))];
  // The engine reads the environment by block index.
  const oldEnvironment = new Map(old.environment.map(entry => [entry.block, entry]));
  const environment = now.environment.map(entry => (own(entry.block) ? entry : (oldEnvironment.get(entry.block) ?? entry)));
  const reservations = [...old.reservations.filter(r => !own(r.block)), ...now.reservations.filter(r => own(r.block))];
  // Demand totals follow the merged allocations; no other allocation changes.
  const capacity = (list: UrbanProgramme['allocations'], id: string): number => list.reduce((n, a) => (a.demandId === id ? n + a.capacity : n), 0);
  const known = new Set(now.demands.map(d => d.id));
  const demands = [
    ...now.demands.map(d => {
      const delta = capacity(allocations, d.id) - capacity(now.allocations, d.id);
      if (Math.abs(delta) < 1e-9) return d;
      const parcelCapacity = Math.max(0, d.parcelCapacity + delta);
      return { ...d, parcelCapacity, deficit: Math.max(0, d.requested - parcelCapacity) };
    }),
    ...old.demands.filter(d => !known.has(d.id) && allocations.some(a => a.demandId === d.id)),
  ];
  return { ...now, allocations, adjacency, environment, reservations, demands };
}

function mergePartitions(previous: Partition[] | undefined, fresh: Partition[] | undefined, lots: Set<string>, blocks: TownBlocks): Partition[] | undefined {
  // Engine-held markers (empty) and differently keyed lists are not merged.
  if (!previous || !fresh || previous === fresh || previous.length !== fresh.length || !fresh.length) return fresh;
  return fresh.map(now => {
    const old = previous.find(partition => partition.key === now.key);
    if (!old || old === now) return now;
    const parcels = spliceByGroup(
      old.parcels,
      now.parcels,
      parcel => parcel.id ?? '',
      id => lots.has(id),
      exact,
    );
    return { ...now, parcels, programme: mergeProgramme(old.programme, now.programme, lots, blocks.get(now.key), new Set(parcels.map(p => p.id))) };
  });
}

function mergeScene(old: PlacementBatch | undefined, now: PlacementBatch | undefined, lots: Set<string>): PlacementBatch | undefined {
  if (!old || !now || old === now) return now;
  const inTarget = (id: string): boolean => lots.has(id);
  const materials = new Map((old.materials ?? []).map(material => [material.id, material]));
  for (const material of now.materials ?? []) if (!materials.has(material.id)) materials.set(material.id, material);
  const archives = old.plan_archives || now.plan_archives ? { ...old.plan_archives, ...now.plan_archives } : undefined;
  return {
    ...now,
    buildings: spliceByGroup(old.buildings, now.buildings, b => b.parcel_id, inTarget),
    refusals: spliceByGroup(old.refusals, now.refusals, r => r.parcel_id, inTarget),
    open_spaces: spliceByGroup(old.open_spaces, now.open_spaces, s => s.parcel_id, inTarget),
    materials: [...materials.values()],
    ...(archives ? { plan_archives: archives } : {}),
  };
}

/** Lots a target covers on both sides: its lots and their split parts, every lot of its blocks, and for a reshaped
 * lot the lots of its block whose outline changed (the neighbours that gave up or took back ground). */
function targetLots(previous: RustTownSnapshot, fresh: RustTownSnapshot, target: EditTarget): Set<string> {
  const lots = new Set(target.parcels),
    source = (id: string): string => id.replace(/\/part-\d+$/, '');
  const lists = [previous.partitions, fresh.partitions, previous.cadastralPartitions, fresh.cadastralPartitions, previous.programmePartitions, fresh.programmePartitions];
  for (const list of lists) for (const partition of list ?? []) for (const parcel of partition.parcels) if (parcel.id && (target.blocks.get(partition.key)?.has(parcel.block) || target.parcels.has(source(parcel.id)))) lots.add(parcel.id);
  if (target.reshaped.size) {
    type Lot = { block: string; shape: unknown };
    const index = (list: Partition[] | undefined): Map<string, Lot> => new Map((list ?? []).flatMap(partition => partition.parcels.flatMap(parcel => (parcel.id ? [[parcel.id, { block: `${partition.key}:${parcel.block}`, shape: parcel.shape }] as const] : []))));
    const before = index(previous.cadastralPartitions ?? previous.partitions),
      after = index(fresh.cadastralPartitions ?? fresh.partitions);
    const blocks = new Set([...lots].flatMap(id => (target.reshaped.has(source(id)) ? [before.get(id)?.block, after.get(id)?.block] : [])));
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const a = before.get(id),
        b = after.get(id);
      if ((blocks.has(a?.block) || blocks.has(b?.block)) && (!a || !b || !near(a.shape, b.shape))) lots.add(id);
    }
  }
  return lots;
}

/** Resolve block identity before scoping any later work. Reuse this decision when installing the delta. */
export function retainedEditLayouts(previous: RustTownSnapshot, fresh: RustTownSnapshot, target: EditTarget): Layout[] | string {
  const structural = (s: RustTownSnapshot): boolean => s.layouts.some(layout => layout.config?.blockEdits) || [s.partitions, s.cadastralPartitions, s.programmePartitions].some(list => list?.some(partition => partition.prepared));
  if (structural(previous) || structural(fresh)) return 'structural block edits re-index the blocks';
  return mergeLayouts(previous.layouts, fresh.layouts, target.blocks);
}

/** Share of the lots outside the target whose outline is not in the previous town: a result shown whole is only worth a
 * warning when it changed the town around the edit, not when its blocks were numbered again. */
export function changedOutside(previous: RustTownSnapshot, fresh: RustTownSnapshot, target: EditTarget): number {
  const own = targetLots(previous, fresh, target),
    print = (parcel: Partition['parcels'][number]): string => JSON.stringify(parcel.shape.outer.map(p => [Math.round(p.x * 100), Math.round(p.y * 100)])),
    lots = (town: RustTownSnapshot) => (town.partitions ?? []).flatMap(partition => partition.parcels.filter(parcel => !parcel.id || !own.has(parcel.id)));
  const before = new Set(lots(previous).map(print)),
    after = lots(fresh);
  return after.length ? after.filter(parcel => !before.has(print(parcel))).length / after.length : 0;
}

/** Keep the previous objects outside the target, or the full result when the plan changed outside it. */
export function mergeEditTarget(previous: RustTownSnapshot, fresh: RustTownSnapshot, target: EditTarget, layouts = retainedEditLayouts(previous, fresh, target)): { snapshot: RustTownSnapshot; lots?: Set<string>; reason?: string } {
  if (typeof layouts === 'string') return { snapshot: fresh, reason: layouts };
  const lots = targetLots(previous, fresh, target);
  const sites =
    previous.sites && fresh.sites
      ? spliceByGroup(
          previous.sites,
          fresh.sites,
          site => site.parcel_id,
          id => lots.has(id),
          exact,
        )
      : fresh.sites;
  const baseline =
    previous.houseBaseline && fresh.houseBaseline
      ? {
          key: fresh.houseBaseline.key,
          originals: { ...Object.fromEntries(Object.entries(previous.houseBaseline.originals).filter(([, original]) => !lots.has(original.parcelId))), ...Object.fromEntries(Object.entries(fresh.houseBaseline.originals).filter(([, original]) => lots.has(original.parcelId))) },
        }
      : fresh.houseBaseline;
  const snapshot: RustTownSnapshot = {
    ...fresh,
    layouts,
    compositionLayouts: fresh.compositionLayouts === fresh.layouts ? layouts : fresh.compositionLayouts,
    // The sources of the streets this town holds: those of the fresh plan differ by a hair from the retained ones, and the
    // next street drawn would find every street of the town moved.
    roadSources: layouts === fresh.layouts ? fresh.roadSources : urbanRoadSources(layouts, fresh.streetEdits ?? []),
    partitions: mergePartitions(previous.partitions, fresh.partitions, lots, target.blocks),
    cadastralPartitions: mergePartitions(previous.cadastralPartitions, fresh.cadastralPartitions, lots, target.blocks),
    programmePartitions: mergePartitions(previous.programmePartitions, fresh.programmePartitions, lots, target.blocks),
    sites,
    // Site offsets belong to the engine run that produced them. A merged list keeps its display objects and has no native query.
    siteQuery: sites === fresh.sites ? fresh.siteQuery : undefined,
    requests:
      previous.requests && fresh.requests
        ? spliceByGroup(
            previous.requests,
            fresh.requests,
            request => request.parcel_id,
            id => lots.has(id),
          )
        : fresh.requests,
    scene: mergeScene(previous.scene, fresh.scene, lots),
    houseBaseline: baseline,
  };
  return { snapshot, lots };
}
