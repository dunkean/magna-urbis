/**
 * Group edits of quarters, blocks and parcels (backlog E20–E22, E28), as pure functions over a settings copy:
 * - rectangle and lasso picking of areas of one level (`areasInRegion`);
 * - shared values of a selection, with mixed values shown as such (`groupValues`);
 * - eligibility with an explanation for every excluded area (`groupEligibility`);
 * - a patch that writes only the fields the user changed, on the eligible (and filtered) areas (`applyGroupPatch`);
 * - the affected footprint of an edit (`affectedFootprint`) and its pending fields (`pendingFields`);
 * - geometry validation of a new outline against its siblings (`shapeProblems`);
 * - the deleted areas of a town and their restoration (`deletedAreas`, `restoreArea`).
 * Nothing here touches the page state: the inspector edits a structured clone and commits it through one run.
 */
import polygonClipping from 'polygon-clipping';
import type { V2Settings } from './contracts';
import type { LotShape } from './parcelMerge';
import type { SubdivisionKind } from './subdivisionEdits';
import { pointInRing } from '../gen/geo/poly';

type Pt = { x: number; y: number };

/** The editable fields of each level (shape, parts, deletion and salt have their own commands). */
export const GROUP_FIELDS: Record<SubdivisionKind, readonly string[]> = {
  quarter: ['culture', 'buildingCulture', 'tissue', 'role', 'zone', 'density', 'wealth'],
  block: ['culture', 'role', 'density'],
  parcel: ['culture', 'role', 'function', 'households', 'enclosure'],
};
export const NUMERIC_FIELDS = new Set(['density', 'wealth', 'households']);

type Entries = Record<string, Record<string, unknown>>;
/** The override entries of one level of a town, or undefined when none is saved. */
export function overrideEntries(settings: V2Settings, key: string, kind: SubdivisionKind): Entries | undefined {
  const local = settings.urban?.local?.[key];
  return (kind === 'quarter' ? local?.layout?.overrides?.quarters : kind === 'block' ? local?.parcels?.overrides?.blocks : local?.parcels?.overrides?.parcels) as Entries | undefined;
}
/** The override entries of one level, created on `settings` (a copy) when missing. */
function ensureEntries(settings: V2Settings, key: string, kind: SubdivisionKind): Entries {
  settings.urban ??= { backend: settings.runtime?.backend ?? 'rust' };
  const local = ((settings.urban.local ??= {})[key] ??= {});
  if (kind === 'quarter') return (((local.layout ??= {}).overrides ??= {}).quarters ??= {}) as Entries;
  const overrides = ((local.parcels ??= {}).overrides ??= {});
  return (kind === 'block' ? (overrides.blocks ??= {}) : (overrides.parcels ??= {})) as Entries;
}

/** Area-weighted centre of an outline (its first vertex when degenerate). */
export function ringCentroid(ring: readonly Pt[]): Pt {
  let a = 0,
    x = 0,
    y = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 1) % ring.length],
      c = p.x * q.y - q.x * p.y;
    a += c;
    x += (p.x + q.x) * c;
    y += (p.y + q.y) * c;
  }
  if (Math.abs(a) < 1e-9) return ring[0] ?? { x: 0, y: 0 };
  return { x: x / (3 * a), y: y / (3 * a) };
}
/** The rectangle spanned by two corners, as a ring. */
export const rectangleRing = (a: Pt, b: Pt): Pt[] => [
  { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) },
  { x: Math.max(a.x, b.x), y: Math.min(a.y, b.y) },
  { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) },
  { x: Math.min(a.x, b.x), y: Math.max(a.y, b.y) },
];
/** Areas whose centre lies inside the rectangle or lasso `region`, in their given (deterministic) order. An area
 * with no outline (deleted) is never picked. */
export function areasInRegion<T extends { shape: LotShape }>(items: readonly T[], region: readonly Pt[]): T[] {
  if (region.length < 3) return [];
  return items.filter(item => item.shape.outer.length >= 3 && pointInRing(region as Pt[], ringCentroid(item.shape.outer)));
}

/** A field's value across a selection: one value, or mixed (`values` lists the distinct ones, absent = inherited). */
export interface GroupValue {
  field: string;
  mixed: boolean;
  value?: unknown;
  values: unknown[];
}
export function groupValues(settings: V2Settings, key: string, kind: SubdivisionKind, ids: readonly string[]): GroupValue[] {
  const entries = overrideEntries(settings, key, kind);
  return GROUP_FIELDS[kind].map(field => {
    const seen = ids.map(id => entries?.[id]?.[field]);
    const values = [...new Set(seen.map(v => JSON.stringify(v ?? null)))].map(v => JSON.parse(v) ?? undefined);
    return { field, mixed: values.length > 1, value: values.length === 1 ? values[0] : undefined, values };
  });
}

/** Why an area cannot take a group property edit (a message key), or undefined. */
export function groupExclusion(settings: V2Settings, key: string, kind: SubdivisionKind, id: string): string | undefined {
  const own = overrideEntries(settings, key, kind)?.[id];
  if (own?.deleted) return 'Deleted area: restore it first.';
  if (kind !== 'parcel' && id.includes('/')) return 'A part of a split area keeps the settings of its source.';
  return undefined;
}
export interface GroupEligibility {
  eligible: string[];
  excluded: { id: string; reason: string }[];
}
/** Splits ids into eligible and excluded ones; `filter` (when given) narrows the eligible ones further and names
 * the others as filtered out, so every exclusion is explained. */
export function groupEligibility(settings: V2Settings, key: string, kind: SubdivisionKind, ids: readonly string[], filter?: (id: string) => boolean): GroupEligibility {
  const out: GroupEligibility = { eligible: [], excluded: [] };
  for (const id of ids) {
    const reason = groupExclusion(settings, key, kind, id) ?? (filter && !filter(id) ? 'Outside the type filter.' : undefined);
    if (reason) out.excluded.push({ id, reason });
    else out.eligible.push(id);
  }
  return out;
}

/** The changed fields of a group edit: a value sets the field, `null` returns it to the parent's value. Fields absent
 * from the patch are untouched on every area, so mixed values stay mixed. */
export type GroupPatch = Record<string, string | number | null>;
/** Writes `patch` on the eligible areas of `settings` (a copy); returns the ids written. Unknown fields are refused. */
export function applyGroupPatch(settings: V2Settings, key: string, kind: SubdivisionKind, ids: readonly string[], patch: GroupPatch, filter?: (id: string) => boolean): string[] {
  const allowed = new Set(GROUP_FIELDS[kind]);
  for (const field of Object.keys(patch)) if (!allowed.has(field)) throw new Error(`Unknown ${kind} field: ${field}`);
  if (!Object.keys(patch).length) return [];
  const { eligible } = groupEligibility(settings, key, kind, ids, filter);
  if (!eligible.length) return [];
  const entries = ensureEntries(settings, key, kind);
  for (const id of eligible) {
    const own = { ...(entries[id] ?? {}) };
    for (const [field, value] of Object.entries(patch)) {
      if (value === null || value === '') delete own[field];
      else own[field] = NUMERIC_FIELDS.has(field) ? Number(value) : value;
    }
    if (Object.keys(own).length) entries[id] = own;
    else delete entries[id];
  }
  return eligible;
}
/** Parses one input of the group form: empty = unchanged (undefined), "-" = back to the parent (null). */
export function parseGroupInput(field: string, raw: string): string | number | null | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  if (text === '-') return null;
  if (!NUMERIC_FIELDS.has(field)) return text;
  const n = Number(text);
  if (!Number.isFinite(n)) throw new Error(`Invalid number for ${field}: ${raw}`);
  return n;
}

/** The fields of one override that differ between two states (the pending edits of an open inspector). */
export function pendingFields(before: Record<string, unknown> | undefined, after: Record<string, unknown> | undefined): string[] {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  return [...keys].filter(k => JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])).sort();
}

const area = (s: LotShape) => {
  const ring = (r: readonly Pt[]) => Math.abs(r.reduce((sum, p, i) => sum + p.x * r[(i + 1) % r.length].y - r[(i + 1) % r.length].x * p.y, 0)) / 2;
  return ring(s.outer) - (s.holes ?? []).reduce((sum, h) => sum + ring(h), 0);
};
/** What an edit of some areas touches: their count, total ground, lots and buildings rebuilt, and bounding box. */
export interface Footprint {
  areas: number;
  area: number;
  lots: number;
  buildings: number;
  box?: { minX: number; minY: number; maxX: number; maxY: number };
}
export function affectedFootprint(shapes: readonly LotShape[], lots: number, buildings: number): Footprint {
  const points = shapes.flatMap(s => s.outer);
  const box = points.length
    ? { minX: Math.min(...points.map(p => p.x)), minY: Math.min(...points.map(p => p.y)), maxX: Math.max(...points.map(p => p.x)), maxY: Math.max(...points.map(p => p.y)) }
    : undefined;
  return { areas: shapes.length, area: shapes.reduce((sum, s) => sum + area(s), 0), lots, buildings, box };
}

const toPolygon = (s: LotShape): [number, number][][] => [s.outer, ...(s.holes ?? [])].map(r => r.map(p => [p.x, p.y] as [number, number]));
const overlapArea = (a: LotShape, b: LotShape): number => {
  const multi = polygonClipping.intersection(toPolygon(a), toPolygon(b));
  return multi.reduce((sum, poly) => sum + area({ outer: poly[0].map(([x, y]) => ({ x, y })), holes: poly.slice(1).map(r => r.map(([x, y]) => ({ x, y }))) }), 0);
};
/** Problems of a new outline (message keys): too small, overlapping a sibling it would not absorb, or outside its
 * parent. `minArea` defaults to 4 m²; overlaps under 1 m² are tolerated (snapped sides). */
export function shapeProblems(shape: LotShape, opts: { siblings?: readonly { id: string; shape: LotShape }[]; parent?: LotShape; minArea?: number } = {}): string[] {
  const problems: string[] = [];
  if (shape.outer.length < 3 || shape.outer.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return ['Invalid outline.'];
  if (area(shape) < (opts.minArea ?? 4)) problems.push('The area is too small.');
  if (opts.parent && overlapArea(shape, opts.parent) < area(shape) - 1) problems.push('The outline leaves its parent area.');
  for (const sibling of opts.siblings ?? []) if (sibling.shape.outer.length >= 3 && overlapArea(shape, sibling.shape) > 1) problems.push(`Overlaps ${sibling.id}.`);
  return problems;
}

/** The deleted areas of a town, in a stable order: whole deletions and deleted split pieces. */
export interface DeletedArea {
  kind: SubdivisionKind;
  id: string;
  part?: number;
}
export function deletedAreas(settings: V2Settings, key: string): DeletedArea[] {
  const out: DeletedArea[] = [];
  for (const kind of ['quarter', 'block', 'parcel'] as const) {
    const entries = overrideEntries(settings, key, kind) ?? {};
    for (const id of Object.keys(entries).sort()) {
      const own = entries[id];
      if (own.deleted) out.push({ kind, id });
      for (const part of (own.deletedParts as number[] | undefined) ?? []) out.push({ kind, id, part });
    }
  }
  return out;
}
/** Restores a deleted area (or split piece) on `settings` (a copy); its other settings are kept. False when it was
 * not deleted (nothing written). */
export function restoreArea(settings: V2Settings, key: string, target: DeletedArea): boolean {
  const entries = overrideEntries(settings, key, target.kind),
    own = entries?.[target.id];
  if (!entries || !own) return false;
  const next = { ...own };
  if (target.part !== undefined) {
    const parts = ((own.deletedParts as number[] | undefined) ?? []).filter(p => p !== target.part);
    if (parts.length === ((own.deletedParts as number[] | undefined) ?? []).length) return false;
    if (parts.length) next.deletedParts = parts;
    else delete next.deletedParts;
  } else {
    if (!own.deleted) return false;
    delete next.deleted;
  }
  if (Object.keys(next).length) entries[target.id] = next;
  else delete entries[target.id];
  return true;
}
/** Marks areas deleted on `settings` (a copy): a parcel is absorbed by its neighbour (`merge`) or left as an unbuilt
 * garden; a block or quarter returns to open ground. Their other settings are kept for a later restore. */
export function deleteAreas(settings: V2Settings, key: string, kind: SubdivisionKind, ids: readonly string[], parcelMode: 'merge' | 'garden' = 'merge'): string[] {
  if (!ids.length) return [];
  const entries = ensureEntries(settings, key, kind),
    done: string[] = [];
  for (const id of ids) {
    const own = entries[id] ?? {};
    if (own.deleted) continue;
    entries[id] = { ...own, deleted: kind === 'parcel' ? parcelMode : true };
    done.push(id);
  }
  return done;
}
