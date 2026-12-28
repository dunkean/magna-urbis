import { decodeDecorBounded, encodeDecorAsync, type Decor } from './decor';
const DECOR_FILE_MEMORY_LIMIT = 64 * 1024 * 1024;
const RAW_TERRAIN_LIMIT = 128 * 1024 * 1024;
export interface DecorFileOptions {
  signal?: AbortSignal;
}
function assert(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
export async function* exportDecorFile(decor: Decor, options: DecorFileOptions = {}): AsyncGenerator<Uint8Array> {
  options.signal?.throwIfAborted();
  const data = await encodeDecorAsync(decor);
  options.signal?.throwIfAborted();
  yield data;
}
export async function readDecorFile(file: Blob, options: DecorFileOptions = {}): Promise<Decor> {
  options.signal?.throwIfAborted();
  assert(file.size <= DECOR_FILE_MEMORY_LIMIT, 'Decor exceeds import byte budget.');
  const decor = decodeDecorBounded(new Uint8Array(await file.arrayBuffer()), RAW_TERRAIN_LIMIT);
  options.signal?.throwIfAborted();
  return decor;
}

interface DecorFileWriter {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}
interface DecorFileHandle {
  createWritable(): Promise<DecorFileWriter>;
}
export type DecorSavePicker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<DecorFileHandle>;
export interface DecorDownloadOptions extends DecorFileOptions {
  /** Injectable platform boundary; null forces the bounded browser fallback. */
  picker?: DecorSavePicker | null;
  saveBlob?(blob: Blob, filename: string): void;
}
function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
/** Enter directly from the button handler: picker invocation precedes ANY await,
 * including history lookup. Failure aborts the disk writer, never publishes it. */
export async function downloadDecorFile(decor: Decor | Promise<Decor>, filename: string, options: DecorDownloadOptions = {}): Promise<void> {
  const browserPicker = typeof window !== 'undefined' && 'showSaveFilePicker' in window && typeof window.showSaveFilePicker === 'function' ? (window.showSaveFilePicker.bind(window) as DecorSavePicker) : undefined;
  const picker = options.picker === null ? undefined : (options.picker ?? browserPicker);
  // Start consuming the promise immediately too, so a canceled picker cannot
  // leave a failed history lookup as an unhandled rejection.
  const loaded = Promise.resolve(decor);
  void loaded.catch(() => {});
  const handle = picker ? await picker({ suggestedName: filename, types: [{ description: 'Carte', accept: { 'application/octet-stream': ['.decor'] } }] }) : undefined;
  const value = await loaded;
  if (handle) {
    const writer = await handle.createWritable();
    try {
      for await (const part of exportDecorFile(value, options)) await writer.write(part);
      await writer.close();
    } catch (error) {
      try {
        await writer.abort?.();
      } catch {
        /* Keep the original failure. */
      }
      throw error;
    }
    return;
  }
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const part of exportDecorFile(value, options)) {
    size += part.byteLength;
    assert(size <= DECOR_FILE_MEMORY_LIMIT, 'Ce fichier dépasse 64 Mio : utilisez un navigateur permettant l’enregistrement direct sur disque.');
    parts.push(new Uint8Array(part));
  }
  (options.saveBlob ?? saveBlob)(new Blob(parts, { type: 'application/octet-stream' }), filename);
}
