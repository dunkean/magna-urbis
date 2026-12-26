// Autosave of the current project (settings, manual modifications and the displayed map) and the 2D viewport, so a reload
// gets the page back as a saved project file would. The recipe is plain JSON in localStorage under one key; the map, and a
// recipe too large or holding typed arrays, live in IndexedDB. The tag is the engine version: any other tag is wiped, no migration.
import type { World } from '../gen/types';
import type { V2Settings } from './contracts';
import { V2_ENGINE_VERSION } from './cache';
import { validateSettings, validateModifications, restoreProjectWorld } from './project';
import { insertHTML, registerMessages, translate } from './i18n';
import { generationRunning, onGenerationIdle } from '../render/generationActivity';

const KEY = 'magna-urbis.v2.autosave';
const TAG = `recipe:${V2_ENGINE_VERSION}`;
const WORLD_KEY = 'magna-urbis.v2.autosave.world';
const DELAY_MS = 800;
/** A map is cloned into IndexedDB at most this often by the debounced saves (background village batches replace it
 * every few seconds); hiding the page always stores the latest one. */
const WORLD_INTERVAL_MS = 10_000;
/** Cloning a large map freezes the page (1.5 s for 40 km): it waits for a pause of the hand, LONGEST_WAIT_MS at most. */
const QUIET_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;
/** Share of the time the clones may take. */
const CLONE_SHARE = 0.03;
/** How much older than the recipe a stored state of the same map may be, and still be the one to come back to. */
const EARLIER_MS = 60_000;
export interface SavedUi {
  tab?: string;
}
export interface SavedRecipe {
  settings: V2Settings;
  mods: unknown[];
  /** The project's map as a saved file holds it (before building and label edits are applied): direct edits that the
   * recipe does not replay (rivers, a new settlement's local road, buildings baked by a direct edit) live only here. */
  world?: World;
  /** Written only while a map is displayed (or being restored): it proves that the recipe had been generated. */
  view?: unknown;
  ui?: SavedUi;
  /** The map among the recent ones (page/recentMaps.ts), and its overview. */
  id?: string;
  name?: string;
  picture?: string;
  /** `Date.now()` of the write, set by the autosave itself. */
  savedAt?: number;
}
const DB = 'magna-urbis.v2.autosave',
  STORE = 'entries';
/** IndexedDB holds the full entry (typed arrays of a heightmap import) when localStorage cannot. Every access is optional. */
function idb<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>, cost?: (ms: number) => void): Promise<T | undefined> {
  return new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(undefined);
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => {
        try {
          open.result.createObjectStore(STORE);
        } catch {
          /* Optional. */
        }
      };
      open.onerror = open.onblocked = () => resolve(undefined);
      open.onsuccess = () => {
        try {
          const db = open.result,
            tx = db.transaction(STORE, mode),
            started = performance.now(),
            req = run(tx.objectStore(STORE));
          cost?.(performance.now() - started);
          let value: T | undefined;
          req.onsuccess = () => {
            value = req.result;
          };
          tx.oncomplete = () => {
            db.close();
            resolve(value);
          };
          tx.onerror = tx.onabort = () => {
            db.close();
            resolve(undefined);
          };
        } catch {
          resolve(undefined);
        }
      };
    } catch {
      resolve(undefined);
    }
  });
}
const idbPut = (value: unknown, key = KEY, cost?: (ms: number) => void) => idb('readwrite', s => s.put(value, key), cost);
const idbGet = <T = unknown>(key = KEY) => idb<T>('readonly', s => s.get(key) as IDBRequest<T>);
const idbDelete = (key = KEY) => idb('readwrite', s => s.delete(key));

let timer: ReturnType<typeof setTimeout> | undefined;
let armed = false;
let source: (() => SavedRecipe | undefined) | undefined;
/** The map last sent to IndexedDB (weakly: an old map must not stay in memory) and the stamp the recipe entry names. */
let storedWorld: WeakRef<World> | undefined;
let worldStamp: number | undefined;
let worldAt = 0;
let cloneMs = 0;
let handAt = 0;
let waitingSince: number | undefined;
if (typeof window !== 'undefined')
  for (const type of ['pointermove', 'pointerdown', 'wheel', 'keydown'] as const)
    window.addEventListener(
      type,
      () => {
        handAt = Date.now();
      },
      { passive: true, capture: true },
    );

/** A map between two stages of its generation: the finished one is stored as soon as it is there. */
let afterGeneration = false;
onGenerationIdle(() => {
  if (afterGeneration) worldAt = 0;
  afterGeneration = false;
  scheduleAutosave();
});

/** Send a changed map to IndexedDB under a new stamp. When the map write is deferred, defer the recipe entry too
 * so a reload cannot pair its edits and seeds with the previous map. */
function storeWorld(recipe: SavedRecipe | undefined, now: boolean): boolean {
  const world = recipe?.world;
  if (world ? storedWorld?.deref() === world : worldStamp === undefined) return true;
  const at = Date.now(),
    // The first one has no measure yet.
    heavy = !cloneMs || cloneMs > 100,
    pause = heavy && at - (waitingSince ??= at) < LONGEST_WAIT_MS ? handAt + QUIET_MS - at : 0,
    wait = Math.max(worldAt + Math.max(WORLD_INTERVAL_MS, cloneMs / CLONE_SHARE) - at, pause);
  if (world && !now && wait > 0) {
    clearTimeout(timer);
    timer = setTimeout(write, wait);
    return false;
  }
  waitingSince = undefined;
  storedWorld = world && new WeakRef(world);
  worldAt = Date.now();
  worldStamp = world ? Math.max(worldAt, (worldStamp ?? 0) + 1) : undefined;
  if (world) {
    const stamp = worldStamp;
    void idbPut({ tag: TAG, stamp, ...recipe, savedAt: worldAt, draft: generationRunning() }, WORLD_KEY, ms => (cloneMs = ms)).then(result => {
      if (result !== undefined || worldStamp !== stamp) return;
      storedWorld = undefined;
      worldAt = 0;
    });
  } else void idbDelete(WORLD_KEY);
  return true;
}

/** The committed project parts an edit in progress protects (see `holdAutosave`), outermost hold first. */
type CommittedParts = Pick<SavedRecipe, 'settings' | 'mods' | 'world'>;
let holds: (() => CommittedParts | undefined)[] = [];

/**
 * An edit in progress (a local rebuild, a direct map edit) may already have written its draft into the live recipe.
 * While held, debounced saves wait for the release; a forced save (page hidden or closed) stores the committed parts
 * the holder returns instead of the draft, with the live view. A holder returning undefined skips that save.
 * The returned function releases the hold (idempotent) and schedules a save of the then-live state.
 */
export function holdAutosave(committed: () => CommittedParts | undefined): () => void {
  holds.push(committed);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds = holds.filter(hold => hold !== committed);
    if (!holds.length) scheduleAutosave();
  };
}
export function autosaveHeld(): boolean {
  return holds.length > 0;
}

/** The recipe to store: the live one, or its committed parts while an edit holds the autosave. */
function savedRecipe(now: boolean): SavedRecipe | undefined | false {
  const live = source?.();
  if (!holds.length) return live;
  if (!now) return false;
  const committed = holds[0]();
  return committed && live ? { ...live, ...committed } : false;
}

function write(now = false): void {
  if (!armed || !source) return;
  try {
    const recipe = savedRecipe(now);
    if (recipe === false) return;
    if (!recipe) {
      localStorage.removeItem(KEY);
      storeWorld(undefined, true);
      void idbDelete();
      return;
    }
    if (recipe.world && !now && generationRunning()) {
      afterGeneration = true;
      return;
    }
    if (!storeWorld(recipe, now)) return;
    const entry = { tag: TAG, settings: recipe.settings, mods: recipe.mods, world: worldStamp, view: recipe.view, ui: recipe.ui, id: recipe.id, name: recipe.name, picture: recipe.picture, savedAt: Date.now() };
    // Imported rasters can exceed the localStorage quota by hundreds of megabytes: store the structured entry directly,
    // without allocating a large JSON string first. A recipe over the quota (a large sculpt layer) goes there too.
    if (!(recipe.settings.options.importedHeight || recipe.settings.terrain?.sketch?.processing || recipe.settings.decor))
      try {
        localStorage.setItem(KEY, JSON.stringify(entry));
        void idbDelete();
        return;
      } catch {
        /* Over the quota: IndexedDB below. */
      }
    localStorage.setItem(KEY, JSON.stringify({ tag: TAG, idb: true }));
    void idbPut(entry);
  } catch {
    /* Storage unavailable or full: the app works without it. */
  }
}
export function clearAutosave(): void {
  clearTimeout(timer);
  armed = false;
  storedWorld = worldStamp = undefined;
  worldAt = 0;
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* Optional. */
  }
  void idbDelete();
  void idbDelete(WORLD_KEY);
}
/** The stored map when it is the one the recipe entry names; a missing or invalid map leaves the recipe alone. A page
 * closed while the same map was being written left its state of a few seconds before: that one comes with its own recipe. */
async function takeWorld({ world: stamp, id, savedAt }: { world?: unknown; id?: string; savedAt?: number }): Promise<Partial<SavedRecipe> | undefined> {
  if (typeof stamp !== 'number') return undefined;
  const stored = await idbGet<Partial<SavedRecipe> & { tag?: unknown; stamp?: unknown; draft?: boolean }>(WORLD_KEY);
  if (stored?.tag !== TAG || typeof stored.stamp !== 'number') return undefined;
  const earlier = stored.stamp !== stamp;
  if (earlier && !(id && stored.id === id && !stored.draft && stored.settings && Math.abs((savedAt ?? 0) - (stored.savedAt ?? 0)) < EARLIER_MS)) return undefined;
  try {
    if (earlier) {
      validateSettings(stored.settings);
      validateModifications(stored.mods);
    }
    const world = restoreProjectWorld(stored.world);
    // Until the restored map is replaced, saves keep naming the stored one instead of cloning it again.
    storedWorld = new WeakRef(world);
    worldStamp = stored.stamp;
    return earlier ? { settings: stored.settings, mods: stored.mods, view: stored.view, world } : { world };
  } catch (e) {
    console.info('Autosaved map discarded:', e instanceof Error ? e.message : e);
    return undefined;
  }
}
/** Keep a valid recipe throughout restoration: reloads during a slow/failed run must not erase settings. */
export async function takeAutosave(): Promise<SavedRecipe | undefined> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return undefined;
  }
  if (!raw) return undefined;
  try {
    let value = JSON.parse(raw);
    if (value?.idb && value.tag === TAG) {
      value = await idbGet();
      if (!value) return undefined;
    } // no IndexedDB: start empty
    if (!value || value.tag !== TAG) throw new Error(`tag ${String(value?.tag)} differs from ${TAG}`);
    validateSettings(value.settings);
    validateModifications(value.mods);
    const world = await takeWorld(value);
    return { settings: value.settings, mods: value.mods, view: value.view, ui: value.ui, id: value.id, name: value.name, picture: value.picture, savedAt: typeof value.savedAt === 'number' ? value.savedAt : undefined, ...world };
  } catch (e) {
    try {
      if (localStorage.getItem(KEY) === raw) {
        localStorage.removeItem(KEY);
        void idbDelete();
      }
    } catch {
      /* Optional. */
    }
    console.info('Autosave discarded:', e instanceof Error ? e.message : e);
    return undefined;
  }
}
/** Phones often discard a background tab without `pagehide`: hiding the page is their last reliable event. */
const writeWhenHidden = () => {
  if (document.visibilityState === 'hidden') write(true);
};
const writeNow = () => write(true);
/** Start saving (after the boot restore succeeded or was skipped). `read` returns the live recipe. */
export function armAutosave(read: () => SavedRecipe | undefined): void {
  source = read;
  armed = true;
  window.addEventListener('pagehide', writeNow);
  globalThis.document?.addEventListener('visibilitychange', writeWhenHidden);
  write(true);
}
export function scheduleAutosave(): void {
  if (!armed) return;
  clearTimeout(timer);
  timer = setTimeout(write, DELAY_MS);
}
export function saveAutosaveNow(): void {
  write(true);
}

registerMessages({ New: { en: 'New', fr: 'Nouveau' }, 'Drop the restored state and start from an empty page': { en: 'Drop the restored state and start from an empty page', fr: 'Abandonner l’état restauré et repartir d’une page vide' } });
/** Header button that wipes the autosave and reloads the page without URL state. */
export function mountNewButton(before: HTMLElement, beforeNew: () => Promise<void> = async () => {}): void {
  insertHTML(before, 'beforebegin', `<button id="autosave-new" title="${translate('Drop the restored state and start from an empty page')}">${translate('New')}</button>`);
  document.getElementById('autosave-new')!.onclick = async () => {
    await beforeNew();
    clearAutosave();
    const query = new URLSearchParams(location.search);
    query.delete('test');
    location.replace(`${location.pathname}?${query}`);
  };
}
