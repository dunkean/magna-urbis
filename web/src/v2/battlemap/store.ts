/**
 * The collection of battlemaps: one small interface, two homes. The Python illustration service keeps them in its folder on
 * disk (serviceStore.ts); without it they live in this browser's IndexedDB. A battlemap is prepared first (the framed view,
 * its scene and prompt) and becomes complete with a picture.
 */
import type { BattlemapScene, Frame } from './scene';
import { sameFrame } from './scene';

/** Which map a battlemap belongs to: its seed and size. */
export interface MapIdentity {
  seed: string;
  size: number;
}
export interface BattlemapItem {
  id: string;
  name: string;
  /** Epoch, ms. */
  createdAt: number;
  frame: Frame;
  map: MapIdentity;
  /** Name of the nearest settlement at the capture. */
  place?: string;
  prompt: string;
  /** A picture of a tilted or wide view: it has no scene to animate and is not placed on the map. */
  still?: boolean;
  /** SHA-256 of the picture's file; absent while the battlemap is only prepared. */
  pictureHash?: string;
}
export interface BattlemapDraft {
  name: string;
  frame: Frame;
  map: MapIdentity;
  place?: string;
  still?: boolean;
  prompt: string;
  source: Blob;
  scene: BattlemapScene;
}
export interface BattlemapStore {
  readonly home: 'browser' | 'service';
  list(): Promise<BattlemapItem[]>;
  create(draft: BattlemapDraft): Promise<BattlemapItem>;
  setPicture(id: string, picture: Blob, hash: string): Promise<BattlemapItem>;
  image(id: string, which: 'picture' | 'source' | 'thumbnail'): Promise<Blob | undefined>;
  scene(id: string): Promise<BattlemapScene | undefined>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
}

/** The storage under the browser's store: IndexedDB in the page, a Map in the tests. */
export interface KeyValue {
  get(key: string): Promise<unknown>;
  set(entries: readonly (readonly [string, unknown])[]): Promise<void>;
  delete(keys: readonly string[]): Promise<void>;
  /** Values whose key starts with `prefix`. */
  all(prefix: string): Promise<unknown[]>;
}

const PARTS = ['item', 'scene', 'source', 'picture', 'thumbnail'] as const;
export function browserStore(storage: KeyValue, thumbnail: (image: Blob) => Promise<Blob>, newId: () => string = () => crypto.randomUUID()): BattlemapStore {
  const itemOf = async (id: string): Promise<BattlemapItem> => {
    const item = (await storage.get(`item/${id}`)) as BattlemapItem | undefined;
    if (!item) throw new Error('This battlemap is no longer in the collection.');
    return item;
  };
  return {
    home: 'browser',
    list: async () => (await storage.all('item/')) as BattlemapItem[],
    async create({ source, scene, ...facts }) {
      const item: BattlemapItem = { ...facts, id: newId(), createdAt: Date.now() };
      await storage.set([
        [`scene/${item.id}`, scene],
        [`source/${item.id}`, source],
        [`thumbnail/${item.id}`, await thumbnail(source)],
        [`item/${item.id}`, item],
      ]);
      return item;
    },
    async setPicture(id, picture, pictureHash) {
      const item = { ...(await itemOf(id)), pictureHash };
      await storage.set([
        [`picture/${id}`, picture],
        [`thumbnail/${id}`, await thumbnail(picture)],
        [`item/${id}`, item],
      ]);
      return item;
    },
    image: async (id, which) => (await storage.get(`${which}/${id}`)) as Blob | undefined,
    scene: async id => (await storage.get(`scene/${id}`)) as BattlemapScene | undefined,
    async rename(id, name) {
      await storage.set([[`item/${id}`, { ...(await itemOf(id)), name }]]);
    },
    remove: id => storage.delete(PARTS.map(part => `${part}/${id}`)),
  };
}

export function indexedDbStorage(): KeyValue {
  let opened: Promise<IDBDatabase> | undefined;
  const database = (): Promise<IDBDatabase> =>
    (opened ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('magna-battlemaps', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('parts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }));
  const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | undefined): Promise<T> => {
    const transaction = (await database()).transaction('parts', mode);
    return new Promise((resolve, reject) => {
      const request = work(transaction.objectStore('parts'));
      transaction.oncomplete = () => resolve(request?.result as T);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  };
  return {
    get: key => run('readonly', store => store.get(key)),
    async set(entries) {
      await run('readwrite', store => {
        for (const [key, value] of entries) store.put(value, key);
        return undefined;
      });
    },
    async delete(keys) {
      await run('readwrite', store => {
        for (const key of keys) store.delete(key);
        return undefined;
      });
    },
    all: prefix => run('readonly', store => store.getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`))),
  };
}

export async function fileHash(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
export const sameMap = (a: MapIdentity, b: MapIdentity): boolean => a.seed === b.seed && a.size === b.size;

/**
 * Puts a picture on the frame of `item`. The same file on the same frame is kept once: the battlemap that already holds it is
 * returned. Another picture for a frame that has one makes a new battlemap beside it, with the same capture.
 */
export async function placePicture(store: BattlemapStore, item: BattlemapItem, picture: Blob): Promise<{ item: BattlemapItem; added: boolean }> {
  const hash = await fileHash(picture),
    twin = (await store.list()).find(other => other.pictureHash === hash && sameMap(other.map, item.map) && sameFrame(other.frame, item.frame));
  if (twin) return { item: twin, added: false };
  let target = item;
  if (item.pictureHash) {
    const [source, scene] = await Promise.all([store.image(item.id, 'source'), store.scene(item.id)]);
    if (!source || !scene) throw new Error('This battlemap kept no capture to place a picture on.');
    const { name, frame, map, place, still, prompt } = item;
    target = await store.create({ name, frame, map, place, still, prompt, source, scene });
  }
  return { item: await store.setPicture(target.id, picture, hash), added: true };
}

/** The battlemaps of `map` first, each group from the newest. */
export const collectionOrder = (items: readonly BattlemapItem[], map: MapIdentity | undefined): BattlemapItem[] => [...items].sort((a, b) => Number(!!map && sameMap(b.map, map)) - Number(!!map && sameMap(a.map, map)) || b.createdAt - a.createdAt);
