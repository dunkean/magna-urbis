/**
 * The towns opened from an Azgaar link and edited here, kept in this browser so that the same link opens them again.
 * An entry is a project file (.muproj). Its town is known by the link's seed, which FMG makes of its map seed and its
 * burg id: renaming the burg or changing its population does not lose the town. Nothing is evicted.
 */
export interface LinkedTown {
  id: string;
  seed: string;
  /** Azgaar's data when the town was edited, or when the user last chose this version over newer data. */
  source: string;
  savedAt: number;
  project: Blob;
}
const DB = 'magna-urbis.v2.linked-towns',
  STORE = 'towns';

function run<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('seed', 'seed');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result,
        transaction = db.transaction(STORE, mode),
        result = request(transaction.objectStore(STORE));
      transaction.oncomplete = () => {
        db.close();
        resolve(result.result);
      };
      transaction.onerror = transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}

/** The saved versions of a town, newest first; none when the browser refuses its storage. */
export async function linkedTowns(seed: string): Promise<LinkedTown[]> {
  try {
    const towns = await run<LinkedTown[]>('readonly', store => store.index('seed').getAll(seed));
    return towns.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}
export const saveLinkedTown = (town: LinkedTown) => run('readwrite', store => store.put(town));
export const deleteLinkedTown = (id: string) => run('readwrite', store => store.delete(id));

/** The version a link opens without asking: the only one, edited from the very data the link carries. */
export function obviousTown(towns: readonly LinkedTown[], source: string): LinkedTown | undefined {
  return towns.length === 1 && towns[0].source === source ? towns[0] : undefined;
}

/** What makes two recipes different towns. The look, the engine and the clock are not edits. */
export function townRecipe(settings: object, mods: readonly unknown[]): string {
  const { appearance: _look, runtime: _engine, scene: _clock, ...recipe } = settings as Record<string, unknown>;
  return JSON.stringify([recipe, mods], (_key, value) => (ArrayBuffer.isView(value) ? value.byteLength : value));
}
