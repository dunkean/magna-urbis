/**
 * The last maps drawn in this browser, kept when another one starts, so that a reload or a new map loses nothing. An
 * entry holds what the autosave holds (recipe, edits, displayed map, view) with a small picture; the oldest one goes.
 */
import type { SavedRecipe } from './autosave';

export interface RecentMap {
  id: string;
  name: string;
  savedAt: number;
  /** Data URL of the overview. */
  picture?: string;
}
type Entry = RecentMap & { recipe: SavedRecipe };
const DB = 'magna-urbis.v2.recent-maps',
  CARDS = 'cards',
  RECIPES = 'recipes';
export const RECENT_MAPS = 4;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(CARDS, { keyPath: 'id' });
      request.result.createObjectStore(RECIPES);
    };
    request.onerror = request.onblocked = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
async function run<T>(mode: IDBTransactionMode, work: (cards: IDBObjectStore, recipes: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction([CARDS, RECIPES], mode),
        request = work(transaction.objectStore(CARDS), transaction.objectStore(RECIPES));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** Newest first; none when the browser refuses its storage. */
export async function recentMaps(): Promise<RecentMap[]> {
  try {
    return ((await run<RecentMap[]>('readonly', cards => cards.getAll())) ?? []).sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}
export const recentRecipe = (id: string): Promise<SavedRecipe | undefined> => run<SavedRecipe>('readonly', (_cards, recipes) => recipes.get(id));
export const forgetMap = (id: string): Promise<unknown> =>
  run('readwrite', (cards, recipes) => {
    cards.delete(id);
    recipes.delete(id);
  });

/** Keeps a map. A full disk takes the oldest ones away until it fits; false when it never does. */
export async function keepMap({ recipe, ...card }: Entry): Promise<boolean> {
  try {
    const others = (await recentMaps()).filter(other => other.id !== card.id);
    for (const old of others.splice(RECENT_MAPS - 1)) await forgetMap(old.id);
    for (;;) {
      try {
        await run('readwrite', (cards, recipes) => {
          recipes.put(recipe, card.id);
          cards.put(card);
        });
        return true;
      } catch (error) {
        const oldest = others.pop();
        if (!oldest) throw error;
        await forgetMap(oldest.id);
      }
    }
  } catch (error) {
    console.info('Map not kept:', error);
    return false;
  }
}
