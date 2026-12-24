/**
 * The pictures under the tracing paper, kept in this browser alone and out of the recipe: the undo steps, the autosave
 * and the engine only see the name of a picture. A saved project file carries the picture itself.
 */
import type { V2Settings } from '../../contracts';
import { PICTURE_SIDE, PICTURE_TEXT, type TracingSheet } from './model';

const DB = 'magna-urbis.v2.tracing',
  STORE = 'pictures',
  /** Undo and the last maps come back to earlier pictures. */
  KEPT = 8;
interface Entry {
  blob: Blob;
  at: number;
}
const held = new Map<string, Blob>(),
  urls = new Map<string, string>();

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = request.onblocked = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode),
        request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** Keeps a picture; without a store in this browser it lasts as long as the page. */
export async function keepPicture(id: string, blob: Blob): Promise<void> {
  held.set(id, blob);
  try {
    await run('readwrite', store => store.put({ blob, at: Date.now() } satisfies Entry, id));
    const [keys, entries] = await Promise.all([run('readonly', store => store.getAllKeys()), run('readonly', store => store.getAll() as IDBRequest<Entry[]>)]),
      old = keys.map((key, i) => ({ key, at: entries[i].at })).sort((a, b) => b.at - a.at);
    for (const { key } of old.slice(KEPT)) await run('readwrite', store => store.delete(key));
  } catch (error) {
    console.info('Tracing paper not kept:', error);
  }
}
async function pictureOf(id: string): Promise<Blob | undefined> {
  if (!held.has(id))
    try {
      const entry = await run('readonly', store => store.get(id) as IDBRequest<Entry | undefined>);
      if (entry) {
        held.set(id, entry.blob);
        // Still in use: not among the first to go.
        void run('readwrite', store => store.put({ ...entry, at: Date.now() }, id)).catch(() => {});
      }
    } catch {
      /* No store: only what this page holds. */
    }
  return held.get(id);
}
export async function pictureUrl(id: string): Promise<string | undefined> {
  if (!urls.has(id)) {
    const blob = await pictureOf(id);
    if (blob && !urls.has(id)) urls.set(id, URL.createObjectURL(blob));
  }
  return urls.get(id);
}

const encode = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> => new Promise(resolve => canvas.toBlob(resolve, type, quality));
/** Reads a picture file, no larger than needed to trace it. Drawn again, it loses what the camera wrote in it. */
export async function readPicture(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    for (let side = PICTURE_SIDE; ; side *= 0.75) {
      const ratio = Math.min(1, side / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * ratio));
      canvas.height = Math.max(1, Math.round(image.height * ratio));
      const context = canvas.getContext('2d')!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      let blob = await encode(canvas, 'image/webp', 0.9);
      // A browser that writes no WebP answers with a PNG, heavy for a photograph.
      if (blob && blob.type !== 'image/webp' && blob.size * 1.4 > PICTURE_TEXT) blob = await encode(canvas, 'image/jpeg', 0.88);
      if (!blob) throw new Error('This picture cannot be read.');
      if (blob.size * 1.4 <= PICTURE_TEXT) return { blob, width: canvas.width, height: canvas.height };
    }
  } finally {
    image.close();
  }
}

const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
/** The settings as a project file holds them: the picture is in it. */
export async function withPicture(settings: V2Settings): Promise<V2Settings> {
  const sheet = settings.tracing;
  if (!sheet || sheet.picture) return settings;
  const { tracing: _absent, ...rest } = settings,
    blob = await pictureOf(sheet.id);
  return blob ? { ...rest, tracing: { ...sheet, picture: await dataUrl(blob) } } : rest;
}
/** The settings as they leave the page in anything but a saved map. */
export function withoutTracing(settings: V2Settings): V2Settings {
  if (!settings.tracing) return settings;
  const { tracing: _sheet, ...rest } = settings;
  return rest;
}
/** An opened project gives its picture to the store; its recipe keeps the name alone. */
export async function adoptPicture(sheet: TracingSheet): Promise<void> {
  const { picture } = sheet;
  if (!picture) return;
  delete sheet.picture;
  const [head, body] = picture.split(','),
    bytes = Uint8Array.from(atob(body), char => char.charCodeAt(0));
  await keepPicture(sheet.id, new Blob([bytes], { type: head.slice(5, head.indexOf(';')) }));
}
