import type { CityPlacementRequest } from '../../ui/urbanSilhouettes';
import type { SiteInput } from './siteTerrain';

type Job = { key: string; input: SiteInput; resolve: (requests: CityPlacementRequest[]) => void; reject: (error: Error) => void; tile: HTMLElement };
type Lane = { worker?: Worker; job?: Job; timer?: number };

// Keep a slow bank search out of the paint loop. Only the two workers
// may run Rust. The canvas is shared and each paint is synchronous.
export class SiteQueue {
  private cache = new Map<string, CityPlacementRequest[]>();
  private lanes: Lane[] = [{}, {}];
  private pending: Job[] = [];
  constructor(private grid: HTMLElement) {}

  request(input: SiteInput, tile: HTMLElement) {
    const key = JSON.stringify([input.culture, input.id, input.seed, input.bank, input.activity, input.cfg]);
    const hit = this.cache.get(key);
    if (hit) return Promise.resolve(hit);
    return new Promise<CityPlacementRequest[]>((resolve, reject) => {
      this.pending.push({ input, tile, key, resolve, reject });
      if (this.lanes.some(lane => !lane.job)) this.pump();
    });
  }

  private finish(lane: Lane, requests?: CityPlacementRequest[], error?: Error) {
    const job = lane.job;
    if (!job) return;
    clearTimeout(lane.timer);
    // A worker stays warm between rows. Its handlers capture the whole
    // previous job, including the tile and its detached siblings.
    if (lane.worker) {
      lane.worker.onmessage = null;
      lane.worker.onerror = null;
      lane.worker.onmessageerror = null;
    }
    lane.job = undefined;
    if (requests) {
      this.cache.set(job.key, requests);
      if (this.cache.size > 100) this.cache.delete(this.cache.keys().next().value!);
      job.resolve(requests);
    } else {
      lane.worker?.terminate();
      lane.worker = undefined;
      job.reject(error ?? Error('Site generation stopped'));
    }
    this.pump();
  }

  pump() {
    this.pending = this.pending.filter(job => {
      if (job.tile.isConnected) return true;
      job.reject(new DOMException('Detached', 'AbortError'));
      return false;
    });
    if (!this.pending.length || this.lanes.every(lane => lane.job)) return;
    if (this.pending.length > 1) {
      // Read layout only once per tile when a lane is actually available.
      const rect = this.grid.getBoundingClientRect();
      const distance = new Map<HTMLElement, number>();
      for (const { tile } of this.pending) {
        if (distance.has(tile)) continue;
        const row = tile.getBoundingClientRect();
        distance.set(tile, Math.max(rect.top + 32 - row.bottom, row.top - rect.bottom, 0));
      }
      this.pending.sort((a, b) => distance.get(a.tile)! - distance.get(b.tile)!);
    }
    for (const lane of this.lanes) {
      if (lane.job || !this.pending.length) continue;
      const job = (lane.job = this.pending.shift()!);
      try {
        const worker = (lane.worker ??= new Worker(new URL('./siteTerrain.worker.ts', import.meta.url), { type: 'module' }));
        worker.onmessage = ({ data }) => {
          if (lane.job === job) this.finish(lane, data.requests, data.error ? Error(data.error) : undefined);
        };
        worker.onerror = e => {
          if (lane.job === job) this.finish(lane, undefined, Error(e.message));
        };
        worker.onmessageerror = () => {
          if (lane.job === job) this.finish(lane, undefined, Error('MU · Invalid site response'));
        };
        lane.timer = window.setTimeout(() => this.finish(lane, undefined, Error('MU · Site timeout')), 30000);
        worker.postMessage(job.input);
      } catch (e) {
        this.finish(lane, undefined, e as Error);
      }
    }
  }

  clear() {
    for (const job of this.pending.splice(0)) job.reject(new DOMException('Detached', 'AbortError'));
    for (const lane of this.lanes) if (lane.job) this.finish(lane, undefined, new DOMException('Detached', 'AbortError'));
  }

  dispose() {
    this.clear();
    for (const lane of this.lanes) {
      lane.worker?.terminate();
      lane.worker = undefined;
    }
    this.cache.clear();
  }

  get busy() {
    return !!this.pending.length || this.lanes.some(l => l.job);
  }
}
