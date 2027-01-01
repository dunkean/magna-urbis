import { Rng } from '../../gen/core/rng';
import { readDesign } from './document';
import type { Design } from './types';
export const copyKey = 'mu-atelier:item:';
const scopeKey = 'mu-atelier:scope:';
export type Scope = 'culture' | 'all';
/** The pool references the existing local library. A scope is never exported
 * with the model, so importing a file cannot publish it into the catalogue. */
export function saveModel(storage: Storage, d: Design, scope?: Scope) {
  const name = d.name;
  if (!name.trim() || !d.levels.some(l => l.parts.length)) throw Error('Empty building');
  const item = copyKey + name,
    meta = scopeKey + name;
  const previous = storage.getItem(item);
  storage.setItem(item, JSON.stringify(d));
  try {
    if (scope) storage.setItem(meta, scope);
  } catch (e) {
    if (previous === null) storage.removeItem(item);
    else storage.setItem(item, previous);
    throw e;
  }
}
export function localModels(storage: Storage, culture: string) {
  const result: { id: string; name: string; scope: Scope; role: string }[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(scopeKey)) continue;
    const name = key.slice(scopeKey.length),
      scope = storage.getItem(key);
    if (scope !== 'all' && scope !== 'culture') continue;
    try {
      const item = storage.getItem(copyKey + name);
      if (!item) continue;
      const d = JSON.parse(item);
      if (d.version === 1 && typeof d.role === 'string' && (scope === 'all' || d.culture === culture)) result.push({ id: copyKey + name, name, scope, role: d.role });
    } catch {
      continue;
    }
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}
/** The copies of this browser, offered as models or not. */
export function savedCopies(storage: Storage) {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i)!)
    .filter(key => key.startsWith(copyKey))
    .map(key => key.slice(copyKey.length))
    .sort((a, b) => a.localeCompare(b));
}
/** Keep the copy and take it out of the draws. */
export function unlistModel(storage: Storage, name: string) {
  storage.removeItem(scopeKey + name);
}
export function deleteCopy(storage: Storage, name: string) {
  unlistModel(storage, name);
  storage.removeItem(copyKey + name);
}
export function instantiate(storage: Storage, id: string, role: string, culture: string, seed: number) {
  if (!id.startsWith(copyKey) || !localModels(storage, culture).some(m => m.id === id && m.role === role)) throw Error('Model unavailable');
  const d = readDesign(storage.getItem(id)!);
  d.culture = culture;
  d.variant = id;
  d.seed = seed;
  return d;
}

// Snapshot once per batch. Do not query browser storage or decode a whole
// collection for every city parcel. Keep authored sizes, plans and locks.
export function collection(storage: Storage, culture: string) {
  const groups = new Map<string, { name: string; width: number; depth: number; design: Design }[]>();
  for (const m of localModels(storage, culture)) {
    try {
      const design = readDesign(storage.getItem(m.id)!);
      const points = design.levels.flatMap(l => l.parts.flatMap(p => p.outer));
      if (!points.length) continue;
      const xs = points.map(p => p.x),
        ys = points.map(p => p.y);
      const models = groups.get(design.role) ?? [];
      models.push({ name: m.name, width: Math.max(...xs) - Math.min(...xs), depth: Math.max(...ys) - Math.min(...ys), design });
      groups.set(design.role, models);
    } catch {
      /* Ignore damaged entries without preventing a procedural draw. */
    }
  }
  for (const models of groups.values()) models.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return (role: string, lot: NonNullable<Design['lot']>, seed: number, mixed = false) => {
    const rng = new Rng('collection/' + culture + '/' + role + '/' + seed);
    if (mixed && !rng.chance(0.35)) return;
    let selected: Design | undefined,
      total = 0;
    for (const m of groups.get(role) ?? []) {
      if (m.width > lot.width + 1e-6 || m.depth > lot.depth + 1e-6) continue;
      const weight = 1 / (1 + 6 * Math.abs((m.design.lot?.wealth ?? lot.wealth) - lot.wealth));
      total += weight;
      if (rng.float() * total < weight) selected = m.design;
    }
    if (!selected) return;
    return { ...structuredClone(selected), culture, seed, lot: { ...lot }, variant: mixed ? 'mixed' : 'collection' };
  };
}
