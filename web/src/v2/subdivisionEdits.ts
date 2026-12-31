import type { V2Settings } from './contracts';
import type { QuarterOverride } from '../../../rust/bridge/urbanConfig';
import { rerollSeed } from '../../../rust/bridge/generationSeed';
import { mergedOutline, type LotShape } from './parcelMerge';

/** Choosing a grid can otherwise repartition the whole plan before the engine
 * identifies the selected quarter. Request a local structural draw and store
 * its index with the choice so that reload and replay use the same streets. */
export function quarterDrawing(previous: QuarterOverride | undefined, edit: QuarterOverride): QuarterOverride {
  if (edit.tissue !== 'grid' || previous?.tissue === 'grid' || edit.salt != null || edit.shape || edit.parts || edit.deleted) return edit;
  // Use the second local draw. In the 1,200-person pal fixture the first
  // trims the neighbouring market boundary and is rightly refused.
  return { ...edit, salt: 2 };
}

export interface SubdivisionChildren {
  blocks?: readonly string[];
  parcels: readonly string[];
  requests: readonly string[];
}
/** Explicit propagation discards lower overrides so every child inherits this scope. */
export function resetSubdivisionChildren(settings: V2Settings, key: string, kind: 'quarter' | 'block' | 'parcel', children: SubdivisionChildren): void {
  const scope = settings.urban?.local?.[key];
  if (kind === 'quarter') for (const id of children.blocks ?? []) if (scope?.parcels?.overrides?.blocks) delete scope.parcels.overrides.blocks[id];
  if (kind !== 'parcel')
    for (const id of children.parcels) {
      if (scope?.parcels?.overrides?.parcels) delete scope.parcels.overrides.parcels[id];
    }
  for (const id of children.requests)
    if (settings.urban?.buildings) {
      delete settings.urban.buildings[`${key}/${id}`];
      delete settings.urban.buildings[id];
    }
}
/** Explicit child seeds reroll too; recipes, materials and style pins stay intact. */
export function rerollSubdivisionBuildings(settings: V2Settings, key: string, children: SubdivisionChildren): void {
  settings.urban ??= { backend: settings.runtime?.backend ?? 'rust' };
  const edits = (settings.urban.buildings ??= {});
  for (const id of children.requests) {
    const own = edits[`${key}/${id}`] ?? edits[id] ?? {};
    edits[`${key}/${id}`] = { ...own, seed: rerollSeed(String(own.seed ?? `${settings.options.seed}/${id}`), ['house']) };
  }
}

export type SubdivisionKind = 'quarter' | 'block' | 'parcel';
/** One area of a selection: its saved edit id, its index in the town layer, its outline, the area that holds it (the
 * block of a parcel, the quarter of a block: a merge stays inside it) and the map point that picked it. */
export interface SelectedArea {
  id: string;
  index: number;
  shape: LotShape;
  parent: number;
  point: { x: number; y: number };
}
/** The areas selected together (Shift+click): one town, one level. The first one is the merge target. */
export interface AreaSelection {
  key: string;
  kind: SubdivisionKind;
  items: SelectedArea[];
}
/** Shift+click: adds an area to a selection of the same town and level, or removes it when already selected. Another
 * town or level starts a new selection. */
export function extendSelection(current: AreaSelection | undefined, key: string, kind: SubdivisionKind, item: SelectedArea): AreaSelection {
  if (!current || current.key !== key || current.kind !== kind) return { key, kind, items: [item] };
  return { key, kind, items: current.items.some(x => x.id === item.id) ? current.items.filter(x => x.id !== item.id) : [...current.items, item] };
}
/** Why a selection cannot be merged (a message key), or undefined. The engine merges lots (a lot outline grown over
 * its neighbours) and blocks (an outline grown over deleted neighbours); it has no quarter merge. */
export function mergeRefusal(selection: AreaSelection): string | undefined {
  const { kind, items } = selection;
  if (items.length < 2) return 'Shift+click at least two areas to merge them.';
  if (kind === 'quarter') return 'Quarters cannot be merged. Merge their blocks or parcels instead.';
  if (new Set(items.map(item => item.parent)).size > 1) return kind === 'parcel' ? 'Pick parcels of the same block: a street separates these lots.' : 'Pick blocks of the same quarter.';
  if (kind === 'block' && items.some(item => item.id.includes('/'))) return 'A part of a split block cannot be merged.';
}
/** The merge a selection would make, computed without writing anything: the future outline of the kept (first) area,
 * or why it is refused and which areas touch none of the others. Picking order does not matter: A, C then B linking
 * them grows A over B, then over C. */
export interface MergePlan {
  outline?: LotShape;
  refusal?: string;
  detached: string[];
}
export function planMerge(settings: V2Settings, selection: AreaSelection): MergePlan {
  const refusal = mergeRefusal(selection);
  if (refusal) return { refusal, detached: [] };
  const { key, kind, items } = selection;
  const [first, ...rest] = items;
  const scope = settings.urban?.local?.[key]?.parcels?.overrides;
  if (kind === 'block' && scope?.blocks?.[first.id]?.parts) return { refusal: 'A part of a split block cannot be merged.', detached: [] };
  const saved = kind === 'parcel' ? scope?.parcels?.[first.id] : scope?.blocks?.[first.id];
  let outline: LotShape = saved?.shape ?? first.shape,
    pending = rest;
  while (pending.length) {
    const left: SelectedArea[] = [];
    for (const item of pending) {
      const grown = mergedOutline(outline, item.shape);
      if (grown) outline = grown;
      else left.push(item);
    }
    if (left.length === pending.length) return { refusal: 'These areas do not touch: select areas that share a side.', detached: left.map(item => item.id) };
    pending = left;
  }
  return { outline, detached: [] };
}
/** Merges the selected areas into the first one: its outline grows over the others, one touching area at a time. A
 * lot keeps its id and use (the engine absorbs the covered lots, whose edits are dropped); a block takes the land of
 * its neighbours, which are deleted. Returns the merged outline, or undefined (nothing written) when an area touches
 * none of the others. `children` lists the lots and building requests of the absorbed areas (blocks: of every area),
 * whose overrides are reset so the merged area is cut afresh. */
export function mergeSubdivisions(settings: V2Settings, selection: AreaSelection, children: SubdivisionChildren, role?: string): LotShape | undefined {
  const { key, kind, items } = selection;
  const { outline } = planMerge(settings, selection);
  if (!outline) return;
  const [first, ...rest] = items;
  settings.urban ??= { backend: settings.runtime?.backend ?? 'rust' };
  const local = ((settings.urban.local ??= {})[key] ??= {});
  const overrides = ((local.parcels ??= {}).overrides ??= {});
  if (kind === 'parcel') {
    const entries = (overrides.parcels ??= {});
    const own = (entries[first.id] ??= {});
    own.shape = outline;
    if (!own.role && !own.function && role) own.role = role;
    for (const item of rest) delete entries[item.id];
    resetSubdivisionChildren(settings, key, 'parcel', children);
  } else {
    const entries = (overrides.blocks ??= {});
    entries[first.id] = { ...entries[first.id], shape: outline };
    for (const item of rest) entries[item.id] = { deleted: true };
    resetSubdivisionChildren(settings, key, 'block', children);
  }
  return outline;
}

/** One local edit as a transaction: `next` (a copy edited away from the project) becomes the settings for the run; a
 * run that is refused, cancelled or throws puts the previous settings back, unless something else replaced them
 * meanwhile (a loaded project is never overwritten). Resolves with the run's success. */
export async function runSettingsTransaction(host: { get(): V2Settings; set(settings: V2Settings): void }, next: V2Settings, run: () => Promise<boolean>): Promise<boolean> {
  const previous = host.get();
  host.set(next);
  let ok = false,
    failure: unknown;
  try {
    ok = await run();
  } catch (e) {
    failure = e;
  }
  if (!ok && host.get() === next) host.set(previous);
  if (failure !== undefined) throw failure;
  return ok;
}

/** Undo of a validated local edit of one town: its local urban scope and its building edits as they were `before`;
 * other towns and every other setting keep their current value. */
export function restoreTownEdits(settings: V2Settings, before: V2Settings, key: string): void {
  settings.urban ??= { backend: settings.runtime?.backend ?? 'rust' };
  const local = before.urban?.local?.[key];
  if (local) (settings.urban.local ??= {})[key] = structuredClone(local);
  else if (settings.urban.local) delete settings.urban.local[key];
  const was = before.urban?.buildings ?? {},
    now = (settings.urban.buildings ??= {});
  for (const id of Object.keys(now)) if (!(id in was) && id.startsWith(`${key}/`)) delete now[id];
  for (const [id, edit] of Object.entries(was)) if (!(id in now) || id.startsWith(`${key}/`)) now[id] = structuredClone(edit);
}
