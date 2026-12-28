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
export function removeModel(storage: Storage, name: string) {
  storage.removeItem(scopeKey + name);
}
export function instantiate(storage: Storage, id: string, role: string, culture: string, seed: number) {
  if (!id.startsWith(copyKey) || !localModels(storage, culture).some(m => m.id === id && m.role === role)) throw Error('Model unavailable');
  const d = readDesign(storage.getItem(id)!);
  d.culture = culture;
  d.variant = id;
  d.seed = seed;
  return d;
}
