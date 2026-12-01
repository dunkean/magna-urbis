import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import { wasmWorkerOptions } from '../../../../rust/bridge/wasmThreads';
import { MATERIAL_LAYOUT_VERSION, MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, type MaterialGroundTiles, type MaterialTileSource } from '../../render/live/contract';
import type { MaterialLight } from '../../render/live/materialLight';
import { TileCache } from '../../render/live/tileCache';
import type { BrushOptions, BrushClearance } from '../../render/live/stampProducts';
import { openNativeTileCache } from '../../render/live/tileCacheNative';
import { materialSourceIdentity } from './materialInputs';
import { MATERIAL_GRID_ORDER, STORED_MATERIAL_PLANES, materialTileCoordinates, type MaterialConfiguration, type MaterialJob, type MaterialReply, type MaterialSource, type MaterialTilePayload } from './materialTileProtocol';
import { NativeMaterialTiles, nativeMaterialRuntime } from './nativeMaterialTiles';
import { gpuFamilyFor } from '../../render/ground/families';
import type { GroundBakeContext } from '../../render/ground/module';
import type { GroundFamily } from '../../render/ground/assemble';

let prewarmed: Worker | undefined;
let nextRevision = 0;

/** The producer is what a navigation waits for: on a desktop it takes all cores but the page's and the GPU process's
 * (the shared default keeps 8 for the other WASM jobs). Small or handheld devices keep the shared default. */
function materialThreads(): number | undefined {
  const requested = Number(new URLSearchParams(location.search).get('materialThreads'));
  if (requested === 4 || requested === 15) return requested;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory;
  if (handheldDevice() || (memory !== undefined && memory <= 4) || !(navigator.hardwareConcurrency > 0)) return undefined;
  return Math.max(1, Math.min(15, navigator.hardwareConcurrency - 2));
}

function startWorker(): Worker {
  const worker = new Worker(new URL('./materialTiles.worker.ts', import.meta.url), { ...wasmWorkerOptions('magna-material', materialThreads()), type: 'module' });
  performance.mark('material:pool-start');
  const started = (event: MessageEvent<MaterialReply>): void => {
    const reply = event.data;
    if (reply.id !== 0) return;
    worker.removeEventListener('message', started);
    if (reply.kind === 'configured') performance.mark('material:pool-ready', { detail: { mode: reply.mode, threads: reply.threads } });
  };
  worker.addEventListener('message', started);
  worker.postMessage({ id: 0, kind: 'start' });
  return worker;
}

/** Start the pool while the V2 page mounts and the first map opens. */
export function warmMaterialPool(): void {
  try {
    if (prewarmed || typeof Worker === 'undefined' || nativeMaterialRuntime()) return;
    const worker = (prewarmed = startWorker());
    worker.addEventListener(
      'error',
      () => {
        if (prewarmed !== worker) return;
        prewarmed = undefined;
        worker.terminate();
      },
      { once: true },
    );
  } catch {
    // The controller can retry construction on demand.
  }
}

interface MaterialRevision {
  id: number;
  source: MaterialSource;
  world: string;
  configuration: MaterialConfiguration;
  key: string;
  provisional: boolean;
  abort: AbortController;
  ready: Promise<boolean>;
  root: Promise<MaterialTilePayload>;
  rootSource?: MaterialTileSource;
  rootMs?: number;
  /** Set when the GPU bakes this revision's refinements: the same recipe JSON and grids the producer received. */
  gpu?: { context: GroundBakeContext; family: GroundFamily };
}

/** One controller, with either the native desktop transport or the browser worker. */
export class MaterialTiles implements MaterialGroundTiles {
  private readonly native?: NativeMaterialTiles;
  private readonly cache: TileCache;
  private worker?: Worker;
  private id = 0;
  private readonly jobs = new Map<number, { resolve: (value: MaterialReply) => void; reject: (error: Error) => void }>();
  private registered?: { source: MaterialSource; world: string; persistent: boolean };
  private current?: MaterialRevision;
  private previous?: MaterialRevision;
  private controls = Promise.resolve();
  private bakeLane = Promise.resolve();
  private light!: MaterialLight;
  private rootTile?: { revision: MaterialRevision; tile: MaterialTilePayload };
  private image?: HTMLCanvasElement;
  private imageTile?: MaterialTilePayload;
  private disposed = false;

  constructor(
    private readonly invalidate: () => void,
    private readonly onError: (error: unknown) => void,
  ) {
    const runtime = nativeMaterialRuntime();
    if (runtime) this.native = new NativeMaterialTiles(runtime);
    this.cache = runtime ? new TileCache(() => openNativeTileCache(runtime)) : new TileCache();
  }

  get backend(): 'native-material' | 'wasm-material' {
    return this.native ? 'native-material' : 'wasm-material';
  }

  configure(source: MaterialSource, world: string, configuration: MaterialConfiguration, light: MaterialLight, provisional = false): Promise<MaterialTilePayload> {
    this.light = light;
    const key = JSON.stringify([configuration.recipe, configuration.heightEncoding, configuration.waterGeometryKey]);
    const current = this.current;
    if (current && !current.abort.signal.aborted && source === current.source && world === current.world && key === current.key && provisional === current.provisional) return current.root;
    current?.abort.abort();
    const abort = new AbortController();
    const id = ++nextRevision;
    const started = performance.now();
    const ready = this.controls.then(async () => {
      abort.signal.throwIfAborted();
      const persistent = await this.retain(source, world, configuration.recipe.kind !== 'flat', abort.signal);
      abort.signal.throwIfAborted();
      await this.control({ kind: 'material', material: configuration });
      return persistent;
    });
    this.controls = ready.then(
      () => {},
      () => {},
    );
    const root = ready
      .then(persistent => this.bake(revision, persistent, 0, 0, 0, MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER))
      .then(tile => {
        abort.signal.throwIfAborted();
        revision.rootMs = performance.now() - started;
        revision.rootSource = tile.source;
        this.rootTile = { revision, tile };
        this.invalidate();
        return tile;
      });
    const revision: MaterialRevision = { id, source, world, configuration, key, provisional, abort, ready, root };
    const family = gpuFamilyFor(configuration.recipe);
    // Phase 1 seam: the GPU bakes the Physical refinements it supports; the Rust producer keeps the root and every other recipe.
    if (family && configuration.recipe.kind === 'physical') revision.gpu = { family, context: { recipe: configuration.recipe, source, configuration, heightEncoding: configuration.heightEncoding } };
    this.previous = this.rootTile?.revision;
    this.current = revision;
    performance.mark('material:revision', { detail: { revision: id, recipe: configuration.recipe.kind } });
    void root.catch(error => {
      if (this.current !== revision || this.disposed) return;
      abort.abort();
      this.onError(error);
    });
    return root;
  }

  private async retain(source: MaterialSource, world: string, cacheable: boolean, signal: AbortSignal): Promise<boolean> {
    const previous = this.registered;
    if (previous?.source === source && previous.world === world) {
      if (previous.persistent && cacheable) this.cache.prepare();
      return previous.persistent;
    }

    const sourceIdentity = await materialSourceIdentity(source, world);
    signal.throwIfAborted();
    if (sourceIdentity && cacheable) this.cache.prepare();
    const changed = MATERIAL_GRID_ORDER.filter(kind => source[kind] !== previous?.source[kind]);
    if (previous?.world === world && !changed.length) return previous.persistent;
    const patch = previous && previous.world === world && changed.every(kind => kind !== 'height' && source[kind] !== undefined);
    if (patch) {
      const rasters = Object.fromEntries(changed.map(kind => [kind, source[kind]]));
      await this.control({ kind: 'rasters', rasters, sourceIdentity });
    } else await this.control({ kind: 'source', source, sourceIdentity });
    this.registered = { source, world, persistent: !!sourceIdentity };
    return !!sourceIdentity;
  }

  private async control(job: Extract<MaterialJob, { kind: 'source' | 'rasters' | 'material' }>): Promise<void> {
    const start = performance.now();
    const result = await this.call(job);
    if (result.kind !== 'configured') throw new Error('Material producer did not retain the requested inputs');
    performance.measure(`material:${job.kind}-${this.native ? 'native' : 'worker'}`, { start });
  }

  contentRevision(): number {
    return this.current?.id ?? 0;
  }

  lighting(): MaterialLight {
    return this.light;
  }

  ready(): Promise<MaterialTilePayload> | undefined {
    return this.current?.root;
  }

  evidence(id: number) {
    const revision = this.current?.id === id ? this.current : this.previous?.id === id ? this.previous : undefined;
    return { producer: this.backend, rootSource: revision?.rootSource, timings: revision?.rootMs === undefined ? undefined : { rootMs: revision.rootMs } };
  }

  presentedPreviewRevision(): number | undefined {
    return this.rootTile?.revision.id;
  }

  groundBake(): { context: GroundBakeContext; family: GroundFamily } | undefined {
    const revision = this.current;
    return revision && !revision.provisional && !revision.abort.signal.aborted ? revision.gpu : undefined;
  }

  materialTile(tier: number, x: number, y: number, pixels: number, gutter: number, signal?: AbortSignal): Promise<MaterialTilePayload> {
    const revision = this.current!;
    if (tier === 0 || revision.configuration.recipe.kind === 'flat') return revision.root;
    if (revision.provisional) {
      // Work requested against the provisional root becomes obsolete when the retained source is published.
      const cancelled = signal ? AbortSignal.any([revision.abort.signal, signal]) : revision.abort.signal;
      return new Promise((_, reject) => {
        if (cancelled.aborted) reject(cancelled.reason);
        else cancelled.addEventListener('abort', () => reject(cancelled.reason), { once: true });
      });
    }
    return revision.ready
      .then(persistent => this.bake(revision, persistent, tier, x, y, pixels, gutter, signal))
      .catch(error => {
        if (!revision.abort.signal.aborted && !signal?.aborted) this.onError(error);
        throw error;
      });
  }

  async brushStamps(options: BrushOptions, geometry: BrushClearance, signal: AbortSignal): Promise<Float32Array> {
    const revision = this.current!;
    const active = AbortSignal.any([revision.abort.signal, signal]);
    await revision.ready;
    active.throwIfAborted();
    const result = await this.call({ kind: 'stamps', options, geometry }, active);
    active.throwIfAborted();
    if (result.kind !== 'stamps') throw new Error('Material producer did not return a stamp plan');
    return result.plan;
  }

  private async bake(revision: MaterialRevision, persistent: boolean, level: number, x: number, y: number, pixels: number, gutter: number, requestSignal?: AbortSignal): Promise<MaterialTilePayload> {
    const signal = requestSignal ? AbortSignal.any([revision.abort.signal, requestSignal]) : revision.abort.signal;
    signal.throwIfAborted();
    const metresPerPixel = Math.fround(revision.source.height.width / (2 ** level * pixels));
    const tile = { x: x * pixels - gutter, y: y * pixels - gutter, pixels, gutter, metresPerPixel, level };
    const produce = () => {
      const task = this.bakeLane.then(async () => {
        signal.throwIfAborted();
        const stop = !this.native && crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined' ? new Int32Array(new SharedArrayBuffer(4)) : undefined;
        performance.mark('material:tile-submit', { detail: { level, x, y, revision: revision.id } });
        const result = await this.call({ kind: 'tile', tile, stop }, signal);
        signal.throwIfAborted();
        if (result.kind !== 'tile') throw new Error('Material producer did not return a tile');
        performance.mark('material:tile-ready', { detail: { level, x, y, revision: revision.id, ms: result.ms } });
        return result.tile;
      });
      this.bakeLane = task.then(
        () => {},
        () => {},
      );
      return task;
    };
    // A flat sheet has no payload to persist. Its root's declared planes also serve every finer address.
    if (!persistent || revision.configuration.recipe.kind === 'flat') return { ...(await produce()), source: 'producer' };
    // The producer hashes the retained region. Only the storage read and validation share the cache lookup deadline.
    const keyStarted = performance.now();
    const result = await this.call({ kind: 'key', tile }, signal).catch(() => undefined);
    signal.throwIfAborted();
    const producerKey = result?.kind === 'key' && result.key && /^t1-[0-9a-f]{32}$/.test(result.key) ? result.key : undefined;
    performance.measure('material:cache-key', { start: keyStarted, detail: { level, x, y, revision: revision.id, key: producerKey } });
    if (!producerKey) return { ...(await produce()), source: 'producer' };
    const header: MaterialTilePayload['header'] = { layoutVersion: MATERIAL_LAYOUT_VERSION, heightEncoding: revision.configuration.heightEncoding, constantPlanes: STORED_MATERIAL_PLANES };
    const lookupStarted = performance.now();
    let lookupEnded: number | undefined;
    const cached = await this.cache.load(
      { ...materialTileCoordinates(level, tile), ...header, producerKey },
      async () => {
        lookupEnded = performance.now();
        return (await produce()).bytes;
      },
      signal,
    );
    performance.measure('material:cache-load', { start: lookupStarted, end: lookupEnded, detail: { level, x, y, revision: revision.id, source: cached.source } });
    return { header, ...cached };
  }

  private call(job: MaterialJob, signal?: AbortSignal): Promise<MaterialReply> {
    signal?.throwIfAborted();
    if (this.disposed) return Promise.reject(new DOMException('Material producer disposed', 'AbortError'));
    const id = ++this.id;
    if (this.native) return this.native.call(id, job, signal);
    let cancel: (() => void) | undefined;
    const reply = new Promise<MaterialReply>((resolve, reject) => {
      if (!this.worker) {
        const worker = prewarmed ?? startWorker();
        prewarmed = undefined;
        this.worker = worker;
        worker.onmessage = ({ data }: MessageEvent<MaterialReply>) => {
          const current = this.jobs.get(data.id);
          if (!current) return;
          this.jobs.delete(data.id);
          if (data.kind === 'error') current.reject(new Error(data.error));
          else current.resolve(data);
        };
        worker.onerror = event => {
          if (this.worker === worker) this.stop(new Error(event.message || 'Material tile worker stopped'));
        };
        worker.onmessageerror = () => {
          if (this.worker === worker) this.stop(new Error('Material tile worker reply could not be decoded'));
        };
      }
      const worker = this.worker;
      this.jobs.set(id, { resolve, reject });
      try {
        worker.postMessage({ ...job, id });
        if (job.kind === 'tile') {
          cancel = () => {
            if (job.stop) Atomics.store(job.stop, 0, 1);
            else if (this.worker === worker) worker.postMessage({ kind: 'cancel', id });
            performance.mark('material:tile-cancelled', { detail: { id } });
          };
          signal?.addEventListener('abort', cancel, { once: true });
        } else if (job.kind === 'stamps') {
          cancel = () => {
            this.jobs.delete(id);
            reject(signal?.reason);
          };
          signal?.addEventListener('abort', cancel, { once: true });
        }
      } catch (error) {
        this.jobs.delete(id);
        reject(error);
      }
    });
    return reply.finally(() => {
      if (cancel) signal?.removeEventListener('abort', cancel);
    });
  }

  /** The existing miniature and non-WebGL hosts can display the root's baked colour plane. */
  preview(): HTMLCanvasElement | undefined {
    const held = this.rootTile;
    if (!held || held.revision.source.height !== this.current?.source.height) return undefined;
    const { tile } = held;
    if (tile === this.imageTile) return this.image;
    const canvas = (this.image ??= document.createElement('canvas'));
    const n = MATERIAL_ROOT_PIXELS,
      pad = MATERIAL_TILE_GUTTER,
      side = n + 2 * pad;
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d')!,
      image = ctx.createImageData(n, n);
    const constant = tile.header.constantPlanes[0];
    const colour = constant ?? tile.bytes;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const at = constant ? 0 : ((y + pad) * side + x + pad) * 4;
        const i = (y * n + x) * 4;
        image.data[i] = colour[at];
        image.data[i + 1] = colour[at + 1];
        image.data[i + 2] = colour[at + 2];
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    this.imageTile = tile;
    return canvas;
  }

  private stop(error: Error): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.registered = undefined;
    for (const job of this.jobs.values()) job.reject(error);
    this.jobs.clear();
  }

  dispose(): void {
    this.disposed = true;
    this.current?.abort.abort();
    this.native?.dispose();
    this.stop(new DOMException('Material tile producer disposed', 'AbortError'));
  }
}
