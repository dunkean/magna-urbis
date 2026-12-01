import { wasmWorkerOptions } from '../../../../rust/bridge/wasmThreads';
import type { MaterialGroundTiles } from '../../render/live/contract';
import { SATELLITE_GUTTER, SATELLITE_ROOT_PIXELS, type SatelliteLight } from '../../render/live/satelliteLight';
import { NativeMaterialTiles, nativeMaterialRuntime } from './nativeMaterialTiles';
import type { SatelliteJob, SatelliteMaterial, SatelliteReply, SatelliteSource } from './satelliteTileProtocol';

let prewarmed: Worker | undefined;

function startWorker(): Worker {
  const requested = Number(new URLSearchParams(location.search).get('satelliteThreads'));
  const worker = new Worker(new URL('./satelliteTiles.worker.ts', import.meta.url), { ...wasmWorkerOptions('magna-satellite', requested === 4 || requested === 15 ? requested : undefined), type: 'module' });
  performance.mark('satellite:pool-start');
  const started = (event: MessageEvent<SatelliteReply>): void => {
    const reply = event.data;
    if (reply.id !== 0) return;
    worker.removeEventListener('message', started);
    if (reply.kind === 'configured') performance.mark('satellite:pool-ready', { detail: { mode: reply.mode, threads: reply.threads } });
  };
  worker.addEventListener('message', started);
  worker.postMessage({ id: 0, kind: 'start' });
  return worker;
}

/** Start the pool while the V2 page mounts and the first map opens. */
export function warmSatellitePool(): void {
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
    // The style can retry worker construction when it needs a tile.
  }
}

/** One persistent controller for the material producer selected by the V2 runtime. */
export class SatelliteTiles implements MaterialGroundTiles {
  private readonly native?: NativeMaterialTiles;
  private worker?: Worker;
  private id = 0;
  private readonly jobs = new Map<number, { resolve: (value: SatelliteReply) => void; reject: (error: Error) => void }>();
  private source?: SatelliteSource;
  private sourceReady?: Promise<void>;
  private stagedTerrain?: { source: SatelliteSource; ready: Promise<void> };
  private detailReady?: Promise<void>;
  private materialKey?: string;
  private revision = 0;
  private revisionAbort = new AbortController();
  private configured?: Promise<void>;
  private bakeLane = Promise.resolve();
  private root?: Promise<Uint8Array>;
  private rootBytes?: Uint8Array;
  private light!: SatelliteLight;
  private image?: HTMLCanvasElement;
  private imageLight?: SatelliteLight;

  constructor(
    private readonly invalidate: () => void,
    private readonly onError: (error: unknown) => void,
  ) {
    const runtime = nativeMaterialRuntime();
    if (runtime) this.native = new NativeMaterialTiles(runtime);
  }

  prepareTerrain(source: SatelliteSource): void {
    if (this.source || this.stagedTerrain?.source === source) return;
    const ready = this.configureWorker({ kind: 'source', source });
    this.stagedTerrain = { source, ready };
    void ready.catch(() => {
      if (this.stagedTerrain?.ready === ready) this.stagedTerrain = undefined;
    });
  }

  configure(source: SatelliteSource, material: SatelliteMaterial, key: string, light: SatelliteLight, detail?: Promise<SatelliteSource['landDetail']>): void {
    this.light = light;
    if (source === this.source && key === this.materialKey) return;
    const sourceChanged = source !== this.source;
    this.source = source;
    this.materialKey = key;
    const revision = ++this.revision;
    this.revisionAbort.abort();
    this.revisionAbort = new AbortController();
    performance.mark('satellite:material-revision', { detail: { revision, date: material.date } });
    if (sourceChanged) {
      const staged = this.stagedTerrain;
      this.stagedTerrain = undefined;
      const { forest, occupation, bank, beach } = source;
      const upload = (staged?.source.height === source.height ? staged.ready.then(() => this.configureWorker({ kind: 'rasters', rasters: { forest, occupation, bank, beach } })) : this.configureWorker({ kind: 'source', source })).catch(error => {
        if (this.sourceReady === upload) {
          this.source = undefined;
          this.sourceReady = undefined;
        }
        throw error;
      });
      this.sourceReady = upload;
    }
    const revisionSignal = this.revisionAbort.signal;
    this.configured = this.sourceReady!.then(async () => {
      revisionSignal.throwIfAborted();
      await this.configureWorker({ kind: 'material', material });
      revisionSignal.throwIfAborted();
    });
    this.root = this.configured
      .then(() => this.bake(0, 0, 0, SATELLITE_ROOT_PIXELS, SATELLITE_GUTTER, revisionSignal))
      .then(bytes => {
        if (revision === this.revision) {
          this.rootBytes = bytes;
          this.imageLight = undefined;
          this.invalidate();
        }
        return bytes;
      });
    if (sourceChanged) {
      this.detailReady =
        detail &&
        Promise.all([this.root.catch(() => {}), detail]).then(async ([, landDetail]) => {
          if (this.source === source && landDetail) await this.configureWorker({ kind: 'rasters', rasters: { landDetail } });
        });
      void this.detailReady?.catch(() => {});
    }
    void this.root.catch(error => {
      if (revision === this.revision) this.onError(error);
    });
  }

  private async configureWorker(job: Extract<SatelliteJob, { kind: 'source' | 'rasters' | 'material' }>): Promise<void> {
    const start = performance.now();
    await this.call(job);
    performance.measure(`satellite:${job.kind}-worker`, { start });
  }

  contentRevision(): number {
    return this.revision;
  }

  lighting(): SatelliteLight {
    return this.light;
  }

  ready(): Promise<Uint8Array> | undefined {
    return this.root;
  }

  materialTile(tier: number, x: number, y: number, pixels: number, gutter: number, signal?: AbortSignal): Promise<Uint8Array> {
    if (tier === 0) return this.root!;
    const revision = this.revision;
    const revisionSignal = this.revisionAbort.signal;
    return Promise.all([this.configured, this.detailReady])
      .then(() => this.bake(tier, x, y, pixels, gutter, revisionSignal, signal))
      .catch(error => {
        if (revision === this.revision && !signal?.aborted) this.onError(error);
        throw error;
      });
  }

  private bake(tier: number, x: number, y: number, pixels: number, gutter: number, revisionSignal: AbortSignal, signal?: AbortSignal): Promise<Uint8Array> {
    const revision = this.revision;
    const task = this.bakeLane.then(async () => {
      revisionSignal.throwIfAborted();
      signal?.throwIfAborted();
      const metresPerPixel = this.source!.height.width / (2 ** tier * pixels);
      performance.mark('satellite:tile-submit', { detail: { tier, x, y, revision } });
      const stop = !this.native && crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined' ? new Int32Array(new SharedArrayBuffer(4)) : undefined;
      const result = await this.call({ kind: 'tile', tile: { x: x * pixels - gutter, y: y * pixels - gutter, pixels, gutter, metresPerPixel, level: tier }, stop }, [revisionSignal, signal]);
      if (result.kind === 'cancelled') performance.mark('satellite:tile-discarded', { detail: { tier, x, y, revision } });
      revisionSignal.throwIfAborted();
      signal?.throwIfAborted();
      if (result.kind !== 'tile') throw new Error('Satellite worker did not return a tile');
      performance.mark('satellite:tile-ready', { detail: { tier, x, y, revision, ms: result.ms } });
      return result.bytes;
    });
    this.bakeLane = task.then(
      () => {},
      () => {},
    );
    return task;
  }

  private call(job: SatelliteJob, signals: (AbortSignal | undefined)[] = []): Promise<SatelliteReply> {
    if (this.native) {
      const active = signals.filter((signal): signal is AbortSignal => !!signal);
      return this.native.call(++this.id, job, active.length > 1 ? AbortSignal.any(active) : active[0]);
    }
    let cancel: (() => void) | undefined;
    const reply = new Promise<SatelliteReply>((resolve, reject) => {
      if (!this.worker) {
        const worker = prewarmed ?? startWorker();
        prewarmed = undefined;
        this.worker = worker;
        worker.onmessage = ({ data }: MessageEvent<SatelliteReply>) => {
          const current = this.jobs.get(data.id);
          if (!current) return;
          this.jobs.delete(data.id);
          if (data.kind === 'error') current.reject(new Error(data.error));
          else current.resolve(data);
        };
        worker.onerror = event => {
          if (this.worker === worker) this.stop(new Error(event.message || 'Satellite tile worker stopped'));
        };
        worker.onmessageerror = () => {
          if (this.worker === worker) this.stop(new Error('Satellite tile worker reply could not be decoded'));
        };
      }
      const id = ++this.id;
      this.jobs.set(id, { resolve, reject });
      try {
        const worker = this.worker;
        worker.postMessage({ ...job, id });
        if (job.kind === 'tile') {
          let cancelled = false;
          cancel = () => {
            if (cancelled) return;
            cancelled = true;
            if (job.stop) Atomics.store(job.stop, 0, 1);
            else if (this.worker === worker) worker.postMessage({ kind: 'cancel', id });
            performance.mark('satellite:tile-cancelled', { detail: { id } });
          };
          for (const signal of signals) signal?.addEventListener('abort', cancel, { once: true });
        }
      } catch (error) {
        this.jobs.delete(id);
        reject(error);
      }
    });
    return reply.finally(() => {
      if (cancel) for (const signal of signals) signal?.removeEventListener('abort', cancel);
    });
  }

  /** Coarse root for the miniature and for hosts without hardware WebGL2. */
  preview(): HTMLCanvasElement | undefined {
    const bytes = this.rootBytes;
    if (!bytes) return undefined;
    const light = this.light;
    if (this.image && light === this.imageLight) return this.image;
    const n = SATELLITE_ROOT_PIXELS,
      pad = SATELLITE_GUTTER,
      side = n + 2 * pad,
      plane = side * side * 4;
    const canvas = (this.image ??= document.createElement('canvas'));
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d')!,
      image = ctx.createImageData(n, n),
      [sunX, sunY, sunZ] = light.direction;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const at = ((y + pad) * side + x + pad) * 4,
          i = (y * n + x) * 4;
        const nx = bytes[plane + at] / 127.5 - 1,
          ny = bytes[plane + at + 1] / 127.5 - 1;
        const diffuse = Math.max(0, nx * sunX + ny * sunY + Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)) * sunZ),
          shade = Math.min(1.26, Math.max(0.44, 1 + 0.52 * light.strength * (diffuse - sunZ)));
        const r = bytes[at] * shade,
          g = bytes[at + 1] * shade,
          b = bytes[at + 2] * shade;
        const luma = 0.35 * 255 + 0.2126 * r + 0.7152 * g + 0.0722 * b;
        image.data[i] = light.night ? 0.16 * r + 0.018 * luma : r;
        image.data[i + 1] = light.night ? 0.23 * g + 0.029 * luma : g;
        image.data[i + 2] = light.night ? 0.38 * b + 0.065 * luma : b;
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);
    this.imageLight = light;
    return canvas;
  }

  private stop(error: Error): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.source = undefined;
    this.sourceReady = undefined;
    this.stagedTerrain = undefined;
    this.detailReady = undefined;
    for (const job of this.jobs.values()) job.reject(error);
    this.jobs.clear();
  }

  dispose(): void {
    this.revision++;
    this.revisionAbort.abort();
    this.native?.dispose();
    this.stop(new DOMException('Satellite tile producer disposed', 'AbortError'));
  }
}
