import { decodeTileCacheRecord, encodeTileCacheRecord, MAX_TILE_CACHE_RECORD_BYTES, tileCacheKey, tileCacheRecordSpec, type TileCacheDescriptor } from './tileCacheRecord';
import { openBrowserTileCache, type TileCacheStorage } from './tileCacheStorage';

export type { TileCacheDescriptor } from './tileCacheRecord';

export type TileCacheResult = { bytes: Uint8Array<ArrayBuffer>; source: 'memory' | 'disk' | 'producer' };

const LOOKUP_MS = 32;
const MEMORY_BYTES = 16 * 1024 * 1024;
const PENDING_BYTES = 8 * 1024 * 1024;
const entrySize = (length: number): number => Math.max(4096, length);

/** One cache per eligible producer. Successful uploads can use the returned byte view directly. */
export class TileCache {
  private storage?: Promise<TileCacheStorage | undefined>;
  private readonly memory = new Map<string, Uint8Array<ArrayBuffer>>();
  private memoryBytes = 0;
  private reading = 0;
  private writing = 0;
  private writes = Promise.resolve();

  constructor(
    private readonly open: () => Promise<TileCacheStorage | undefined> = openBrowserTileCache,
    private readonly lookupMs = LOOKUP_MS,
  ) {}

  /** Overlap storage opening with registration of a persistent source. */
  prepare(): void {
    void this.backend();
  }

  /** The producer validates its reply echo and completes transfer before resolving. Its bytes remain immutable and attached. */
  async load(tile: TileCacheDescriptor, produce: () => Promise<Uint8Array<ArrayBuffer>>, signal?: AbortSignal): Promise<TileCacheResult> {
    signal?.throwIfAborted();
    const { canonical, recordLength, payloadLength } = tileCacheRecordSpec(tile);
    const bake = async (): Promise<Uint8Array<ArrayBuffer>> => {
      const bytes = await produce();
      signal?.throwIfAborted();
      if (!(bytes instanceof Uint8Array) || !(bytes.buffer instanceof ArrayBuffer) || bytes.byteLength !== payloadLength) throw new RangeError('Incomplete material tile transfer');
      if (!payloadLength) new DataView(bytes.buffer); // A zero-byte record still requires an attached buffer.
      return bytes;
    };
    if (recordLength > MAX_TILE_CACHE_RECORD_BYTES) return { bytes: await bake(), source: 'producer' };

    const { producerKey } = tile;
    let address = typeof producerKey === 'string' ? canonical(producerKey) : undefined;
    if (address) {
      const local = this.reuse(address);
      if (local) return { bytes: local, source: 'memory' };
    }

    let identifying: Promise<string | undefined> | undefined;
    let key: ReturnType<typeof tileCacheKey> | undefined;
    const identify = (address: string) => (key ??= tileCacheKey(address));
    const read = async (lookupSignal: AbortSignal): Promise<TileCacheResult | undefined> => {
      if (typeof producerKey === 'function') {
        identifying = Promise.resolve()
          .then(() => {
            signal?.throwIfAborted();
            return producerKey(signal);
          })
          .then(value => (value === undefined ? undefined : canonical(value)))
          .catch(() => undefined);
        address = await identifying;
        if (!address || lookupSignal.aborted) return undefined;
        const local = this.reuse(address);
        if (local) return { bytes: local, source: 'memory' };
      }
      if (!address) return undefined;
      const store = await this.backend();
      if (!store || lookupSignal.aborted) return undefined;
      const id = await identify(address);
      lookupSignal.throwIfAborted();
      const record = await store.read(id.hex, recordLength, lookupSignal);
      lookupSignal.throwIfAborted();
      const bytes = record && (await decodeTileCacheRecord(record, id.bytes, payloadLength, lookupSignal));
      return bytes && { bytes, source: 'disk' };
    };
    const charge = entrySize(recordLength);
    const cached = await this.lookup(charge, read, signal);
    signal?.throwIfAborted();
    if (cached) {
      if (address && cached.source === 'disk') this.remember(address, cached.bytes);
      return cached;
    }

    const bytes = await bake();
    signal?.throwIfAborted();
    const readyAddress = address;
    if (readyAddress) this.remember(readyAddress, bytes);
    if (readyAddress || identifying) {
      this.queueWrite(entrySize(Math.max(recordLength, bytes.buffer.byteLength)), async () => {
        const idAddress = readyAddress ?? (await identifying);
        if (!idAddress || signal?.aborted) return;
        if (!readyAddress) this.remember(idAddress, bytes);
        const store = await this.backend();
        if (!store || signal?.aborted) return;
        return async () => {
          if (signal?.aborted) return;
          const id = await identify(idAddress);
          if (signal?.aborted) return;
          const record = await encodeTileCacheRecord(id.bytes, bytes);
          if (!signal?.aborted) await store.put(id.hex, record);
        };
      });
    }
    return { bytes, source: 'producer' };
  }

  private backend(): Promise<TileCacheStorage | undefined> {
    return (this.storage ??= Promise.resolve()
      .then(() => (globalThis.crypto?.subtle ? this.open() : undefined))
      .catch(() => undefined));
  }

  private async lookup(charge: number, read: (signal: AbortSignal) => Promise<TileCacheResult | undefined>, signal?: AbortSignal): Promise<TileCacheResult | undefined> {
    if (this.reading + charge > PENDING_BYTES) return undefined;
    const lookup = new AbortController();
    const deadline = performance.now() + this.lookupMs;
    this.reading += charge;
    const pending = read(lookup.signal)
      .catch(() => undefined)
      .finally(() => {
        this.reading -= charge;
      });
    let timer: ReturnType<typeof setTimeout>;
    let cancel: () => void;
    const cutoff = new Promise<undefined>(resolve => {
      cancel = () => resolve(undefined);
      timer = setTimeout(cancel, this.lookupMs);
      signal?.addEventListener('abort', cancel, { once: true });
    });
    try {
      const found = await Promise.race([pending, cutoff]);
      return performance.now() <= deadline ? found : undefined;
    } finally {
      clearTimeout(timer!);
      signal?.removeEventListener('abort', cancel!);
      lookup.abort();
    }
  }

  private reuse(key: string): Uint8Array<ArrayBuffer> | undefined {
    const bytes = this.memory.get(key);
    if (!bytes) return undefined;
    this.memory.delete(key);
    this.memory.set(key, bytes);
    return bytes;
  }

  private remember(key: string, bytes: Uint8Array<ArrayBuffer>): void {
    const previous = this.memory.get(key);
    if (previous) {
      this.memoryBytes -= entrySize(previous.buffer.byteLength);
      this.memory.delete(key);
    }
    this.memory.set(key, bytes);
    this.memoryBytes += entrySize(bytes.buffer.byteLength);
    for (const [oldest, tile] of this.memory) {
      if (this.memoryBytes <= MEMORY_BYTES) break;
      this.memory.delete(oldest);
      this.memoryBytes -= entrySize(tile.buffer.byteLength);
    }
  }

  private queueWrite(charge: number, prepare: () => Promise<(() => Promise<void>) | undefined>): void {
    if (this.writing + charge > PENDING_BYTES) return;
    this.writing += charge;
    void prepare()
      .then(commit => {
        if (!commit) return;
        this.writes = this.writes
          .then(
            () =>
              new Promise<void>(resolve => {
                if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 250 });
                else setTimeout(resolve, 0);
              }),
          )
          .then(commit)
          .catch(() => {
            // The verified producer bytes remain available in RAM.
          });
        return this.writes;
      })
      .catch(() => undefined)
      .finally(() => {
        this.writing -= charge;
      });
  }
}
