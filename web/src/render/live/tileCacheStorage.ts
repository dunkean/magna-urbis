export interface TileCacheStorage {
  read(key: string, length: number, signal: AbortSignal): Promise<Blob | ArrayBuffer | undefined>;
  put(key: string, record: Blob): Promise<void>;
}

const DATABASE = 'magna-material-tiles-v1';
const DISK_BUDGET = 256 * 1024 * 1024;
const STORES = ['tiles', 'lru', 'state'];
type Entry = { at: number; size: number };
type Usage = { bytes: number; clock: number };
const EMPTY: Usage = { bytes: 0, clock: 0 };

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE, 1);
    let blocked = false;
    request.onupgradeneeded = () => {
      request.result.createObjectStore('tiles');
      request.result.createObjectStore('lru').createIndex('at', 'at');
      request.result.createObjectStore('state');
    };
    request.onblocked = () => {
      blocked = true;
      reject(new DOMException('Material tile cache is blocked', 'InvalidStateError'));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) db.close();
      else {
        db.onversionchange = () => db.close();
        resolve(db);
      }
    };
  });
}

async function transaction<T>(db: IDBDatabase, stores: string[], run: (tx: IDBTransaction, done: (value: T) => void) => void, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    const abort = () => {
      try {
        tx.abort();
      } catch {
        // The transaction may have finished before its completion event was delivered.
      }
    };
    const cleanup = () => signal?.removeEventListener('abort', abort);
    let value: T,
      error: DOMException | null = null;
    signal?.addEventListener('abort', abort, { once: true });
    tx.onerror = event => {
      const requestError = (event.target as IDBRequest).error;
      if (requestError?.name !== 'AbortError') error ??= requestError;
    };
    tx.onabort = () => {
      cleanup();
      reject(signal?.aborted ? signal.reason : (error ?? tx.error));
    };
    tx.oncomplete = () => {
      cleanup();
      resolve(value);
    };
    run(tx, result => {
      value = result;
    });
  });
}

/** Delete oldest committed records in the same transaction that changes the byte total. */
function evict(tx: IDBTransaction, remaining: number, keep: string | undefined, done: (freed: number) => void): void {
  if (remaining <= 0) {
    done(0);
    return;
  }
  const tiles = tx.objectStore('tiles');
  const request = tx.objectStore('lru').index('at').openCursor();
  let freed = 0;
  request.onsuccess = () => {
    const cursor = request.result;
    if (!cursor || freed >= remaining) {
      done(freed);
      return;
    }
    if (cursor.primaryKey !== keep) {
      freed += (cursor.value as Entry).size;
      tiles.delete(cursor.primaryKey);
      cursor.delete();
    }
    cursor.continue();
  };
}

function evictForQuota(db: IDBDatabase, bytes: number, keep?: string): Promise<void> {
  return transaction(db, STORES, tx => {
    const state = tx.objectStore('state');
    const request = state.get('usage');
    request.onsuccess = () => {
      const usage: Usage = request.result ?? EMPTY;
      evict(tx, bytes, keep, freed => {
        if (freed) state.put({ ...usage, bytes: usage.bytes - freed }, 'usage');
      });
    };
  });
}

async function retryQuota(operation: () => Promise<void>, evict: () => Promise<void>): Promise<void> {
  try {
    await operation();
  } catch (error) {
    if (!(error instanceof DOMException) || error.name !== 'QuotaExceededError') throw error;
    await evict();
    await operation();
  }
}

export async function openBrowserTileCache(factory = globalThis.indexedDB, limit = DISK_BUDGET): Promise<TileCacheStorage | undefined> {
  if (!factory) return undefined;
  const db = await openDatabase(factory);
  const probe = () => transaction<void>(db, ['state'], tx => tx.objectStore('state').put(new Uint8Array([1]), 'probe'));
  try {
    await retryQuota(probe, () => evictForQuota(db, 4096));
    await transaction<void>(db, ['state'], tx => tx.objectStore('state').delete('probe'));
  } catch (error) {
    db.close();
    throw error;
  }

  return {
    read(key, length, signal) {
      return transaction<Blob | undefined>(
        db,
        STORES,
        (tx, done) => {
          const record = tx.objectStore('tiles').get(key);
          record.onsuccess = () => {
            const blob = record.result;
            if (!(blob instanceof Blob) || blob.size !== length) return;
            const lru = tx.objectStore('lru');
            const entry = lru.get(key);
            entry.onsuccess = () => {
              if (!entry.result) return;
              const state = tx.objectStore('state');
              const request = state.get('usage');
              request.onsuccess = () => {
                const usage: Usage = request.result ?? EMPTY;
                const clock = usage.clock + 1;
                lru.put({ size: entry.result.size, at: clock }, key);
                state.put({ ...usage, clock }, 'usage');
                done(blob);
              };
            };
          };
        },
        signal,
      );
    },
    async put(key, record) {
      const size = Math.max(4096, record.size);
      if (size > limit) return;
      const put = () =>
        transaction<void>(db, STORES, tx => {
          const tiles = tx.objectStore('tiles'),
            lru = tx.objectStore('lru'),
            state = tx.objectStore('state');
          const old = lru.get(key),
            request = state.get('usage');
          request.onsuccess = () => {
            const usage: Usage = request.result ?? EMPTY;
            const next = usage.bytes - (old.result?.size ?? 0) + size;
            const clock = usage.clock + 1;
            evict(tx, next - limit, key, freed => {
              tiles.put(record, key);
              lru.put({ at: clock, size }, key);
              state.put({ bytes: next - freed, clock }, 'usage');
            });
          };
        });
      await retryQuota(put, () => evictForQuota(db, size, key));
    },
  };
}
