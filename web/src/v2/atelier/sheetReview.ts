// Freeze the sample across roles, cultures and wealth. Never resample a duplicate or failed case.
export const sheetSeeds = [631, 1763, 3251, 4789, 7919] as const;
export const round = 'atelier-12';
export type Verdict = 'ok' | 'fix' | 'todo';
export interface Decision {
  culture: string;
  wealth: number;
  role: string;
  seed: number;
  status: Verdict;
  comment: string;
  warning?: string;
  at: string;
}
export const cellKey = (role: string, seed: number) => role + '/' + seed;
export function sheetRoles(roles: string[], labels: Record<string, string>, local: Set<string>, query: string, scope: string, reviews: Map<string, Decision>, removed = new Set<string>()) {
  const clean = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const search = clean(query.trim())
    .replace(/^(common|garden)s$/, '$1')
    .replace(/^boat gris?t?mill$/, 'boat_gristmill');
  return roles.filter(role => {
    if ((scope === 'removed') !== removed.has(role)) return false;
    if (search && !clean(role + ' ' + labels[role]).includes(search)) return false;
    if (scope === 'local') return local.has(role);
    if (scope === 'fix' || scope === 'todo') return sheetSeeds.some(seed => (reviews.get(cellKey(role, seed))?.status ?? 'todo') === scope);
    return true;
  });
}

// Keep per-case writes small even for a complete catalogue. A database per
// review round prevents carrying approval into a different generator version.
export function reviewStore() {
  const db = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('mu-sheets-' + round, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('reviews', { keyPath: ['culture', 'wealth', 'role', 'seed'] });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
  return {
    async read(culture?: string, wealth = 55): Promise<Decision[]> {
      const data = await db;
      const range = culture ? IDBKeyRange.bound([culture, wealth], [culture, wealth, []]) : undefined;
      return new Promise((resolve, reject) => {
        const req = data.transaction('reviews').objectStore('reviews').getAll(range);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },
    async save(entry: Decision) {
      const data = await db;
      return new Promise<void>((resolve, reject) => {
        const tx = data.transaction('reviews', 'readwrite');
        const store = tx.objectStore('reviews');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        if (entry.status === 'todo' && !entry.comment) store.delete([entry.culture, entry.wealth, entry.role, entry.seed]);
        else store.put(entry);
      });
    },
  };
}
