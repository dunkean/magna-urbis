/** Persistent producer metadata for one padded tile. Level coordinates are east/south. */
export interface TileCacheDescriptor {
  /** The producer's versioned regional key, for example MaterialSource.tile_cache_key(). */
  producerKey: string | ((signal?: AbortSignal) => string | undefined | Promise<string | undefined>);
  layoutVersion: number;
  heightEncoding: { min: number; span: number };
  level: number;
  signedPixelOrigin: readonly [number, number];
  interiorSize: number;
  gutter: number;
  metresPerTexel: number;
  /** Omit for layout 1's three stored planes. Null marks a plane in the payload. */
  constantPlanes?: readonly (readonly [number, number, number, number] | null)[];
}

const MAGIC = 0x4d544331; // ASCII MTC1
const HEADER_BYTES = 72;
export const MAX_TILE_CACHE_RECORD_BYTES = 4 * 1024 * 1024;
const DEFAULT_PLANES = [null, null, null] as const;
const KEY_BYTES = 32;

const integer = (value: number, min: number, max: number): boolean => Number.isInteger(value) && value >= min && value <= max;
const digest = (bytes: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer> => crypto.subtle.digest('SHA-256', bytes);
const equal = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((value, i) => value === b[i]);

export function tileCacheRecordSpec(tile: TileCacheDescriptor) {
  const {
    layoutVersion,
    heightEncoding,
    level,
    signedPixelOrigin: [x, y],
    interiorSize,
    gutter,
    constantPlanes = DEFAULT_PLANES,
  } = tile;
  const heightMin = Math.fround(heightEncoding.min);
  const heightSpan = Math.fround(heightEncoding.span);
  const metresPerTexel = Math.fround(tile.metresPerTexel);
  const side = interiorSize + gutter * 2;
  const payloadLength = side * side * 4 * constantPlanes.filter(plane => plane === null).length;
  const recordLength = HEADER_BYTES + payloadLength;
  if (
    !integer(layoutVersion, 1, 0xffff) ||
    !Number.isFinite(heightMin) ||
    !Number.isFinite(heightSpan) ||
    heightSpan <= 0 ||
    !integer(level, 0, 0xffffffff) ||
    ![x, y].every(pixel => integer(pixel, -0x80000000, 0x7fffffff)) ||
    !integer(interiorSize, 1, 1024) ||
    !integer(gutter, 0, 511) ||
    side > 1024 ||
    !Number.isFinite(metresPerTexel) ||
    metresPerTexel <= 0 ||
    !integer(constantPlanes.length, 1, 8) ||
    !constantPlanes.every(plane => plane === null || (plane.length === 4 && plane.every(channel => integer(channel, 0, 255))))
  ) {
    throw new RangeError('Invalid tile cache descriptor');
  }
  const address = [layoutVersion, heightMin, heightSpan, level, x, y, interiorSize, gutter, metresPerTexel, constantPlanes];
  return {
    canonical: (producerKey: string) => {
      if (!producerKey || producerKey.length > 1024) throw new RangeError('Invalid tile cache producer key');
      return JSON.stringify(['MTC1', producerKey, ...address]);
    },
    payloadLength,
    recordLength,
  };
}

export async function tileCacheKey(canonical: string): Promise<{ hex: string; bytes: Uint8Array<ArrayBuffer> }> {
  const bytes = new Uint8Array(await digest(new TextEncoder().encode(canonical)));
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return { hex, bytes };
}

export async function encodeTileCacheRecord(key: Uint8Array<ArrayBuffer>, bytes: Uint8Array<ArrayBuffer>): Promise<Blob> {
  const header = new Uint8Array(HEADER_BYTES);
  const fields = new DataView(header.buffer);
  fields.setUint32(0, MAGIC);
  fields.setUint32(4, bytes.length, true);
  header.set(key, 8);
  header.set(new Uint8Array(await digest(bytes)), 8 + KEY_BYTES);
  return new Blob([header, bytes], { type: 'application/octet-stream' });
}

export async function decodeTileCacheRecord(record: Blob | ArrayBuffer, key: Uint8Array<ArrayBuffer>, length: number, signal: AbortSignal): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const recordLength = record instanceof Blob ? record.size : record.byteLength;
  if (recordLength !== HEADER_BYTES + length) return undefined;
  const buffer = record instanceof Blob ? await record.arrayBuffer() : record;
  signal.throwIfAborted();
  const header = new DataView(buffer);
  if (header.getUint32(0) !== MAGIC || header.getUint32(4, true) !== length || !equal(key, new Uint8Array(buffer, 8, KEY_BYTES))) return undefined;
  const payload = new Uint8Array(buffer, HEADER_BYTES);
  const checksum = new Uint8Array(await digest(payload));
  signal.throwIfAborted();
  return equal(checksum, new Uint8Array(buffer, 8 + KEY_BYTES, KEY_BYTES)) ? payload : undefined;
}
