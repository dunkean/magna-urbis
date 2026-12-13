/**
 * Merge of adjacent quarters (E22/E32) on the native quarter overrides.
 *
 * The native engine refuses a quarter outline that absorbs a neighbouring quarter (Rust `edits::outlines`, "would absorb
 * a neighbouring quarter"), so the boundary strategy is "keep": the members keep their outlines and the street between
 * them. Everything else becomes one quarter: one name, one function (role), tissue, culture, density, wealth, zone and
 * architecture written to every member, a choice for each conflicting value, and a choice for the descendants (keep
 * their own edits or let them inherit the merged quarter). The group is saved in the town's local scope
 * (`quarterMerges`), edits of one member propagate to the others, and an unmerge restores the members' own settings.
 */
import type { QuarterOverride } from '../../../rust/bridge/urbanConfig';
import type { V2Settings, V2UrbanControls } from './contracts';
import { resetSubdivisionChildren, type SubdivisionChildren } from './subdivisionEdits';
import type { LotShape } from './parcelMerge';
import { pointInRing } from '../gen/geo/poly';

/** Quarter fields shared by every member of a merged quarter. Structural fields (outline, split, deletion, salt) stay per member. */
export const QUARTER_SHARED_FIELDS = ['role', 'tissue', 'culture', 'density', 'wealth', 'zone', 'buildingCulture', 'houseConfig'] as const;
export type QuarterSharedField = (typeof QUARTER_SHARED_FIELDS)[number];
/** Fields whose different values need an explicit choice before merging. */
export const QUARTER_CHOICE_FIELDS = ['role', 'tissue', 'culture'] as const satisfies readonly QuarterSharedField[];
export type QuarterChoiceField = (typeof QUARTER_CHOICE_FIELDS)[number];

export interface QuarterMergeRecord {
  /** Quarter edit keys; the first one is the kept quarter (its values win by default). */
  members: string[];
  /** Display name of the merged quarter. */
  name: string;
  /** What happened to the descendants of the members at merge time. */
  descendants: 'keep' | 'inherit';
  /** The members' own overrides before the merge (null: none), restored by an unmerge. */
  before: Record<string, QuarterOverride | null>;
}
/** The local urban scope of a town with its saved quarter merges. */
type MergeScope = V2UrbanControls & { quarterMerges?: QuarterMergeRecord[] };

/** One quarter offered to a merge: its edit key, outline, display name and effective values (overrides over the
 * generated district values). */
export interface QuarterCandidate {
  id: string;
  shape: LotShape;
  name: string;
  values: Partial<Pick<QuarterOverride, QuarterSharedField>>;
}
export interface QuarterMergeStrategy {
  name: string;
  descendants: 'keep' | 'inherit';
  /** Chosen value of each conflicting field (absent: the kept quarter's). */
  choices?: Partial<Record<QuarterChoiceField, string>>;
}
export interface QuarterMergePlan {
  refusal?: string;
  /** Members touching none of the others. */
  detached: string[];
  /** Fields whose values differ, with the distinct values in member order. */
  conflicts: Partial<Record<QuarterChoiceField, string[]>>;
}

/** Widest street between two quarters (m): outlines closer than this are adjacent. */
export const QUARTER_CONTACT = 16;

function segmentDistance(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    len = dx * dx + dy * dy;
  const t = len > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
function ringDistance(a: readonly { x: number; y: number }[], b: readonly { x: number; y: number }[]): number {
  let best = Infinity;
  for (const p of a) for (let i = 0; i < b.length; i++) best = Math.min(best, segmentDistance(p, b[i], b[(i + 1) % b.length]));
  return best;
}
/** Two quarter outlines are adjacent when they overlap or a street-wide gap at most separates them. */
export function quartersAdjacent(a: LotShape, b: LotShape, contact = QUARTER_CONTACT): boolean {
  if (!a.outer.length || !b.outer.length) return false;
  if (a.outer.some(p => pointInRing(b.outer, p)) || b.outer.some(p => pointInRing(a.outer, p))) return true;
  return Math.min(ringDistance(a.outer, b.outer), ringDistance(b.outer, a.outer)) <= contact;
}

const scopeOf = (settings: V2Settings, key: string): MergeScope | undefined => settings.urban?.local?.[key] as MergeScope | undefined;
const overridesOf = (settings: V2Settings, key: string): Record<string, QuarterOverride> | undefined => scopeOf(settings, key)?.layout?.overrides?.quarters;
/** The saved merge holding quarter `id` of town `key`. */
export function quarterMergeOf(settings: V2Settings, key: string, id: string): QuarterMergeRecord | undefined {
  return scopeOf(settings, key)?.quarterMerges?.find(record => record.members.includes(id));
}

/** Whether these quarters can merge, and which values need a choice. Writes nothing. */
export function planQuarterMerge(settings: V2Settings, key: string, candidates: readonly QuarterCandidate[]): QuarterMergePlan {
  const conflicts: QuarterMergePlan['conflicts'] = {};
  if (candidates.length < 2) return { refusal: 'Shift+click at least two areas to merge them.', detached: [], conflicts };
  const own = overridesOf(settings, key);
  if (candidates.some(c => c.id.includes('/') || own?.[c.id]?.parts)) return { refusal: 'A part of a split quarter cannot be merged.', detached: [], conflicts };
  if (candidates.some(c => own?.[c.id]?.deleted)) return { refusal: 'Deleted area: restore it first.', detached: [], conflicts };
  // Connected through adjacency (picking order does not matter).
  const reached = new Set([0]);
  for (let grew = true; grew; ) {
    grew = false;
    candidates.forEach((c, i) => {
      if (!reached.has(i) && [...reached].some(j => quartersAdjacent(candidates[j].shape, c.shape))) {
        reached.add(i);
        grew = true;
      }
    });
  }
  const detached = candidates.flatMap((c, i) => (reached.has(i) ? [] : [c.id]));
  if (detached.length) return { refusal: 'These quarters do not touch: select quarters that share a boundary or a street.', detached, conflicts };
  for (const field of QUARTER_CHOICE_FIELDS) {
    const values = [...new Set(candidates.map(c => c.values[field]).filter((v): v is string => typeof v === 'string' && v !== ''))];
    if (values.length > 1) conflicts[field] = values;
  }
  return { detached, conflicts };
}

const sharedOf = (edit: QuarterOverride | undefined): Partial<QuarterOverride> => Object.fromEntries(QUARTER_SHARED_FIELDS.flatMap(field => (edit?.[field] === undefined ? [] : [[field, structuredClone(edit[field])]])));
const withShared = (edit: QuarterOverride | undefined, shared: Partial<QuarterOverride>): QuarterOverride => {
  const out: QuarterOverride = { ...edit };
  for (const field of QUARTER_SHARED_FIELDS) delete out[field];
  return { ...out, ...structuredClone(shared) };
};
const quarterEntries = (settings: V2Settings, key: string): { scope: MergeScope; quarters: Record<string, QuarterOverride> } => {
  settings.urban ??= { backend: settings.runtime?.backend ?? 'rust' };
  const scope = ((settings.urban.local ??= {})[key] ??= {}) as MergeScope;
  const quarters = (((scope.layout ??= {}).overrides ??= {}).quarters ??= {});
  return { scope, quarters };
};
const writeMember = (quarters: Record<string, QuarterOverride>, id: string, edit: QuarterOverride): void => {
  if (Object.values(edit).some(v => v !== undefined)) quarters[id] = edit;
  else delete quarters[id];
};

/** Merges the candidates into one quarter: the shared values (the kept quarter's, the chosen ones for conflicts, any
 * member's explicit value otherwise) are written to every member, the group is saved, and with `inherit` the
 * descendants' overrides are reset. A member of an earlier merge brings its group along. Returns the saved record, or
 * undefined (nothing written) when the plan is refused or a conflict has no valid choice. */
export function mergeQuarters(settings: V2Settings, key: string, candidates: readonly QuarterCandidate[], strategy: QuarterMergeStrategy, children?: SubdivisionChildren): QuarterMergeRecord | undefined {
  const plan = planQuarterMerge(settings, key, candidates);
  if (plan.refusal) return;
  for (const [field, values] of Object.entries(plan.conflicts) as [QuarterChoiceField, string[]][]) {
    const choice = strategy.choices?.[field];
    if (choice !== undefined && !values.includes(choice)) return;
  }
  const { scope, quarters } = quarterEntries(settings, key);
  const earlier = (scope.quarterMerges ?? []).filter(record => record.members.some(id => candidates.some(c => c.id === id)));
  const members = [...new Set([...candidates.map(c => c.id), ...earlier.flatMap(record => record.members)])];
  const before: QuarterMergeRecord['before'] = {};
  for (const record of earlier) Object.assign(before, record.before);
  for (const id of members) if (!(id in before)) before[id] = quarters[id] ? structuredClone(quarters[id]) : null;
  // Kept quarter first, then member order: the first explicit value of each field.
  const shared: Partial<QuarterOverride> = {};
  for (const id of members) for (const [field, value] of Object.entries(sharedOf(quarters[id]))) if (!(field in shared)) (shared as Record<string, unknown>)[field] = value;
  const first = candidates[0];
  for (const field of QUARTER_CHOICE_FIELDS) {
    if (!plan.conflicts[field]) continue;
    const value = strategy.choices?.[field] ?? first.values[field];
    if (value !== undefined) (shared as Record<string, unknown>)[field] = value;
  }
  for (const id of members) writeMember(quarters, id, withShared(quarters[id], shared));
  const record: QuarterMergeRecord = { members, name: strategy.name.trim() || first.name, descendants: strategy.descendants, before };
  scope.quarterMerges = [...(scope.quarterMerges ?? []).filter(r => !earlier.includes(r)), record];
  if (strategy.descendants === 'inherit' && children) resetSubdivisionChildren(settings, key, 'quarter', children);
  return record;
}

/** After an edit of member `id`, every other member takes its shared values (an absent value is cleared everywhere),
 * so the merged quarter stays one editable quarter. Returns the members changed. */
export function syncQuarterMerge(settings: V2Settings, key: string, id: string): string[] {
  const record = quarterMergeOf(settings, key, id);
  if (!record) return [];
  const { quarters } = quarterEntries(settings, key);
  const shared = sharedOf(quarters[id]);
  const changed: string[] = [];
  for (const member of record.members) {
    if (member === id) continue;
    const next = withShared(quarters[member], shared);
    if (JSON.stringify(sharedOf(quarters[member])) === JSON.stringify(shared)) continue;
    writeMember(quarters, member, next);
    changed.push(member);
  }
  return changed;
}

/** Renames a merged quarter. */
export function renameQuarterMerge(settings: V2Settings, key: string, id: string, name: string): boolean {
  const record = quarterMergeOf(settings, key, id);
  if (!record || !name.trim()) return false;
  record.name = name.trim();
  return true;
}

/** Splits the merged quarter back: each member gets its own shared values from before the merge (its current
 * structural fields stay), and the group is removed. Returns the former members. */
export function unmergeQuarters(settings: V2Settings, key: string, id: string): string[] {
  const record = quarterMergeOf(settings, key, id);
  if (!record) return [];
  const { scope, quarters } = quarterEntries(settings, key);
  for (const member of record.members) writeMember(quarters, member, withShared(quarters[member], sharedOf(record.before[member] ?? undefined)));
  scope.quarterMerges = scope.quarterMerges!.filter(r => r !== record);
  if (!scope.quarterMerges.length) delete scope.quarterMerges;
  return record.members;
}

/** Drops members that no longer exist as whole quarters (deleted or split since); a group left with one member ends. */
export function pruneQuarterMerges(settings: V2Settings, key: string, exists: (id: string) => boolean): void {
  const scope = scopeOf(settings, key);
  if (!scope?.quarterMerges) return;
  const own = overridesOf(settings, key);
  scope.quarterMerges = scope.quarterMerges.flatMap(record => {
    const members = record.members.filter(id => exists(id) && !own?.[id]?.deleted && !own?.[id]?.parts);
    return members.length > 1 ? [{ ...record, members }] : [];
  });
  if (!scope.quarterMerges.length) delete scope.quarterMerges;
}
