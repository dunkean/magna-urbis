import type { V2Settings } from './contracts';
import type { LabelEdit } from './mapLabels';

/**
 * Toponym overrides are user edits of the project, stored in the existing naming records:
 * - a settlement name lives in `naming.places[settlementKey]` (the generator uses it as the place's name);
 * - any other toponym lives in `naming.labels[nameEntryId].text` (applied after generation);
 * - visibility is `naming.labels[id].hidden` (true hidden, false always shown, absent automatic).
 * Stable name-entry ids and settlement keys let project files and share codes restore the authored names.
 */
export const TOPONYM_MAX_LENGTH = 200;

/** Export only the literal names set by the user. Styling, pins and generated variants stay in the project. */
export function manualNames({ naming }: Pick<V2Settings, 'naming'>) {
  const places = Object.fromEntries(Object.entries(naming?.places ?? {}).filter(([, name]) => name.trim()));
  const labels = Object.fromEntries(Object.entries(naming?.labels ?? {}).flatMap(([id, edit]) => (edit.text?.trim() ? [[id, { text: edit.text }]] : [])));
  return { format: 'magna-urbis-v2-names', version: 1, places, labels };
}
export type ToponymVisibility = 'auto' | 'show' | 'hide';
/** Label kinds whose name is attached to a native city object without a generated name entry. */
const OBJECT_KINDS = new Set(['quarter', 'parcel', 'building']);

export interface ToponymTarget {
  id: string;
  /** Settlement key when the label names a settlement: its name goes through `naming.places`. */
  town?: string;
  /** Candidate kind (free label, quarter, parcel, building, river…). */
  kind?: string;
}

const labels = (settings: V2Settings): Record<string, LabelEdit> => {
  settings.naming ??= {};
  return (settings.naming.labels ??= {});
};
function prune(settings: V2Settings, id: string): void {
  const map = settings.naming?.labels;
  const edit = map?.[id];
  if (!map || !edit) return;
  if (!edit.text && !edit.anchor && !edit.style && !edit.description && !edit.activity && edit.hidden === undefined) delete map[id];
}
const clean = (text: string): string => text.replace(/\s+/g, ' ').trim().slice(0, TOPONYM_MAX_LENGTH);

/** The user's literal name for this toponym, if any. */
export function toponymOverride(settings: V2Settings, target: ToponymTarget): string | undefined {
  return (target.town ? settings.naming?.places?.[target.town] : undefined) ?? settings.naming?.labels?.[target.id]?.text ?? undefined;
}
export function hasToponymOverride(settings: V2Settings, target: ToponymTarget): boolean {
  if (target.id.startsWith('free:')) return false;
  const n = settings.naming;
  return !!(target.town && n?.places?.[target.town]) || !!n?.labels?.[target.id]?.text || !!n?.features?.[target.id] || !!n?.variations?.[`feature:${target.id}`];
}

/** Rename a toponym. Empty text is refused (returns false; the caller shows the previous name again).
 * Typing exactly the generated name clears the override instead of storing a copy. */
export function renameToponym(settings: V2Settings, target: ToponymTarget, text: string, generated?: string, mode: LabelEdit['mode'] = 'label'): boolean {
  const value = clean(text);
  if (!value) return false;
  if (generated !== undefined && value === generated && !target.id.startsWith('free:')) {
    resetToponymName(settings, target);
    return true;
  }
  if (target.town) {
    settings.naming ??= {};
    (settings.naming.places ??= {})[target.town] = value;
    // One store per settlement: a stale label text would otherwise shadow the place name.
    const edit = settings.naming.labels?.[target.id];
    if (edit) {
      delete edit.text;
      delete edit.mode;
      prune(settings, target.id);
    }
    return true;
  }
  const edit: LabelEdit = { ...labels(settings)[target.id], text: value, mode };
  if (target.id.startsWith('free:')) edit.kind = 'free';
  else if (target.kind && OBJECT_KINDS.has(target.kind)) edit.kind ??= target.kind as LabelEdit['kind'];
  labels(settings)[target.id] = edit;
  return true;
}

/** Restore the generated name for the current culture and language; visibility, position and style stay. */
export function resetToponymName(settings: V2Settings, target: ToponymTarget): void {
  const n = settings.naming;
  if (!n) return;
  if (target.town && n.places) delete n.places[target.town];
  const edit = n.labels?.[target.id];
  if (edit) {
    delete edit.text;
    delete edit.mode;
    prune(settings, target.id);
  }
  if (n.features) delete n.features[target.id];
  if (n.variations) delete n.variations[`feature:${target.id}`];
}

/** Another plan of a town: the names given to its quarters, blocks and lots go with the ones they named, and those of its
 * buildings unless some are protected. The town keeps its own. */
export function dropPartNames(settings: V2Settings, town: string, keepBuildings: boolean): void {
  const map = settings.naming?.labels,
    key = encodeURIComponent(town),
    hosts = [`free:entity:${key}:`, `urban:${key}:`, town === 'main' ? 'classic:' : `classic:${key}:`],
    kinds = ['quarter:', 'block:', 'parcel:', ...(keepBuildings ? [] : ['building:'])];
  for (const id of Object.keys(map ?? {})) if (hosts.some(host => id.startsWith(host) && kinds.some(kind => id.startsWith(kind, host.length)))) delete map![id];
}

export function toponymHidden(settings: V2Settings, id: string): boolean {
  return toponymVisibility(settings, id) === 'hide';
}

export function toponymVisibility(settings: V2Settings, id: string): ToponymVisibility {
  const hidden = settings.naming?.labels?.[id]?.hidden;
  return hidden === undefined ? 'auto' : hidden ? 'hide' : 'show';
}

export function resetToponymAnchor(settings: V2Settings, id: string): void {
  const edit = settings.naming?.labels?.[id];
  if (!edit || id.startsWith('free:')) return;
  delete edit.anchor;
  prune(settings, id);
}

export function nextToponymVisibility(current: ToponymVisibility, drawn: boolean | undefined): 'show' | 'hide' {
  return current === 'show' || (current === 'auto' && drawn === true) ? 'hide' : 'show';
}

export function setToponymVisibility(settings: V2Settings, target: ToponymTarget, visibility: ToponymVisibility): void {
  setToponymHidden(settings, target, visibility === 'auto' ? undefined : visibility === 'hide');
}
/** The visibility choice is independent of where the map last drew the name. */
export function setToponymHidden(settings: V2Settings, target: ToponymTarget, hidden: boolean | undefined): void {
  if (hidden === undefined) {
    const edit = settings.naming?.labels?.[target.id];
    if (edit) {
      delete edit.hidden;
      prune(settings, target.id);
    }
    return;
  }
  const edits = labels(settings);
  edits[target.id] = { ...edits[target.id], hidden };
}

export function toggleToponymVisibility(settings: V2Settings, target: ToponymTarget, drawn?: boolean): void {
  setToponymVisibility(settings, target, nextToponymVisibility(toponymVisibility(settings, target.id), drawn));
}
