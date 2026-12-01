import { createServer } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { TileCache, type TileCacheDescriptor } from '../../src/render/live/tileCache';
import { openNativeTileCache } from '../../src/render/live/tileCacheNative';
import { decodeTileCacheRecord, encodeTileCacheRecord, tileCacheKey, tileCacheRecordSpec } from '../../src/render/live/tileCacheRecord';
import type { TileCacheStorage } from '../../src/render/live/tileCacheStorage';
import wire from './tileCache.fixture.json';

const tile: TileCacheDescriptor = { ...wire.descriptor, signedPixelOrigin: [wire.descriptor.signedPixelOrigin[0], wire.descriptor.signedPixelOrigin[1]] };
const fixture = Uint8Array.from(wire.payload);
const fixtureRecord = () => Uint8Array.from(Buffer.from(wire.recordHex, 'hex'));
function recordKey(descriptor: TileCacheDescriptor = tile): string {
  if (typeof descriptor.producerKey !== 'string') throw new TypeError('Expected a resolved producer key');
  return tileCacheRecordSpec(descriptor).canonical(descriptor.producerKey);
}
const signal = () => new AbortController().signal;
const unavailable = async () => undefined;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('tile cache record', () => {
  it('matches the desktop wire fixture and rejects damage or a different key', async () => {
    const { recordLength } = tileCacheRecordSpec(tile);
    const key = await tileCacheKey(recordKey());
    expect(key.hex).toBe(wire.key);
    const record = await encodeTileCacheRecord(key.bytes, fixture);
    const bytes = await record.arrayBuffer();
    expect(bytes.byteLength).toBe(recordLength);
    expect(new Uint8Array(bytes)).toEqual(fixtureRecord());
    const decoded = await decodeTileCacheRecord(bytes, key.bytes, fixture.length, signal());
    expect(decoded).toEqual(fixture);
    expect(decoded?.buffer).toBe(bytes);

    await expect(decodeTileCacheRecord(record.slice(1), key.bytes, fixture.length, signal())).resolves.toBeUndefined();
    for (const offset of [0, 4, 8, 40, 72]) {
      const damaged = fixtureRecord();
      damaged[offset] ^= 0x80;
      await expect(decodeTileCacheRecord(damaged.buffer, key.bytes, fixture.length, signal())).resolves.toBeUndefined();
    }
    await expect(decodeTileCacheRecord(bytes, new Uint8Array(32), fixture.length, signal())).resolves.toBeUndefined();
  });

  it('keys producer identity, height encoding, layout, signed address and every sampling parameter', () => {
    const canonical = recordKey();
    const changes: Partial<TileCacheDescriptor>[] = [
      { producerKey: 'fixture-v2' },
      { layoutVersion: 2 },
      { heightEncoding: { ...tile.heightEncoding, min: 0 } },
      { heightEncoding: { ...tile.heightEncoding, span: 321 } },
      { level: 3 },
      { signedPixelOrigin: [1, 3] },
      { signedPixelOrigin: [-1, 4] },
      { interiorSize: 2 },
      { gutter: 1 },
      { metresPerTexel: 2 },
      { constantPlanes: [[0, 0, 0, 255], null, null] },
    ];
    for (const change of changes) expect(recordKey({ ...tile, ...change })).not.toBe(canonical);
    expect(recordKey({ ...tile, metresPerTexel: 2.50000001, constantPlanes: [null, null, null] })).toBe(canonical);
    expect(tileCacheRecordSpec({ ...tile, ...changes.at(-1), gutter: 1 }).payloadLength).toBe(3 * 3 * 4 * 2);
  });
});

describe('tile cache', () => {
  it('returns the original typed bytes and bypasses hashing when persistence is unavailable', async () => {
    const hash = vi.spyOn(crypto.subtle, 'digest');
    const open = vi.fn(unavailable);
    const produce = vi.fn(async () => fixture);
    try {
      const cache = new TileCache(open, 1000);
      expect(open).not.toHaveBeenCalled();
      const baked = await cache.load(tile, produce);
      expect(baked.bytes).toBe(fixture);
      expect(baked.source).toBe('producer');
      const warm = await cache.load(tile, produce);
      expect(warm.bytes).toBe(fixture);
      expect(warm.source).toBe('memory');
      expect(open).toHaveBeenCalledOnce();
      expect(produce).toHaveBeenCalledOnce();
      expect(hash).not.toHaveBeenCalled();
    } finally {
      hash.mockRestore();
    }
  });

  it('reopens a committed record and rebakes a corrupt record', async () => {
    const records = new Map<string, Blob>();
    const { promise: committed, resolve: committedRecord } = deferred<void>();
    const store: TileCacheStorage = {
      read: async key => records.get(key),
      put: async (key, record) => {
        records.set(key, record);
        committedRecord();
      },
    };
    const open = async () => store;
    const produce = vi.fn(async () => fixture);
    await new TileCache(open, 1000).load(tile, produce);
    await committed;
    await expect(new TileCache(open, 1000).load(tile, produce)).resolves.toEqual({ bytes: fixture, source: 'disk' });
    expect(produce).toHaveBeenCalledOnce();
    const key = records.keys().next().value!;
    const corrupted = fixtureRecord();
    corrupted[72] = 255;
    records.set(key, new Blob([corrupted]));
    await expect(new TileCache(open, 1000).load(tile, produce)).resolves.toMatchObject({ source: 'producer' });
    expect(produce).toHaveBeenCalledTimes(2);
  });

  it('starts computation within the lookup window and discards a late valid record', async () => {
    const { promise: reading, resolve: started } = deferred<AbortSignal>();
    const { promise: late, resolve: finishRead } = deferred<Blob>();
    const store: TileCacheStorage = {
      read: async (_key, _length, lookupSignal) => {
        started(lookupSignal);
        return late;
      },
      put: async () => {},
    };
    const cache = new TileCache(async () => store, 40);
    const latest = new Uint8Array(fixture.length).fill(42);
    const task = cache.load(tile, async () => latest);
    const lookupSignal = await reading;
    await expect(task).resolves.toEqual({ bytes: latest, source: 'producer' });
    expect(lookupSignal.aborted).toBe(true);
    finishRead(new Blob([fixtureRecord()]));
    await late;
    await expect(cache.load(tile, async () => fixture)).resolves.toEqual({ bytes: latest, source: 'memory' });
  });

  it('starts computation when the writable probe stalls', async () => {
    const { promise: probe, resolve: finishProbe } = deferred<undefined>();
    const cache = new TileCache(() => probe, 20);
    await expect(cache.load(tile, async () => fixture)).resolves.toEqual({ bytes: fixture, source: 'producer' });
    finishProbe(undefined);
  });

  it('bounds lazy regional identity retrieval and retains the successful tile when the key arrives', async () => {
    const { promise: regional, resolve: publish } = deferred<string>();
    const { promise: written, resolve: committed } = deferred<void>();
    const store: TileCacheStorage = { read: unavailable, put: async () => committed() };
    const cache = new TileCache(async () => store, 20);
    const request = { ...tile, producerKey: () => regional };
    const produce = vi.fn(async () => fixture);
    await expect(cache.load(request, produce)).resolves.toEqual({ bytes: fixture, source: 'producer' });
    publish(wire.descriptor.producerKey);
    await written;
    await expect(cache.load(request, produce)).resolves.toEqual({ bytes: fixture, source: 'memory' });
    expect(produce).toHaveBeenCalledOnce();
  });

  it('skips storage when the producer supplies no regional identity', async () => {
    const open = vi.fn(unavailable);
    const cache = new TileCache(open, 1000);
    const produce = vi.fn(async () => fixture);
    await cache.load({ ...tile, producerKey: () => undefined }, produce);
    await cache.load({ ...tile, producerKey: () => undefined }, produce);
    expect(open).not.toHaveBeenCalled();
    expect(produce).toHaveBeenCalledTimes(2);
  });

  it('rejects cancelled and failed transfers without committing them', async () => {
    const put = vi.fn(async () => {});
    const open = async () => ({ read: unavailable, put });
    const cache = new TileCache(open, 1000);
    const controller = new AbortController();
    await expect(
      cache.load(
        tile,
        async () => {
          controller.abort();
          return fixture;
        },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: 'AbortError' });
    await expect(cache.load(tile, async () => new Uint8Array(1))).rejects.toThrow('Incomplete material tile transfer');
    await expect(
      cache.load(tile, async () => {
        throw new Error('transfer failed');
      }),
    ).rejects.toThrow('transfer failed');
    expect(put).not.toHaveBeenCalled();
  });

  it('cancels a superseded request while the store is reading', async () => {
    const { promise: reading, resolve: started } = deferred<void>();
    const store: TileCacheStorage = {
      read: async (_key, _length, lookupSignal) => {
        started();
        return new Promise((_, reject) => lookupSignal.addEventListener('abort', () => reject(lookupSignal.reason), { once: true }));
      },
      put: async () => {},
    };
    const controller = new AbortController();
    const produce = vi.fn(async () => fixture);
    const task = new TileCache(async () => store, 1000).load(tile, produce, controller.signal);
    await reading;
    controller.abort();
    await expect(task).rejects.toMatchObject({ name: 'AbortError' });
    expect(produce).not.toHaveBeenCalled();
  });

  it('bounds pending writes by bytes while allowing subsequent bakes', async () => {
    const { promise: firstWrite, resolve: started } = deferred<void>();
    const { promise: blocked, resolve: unblock } = deferred<void>();
    const put = vi.fn(async () => {
      started();
      await blocked;
    });
    const cache = new TileCache(async () => ({ read: unavailable, put }), 1000);
    const fullTile = { ...tile, interiorSize: 512, gutter: 12 };
    const produce = async () => new Uint8Array(tileCacheRecordSpec(fullTile).payloadLength);
    await cache.load(fullTile, produce);
    await firstWrite;
    for (let x = 1; x <= 3; x++) await cache.load({ ...fullTile, signedPixelOrigin: [512 * x, 0] }, produce);
    expect(put).toHaveBeenCalledOnce();
    unblock();
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  });

  it('evicts the oldest RAM tile when retained bytes reach the memory budget', async () => {
    const cache = new TileCache(unavailable, 1000);
    const fullTile = { ...tile, interiorSize: 512, gutter: 12 };
    const address = (x: number): TileCacheDescriptor => ({ ...fullTile, signedPixelOrigin: [512 * x, 0] });
    const produce = async () => new Uint8Array(tileCacheRecordSpec(fullTile).payloadLength);
    for (let x = 0; x < 4; x++) await cache.load(address(x), produce);
    await expect(cache.load(address(0), produce)).resolves.toMatchObject({ source: 'memory' });
    await cache.load(address(4), produce);
    await expect(cache.load(address(0), produce)).resolves.toMatchObject({ source: 'memory' });
    await expect(cache.load(address(1), produce)).resolves.toMatchObject({ source: 'producer' });
  });
});

it('uses the desktop cache protocol on the same transport as the native producer', async () => {
  const { hex } = await tileCacheKey(recordKey());
  let stored: Buffer | undefined;
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part);
    const body = Buffer.concat(parts);
    requests.push(`${req.method} ${req.url}`);
    if (req.url?.endsWith('/probe') && !body.length) res.writeHead(204).end();
    else if (req.url?.endsWith('/write') && body.subarray(0, 64).toString() === hex) {
      stored = body.subarray(64);
      res.writeHead(204).end();
    } else if (req.url?.endsWith('/read') && body.toString() === hex) {
      if (stored) res.writeHead(200, { 'Content-Length': stored.length }).end(stored);
      else res.writeHead(404).end();
    } else res.writeHead(400).end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP port');
    const open = () => openNativeTileCache({ profile: 'local', server: `http://127.0.0.1:${address.port}` });
    const record = fixtureRecord();
    const store = (await open())!;
    await expect(store.read(hex, record.length, signal())).resolves.toBeUndefined();
    await store.put(hex, new Blob([record]));
    expect(stored).toEqual(Buffer.from(record));
    await expect(store.read(hex, record.length + 1, signal())).resolves.toBeUndefined();
    const produce = vi.fn(async () => fixture);
    await expect(new TileCache(open, 1000).load(tile, produce)).resolves.toEqual({ bytes: fixture, source: 'disk' });
    expect(produce).not.toHaveBeenCalled();
    expect(requests).toEqual(['probe', 'read', 'write', 'read', 'probe', 'read'].map(op => `POST /terrain/material/cache/${op}`));
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
