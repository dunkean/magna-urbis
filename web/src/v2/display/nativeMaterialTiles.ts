import { nativeFetch } from '../../../../rust/bridge/nativeAvailability';
import { nativeSession } from '../../../../rust/bridge/nativeEngine';
import type { ExecutionRuntime } from '../../ui/executionProfile';
import { loopbackServer, runtimeOptions } from '../platform';
import { SatelliteRivers } from './satelliteRivers';
import {
  MATERIAL_GRID_ORDER,
  matchesMaterialEncoding,
  materialTileRequest,
  satelliteEncoding,
  satelliteRecipe,
  validateSatellitePlanes,
  type SatelliteJob,
  type SatelliteMaterial,
  type SatelliteRasters,
  type SatelliteReply,
  type SatelliteSource,
  type SatelliteTileAddress,
} from './satelliteTileProtocol';

const PATH = '/terrain/material';
const MAX_HEADER = 16 * 1024;
const MAX_SIDE = 1024;
const MAX_REPLY = 4 + MAX_HEADER + 12 * MAX_SIDE * MAX_SIDE;
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function nativeMaterialRuntime(): ExecutionRuntime | undefined {
  // V2's explicit local profile also runs the desktop stack on the development URL.
  const { profile, localServer } = runtimeOptions();
  if (profile === 'local') return { profile, server: loopbackServer(localServer ?? 'http://127.0.0.1:8791') };
}

function bytes(data: Float32Array | Uint8Array): Uint8Array<ArrayBuffer> {
  if (data instanceof Float32Array && !LITTLE_ENDIAN) {
    const output = new Uint8Array(data.byteLength);
    const view = new DataView(output.buffer);
    data.forEach((value, i) => view.setFloat32(i * 4, value, true));
    return output;
  }
  const { buffer, byteOffset, byteLength } = data;
  if (buffer instanceof ArrayBuffer) return new Uint8Array(buffer, byteOffset, byteLength);
  return Uint8Array.from(new Uint8Array(buffer, byteOffset, byteLength));
}

function pack(header: object, parts: readonly Uint8Array<ArrayBuffer>[]): Blob {
  const json = encoder.encode(JSON.stringify(header));
  if (json.byteLength > MAX_HEADER) throw new RangeError('Native material request header is too large');
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, json.byteLength, true);
  return new Blob([length, json, ...parts], { type: 'application/octet-stream' });
}

function unpack(buffer: ArrayBuffer): { header: Record<string, unknown>; bytes: Uint8Array<ArrayBuffer> } {
  if (buffer.byteLength < 4 || buffer.byteLength > MAX_REPLY) throw new Error('Invalid native material reply size');
  const length = new DataView(buffer).getUint32(0, true);
  if (!length || length > MAX_HEADER || 4 + length > buffer.byteLength) throw new Error('Invalid native material reply header size');
  const header: unknown = JSON.parse(decoder.decode(new Uint8Array(buffer, 4, length)));
  if (!header || typeof header !== 'object' || Array.isArray(header)) throw new Error('Invalid native material reply header');
  return { header: header as Record<string, unknown>, bytes: new Uint8Array(buffer, 4 + length) };
}

function rasterPayload(fields: SatelliteRasters | SatelliteSource) {
  const rasters = [];
  const payload = [];
  for (const kind of MATERIAL_GRID_ORDER) {
    const field = (fields as Partial<SatelliteSource>)[kind];
    if (!field) continue;
    const { data, ...frame } = field;
    rasters.push({ kind, ...frame });
    payload.push(bytes(data));
  }
  return { rasters, payload };
}

class MaterialRequestError extends Error {
  constructor(
    message: string,
    readonly missing = message.startsWith('[material_source_missing]'),
  ) {
    super(message);
  }
}

/** Transport for V2's retained material controller. The ordinary web profile keeps its WASM worker. */
export class NativeMaterialTiles {
  private readonly session = nativeSession();
  private controls: Promise<unknown> = Promise.resolve();
  private handle?: number;
  private identity?: string;
  private source?: SatelliteSource;
  private material?: SatelliteMaterial;
  private waterGeometry?: { key: string; index: SatelliteRivers };
  private closed = false;

  constructor(private readonly runtime: ExecutionRuntime) {}

  private async request(header: object, parts: readonly Uint8Array<ArrayBuffer>[] = [], signal?: AbortSignal) {
    signal?.throwIfAborted();
    const response = await nativeFetch(this.runtime, PATH, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: pack({ session: this.session, ...header }, parts), signal });
    if (!response.ok) {
      const error = (await response.json().catch(() => undefined)) as { error?: string } | undefined;
      throw new MaterialRequestError(error?.error ?? `Native material request failed (HTTP ${response.status})`);
    }
    const length = Number(response.headers.get('content-length'));
    if (response.headers.get('content-type') !== 'application/octet-stream' || !Number.isSafeInteger(length) || length < 4 || length > MAX_REPLY) {
      await response.body?.cancel();
      throw new Error('Invalid native material response');
    }
    const buffer = await response.arrayBuffer();
    signal?.throwIfAborted();
    if (buffer.byteLength !== length) throw new Error('Incomplete native material response');
    return unpack(buffer);
  }

  private control<T>(run: () => Promise<T>): Promise<T> {
    const result = this.controls.then(run);
    this.controls = result.catch(() => {});
    return result;
  }

  call(id: number, job: SatelliteJob, signal?: AbortSignal): Promise<SatelliteReply> {
    if (job.kind === 'tile') return this.tile(id, job.tile, signal);
    return this.control(async () => {
      if (this.closed) throw new DOMException('Native material producer disposed', 'AbortError');
      if (job.kind === 'source') {
        await this.register(job.source);
        this.source = job.source;
        this.material = this.waterGeometry = undefined;
      } else if (job.kind === 'rasters') {
        if (!this.source) throw new Error('Native material source is missing');
        const source = { ...this.source, ...Object.fromEntries(Object.entries(job.rasters).filter(([, field]) => field !== undefined)) };
        try {
          await this.register(job.rasters, this.handle);
        } catch (error) {
          if (!(error instanceof MaterialRequestError && error.missing)) throw error;
          await this.register(source);
          if (this.material) await this.configure(this.material);
        }
        this.source = source;
      } else if (job.kind === 'material') {
        try {
          await this.configure(job.material);
        } catch (error) {
          if (!(error instanceof MaterialRequestError && error.missing) || !this.source) throw error;
          await this.register(this.source);
          await this.configure(job.material);
        }
        this.material = job.material;
      }
      return { id, kind: 'configured', mode: 'native' };
    });
  }

  private async register(fields: SatelliteRasters | SatelliteSource, previousSourceHandle?: number): Promise<void> {
    const { rasters, payload } = rasterPayload(fields);
    if (!rasters.length && previousSourceHandle !== undefined) return;
    const reply = await this.request({ op: 'register', previousSourceHandle, rasters }, payload);
    const { sourceHandle, materialIdentity } = reply.header;
    if (typeof sourceHandle !== 'number' || !Number.isInteger(sourceHandle) || sourceHandle < 1 || sourceHandle > 0xffffffff || (typeof materialIdentity !== 'string' && materialIdentity !== null) || reply.bytes.length) {
      throw new Error('Invalid native material registration reply');
    }
    this.handle = sourceHandle;
    this.identity = materialIdentity ?? undefined;
  }

  private async configure(material: SatelliteMaterial): Promise<void> {
    const source = this.source;
    const sourceHandle = this.handle;
    if (!source || sourceHandle === undefined) throw new Error('Native material source is missing');
    const { x, y, width } = source.height;
    const { rivers, estuaries, riverRegime, waterGeometryKey } = material;
    const geometry = this.waterGeometry?.key === waterGeometryKey ? this.waterGeometry : { key: waterGeometryKey, index: new SatelliteRivers(x, y, width, rivers, estuaries, riverRegime) };
    const heightEncoding = satelliteEncoding(material);
    const reply = await this.request({ op: 'configure', sourceHandle, recipe: satelliteRecipe(material), heightEncoding });
    const { materialIdentity } = reply.header;
    if (reply.header.sourceHandle !== sourceHandle || typeof materialIdentity !== 'string' || !/^m1-[0-9a-f]{32}$/.test(materialIdentity) || !matchesMaterialEncoding(reply.header.heightEncoding, heightEncoding) || reply.bytes.length) {
      throw new Error('Invalid native material configuration reply');
    }
    this.identity = materialIdentity;
    this.waterGeometry = geometry;
  }

  private async tile(id: number, tile: SatelliteTileAddress & { level: number }, signal?: AbortSignal): Promise<SatelliteReply> {
    signal?.throwIfAborted();
    const material = this.material;
    const geometry = this.waterGeometry;
    const initialHandle = this.handle;
    if (this.closed || !material || !geometry || initialHandle === undefined) throw new Error('Native material source is unconfigured');
    const start = performance.now();
    const capsules = bytes(geometry.index.forTile(tile));
    const produce = async () => {
      if (this.material !== material || !this.identity || this.handle === undefined || this.closed) throw new DOMException('Native material revision superseded', 'AbortError');
      const request = materialTileRequest(this.handle, this.identity, id, tile.level, tile);
      const reply = await this.request({ op: 'tile', request }, [capsules], signal);
      validateSatellitePlanes(reply.header, reply.bytes, request, satelliteEncoding(material));
      if (this.handle !== request.sourceHandle || this.identity !== request.materialIdentity || this.closed) throw new DOMException('Native material revision superseded', 'AbortError');
      return reply.bytes;
    };
    let result: Uint8Array;
    try {
      result = await produce();
    } catch (error) {
      if (!(error instanceof MaterialRequestError && error.missing)) throw error;
      await this.control(async () => {
        signal?.throwIfAborted();
        if (this.material !== material || !this.source || this.closed) throw new DOMException('Native material revision superseded', 'AbortError');
        if (this.handle !== initialHandle) return;
        await this.register(this.source);
        await this.configure(material);
      });
      result = await produce();
    }
    return { id, kind: 'tile', bytes: result, ms: performance.now() - start };
  }

  dispose(): void {
    this.closed = true;
    void this.control(async () => {
      const sourceHandle = this.handle;
      this.handle = this.identity = undefined;
      this.source = this.material = this.waterGeometry = undefined;
      if (sourceHandle !== undefined) await this.request({ op: 'release', sourceHandle });
    }).catch(() => {});
  }
}
