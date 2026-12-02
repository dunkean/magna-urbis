/**
 * Triangulation of the GPU town's polygons over a pool of workers (cityGlWorker.ts), on this thread for small
 * scenes or without workers. Owned by renderer.ts. Each kind of packing (the plan, the buildings) keeps its last
 * triangulation: a new packing triangulates only the polygons it does not repeat (triangulationCache.ts).
 */
import { mergeTriangulations, slicePolygons, splitPolygons, triangulatePolygons, type CityGlFillSource, type CityGlTriangulation } from '../../cityGlBuild';
import { countWork } from '../../workCount';
import { assembleTriangulation, polygonHashes, reusePlan, type HeldTriangulation } from './triangulationCache';
import { concatPolygons, splitTriangulation } from './pages';

type Polygons = CityGlFillSource['polygons'];
const EMPTY: CityGlTriangulation = { triangles: new Uint32Array(), lines: new Uint32Array(), polyTriangles: new Uint32Array(), polyLines: new Uint32Array() };
/** A worker that has not answered by then is taken as failed: its run falls back to this thread. */
const WORKER_TIMEOUT_MS = 60000;

/** One slice posted to a worker. It settles exactly once: by the worker's answer, the worker's error, the timeout or
 * the disposal; each of them removes it and clears its timer. */
interface Job {
  worker: Worker;
  timer: ReturnType<typeof setTimeout>;
  resolve(result: CityGlTriangulation): void;
  reject(error: Error): void;
}

export class Triangulator {
  private workers: Worker[] = [];
  private next = 1;
  private readonly jobs = new Map<number, Job>();
  private broken = false;
  private disposed = false;
  private readonly held = new Map<string, Map<number, HeldTriangulation>>();
  private readonly revisions = new Map<string, number>();
  /** Removes job `id` and stops its timer; undefined once it has settled. */
  private settle(id: number): Job | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    this.jobs.delete(id);
    clearTimeout(job.timer);
    return job;
  }
  private pool(n: number): Worker[] {
    if (this.broken || this.disposed || typeof Worker === 'undefined' || n <= 0) return [];
    try {
      while (this.workers.length < n) {
        const w = new Worker(new URL('../../cityGlWorker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e: MessageEvent<CityGlTriangulation & { id: number }>) => this.settle(e.data.id)?.resolve(e.data);
        // A failed worker answers nothing more: its slices fail now rather than at the timeout.
        w.onerror = () => {
          this.broken = true;
          for (const [id, job] of [...this.jobs]) if (job.worker === w) this.settle(id)!.reject(new Error('cityGl worker failed'));
        };
        this.workers.push(w);
      }
    } catch {
      this.broken = true;
      return [];
    }
    return this.workers.slice(0, n);
  }
  /** Match within each repacked region, then triangulate the unmatched polygons together across the worker pool.
   * `current`: the caller still wants this run. A run whose workers fail once it is no longer wanted ends with
   * undefined instead of triangulating everything again on this thread. */
  async run(regions: readonly { key: number; polygons: Polygons }[], workers: number, kind: string, liveKeys: readonly number[], current: () => boolean): Promise<{ results: CityGlTriangulation[]; workers: number; triangulated: number } | undefined> {
    const revision = (this.revisions.get(kind) ?? 0) + 1;
    this.revisions.set(kind, revision);
    const held = this.held.get(kind) ?? new Map<number, HeldTriangulation>();
    const plans = regions.map(({ key, polygons }) => {
      const previous = held.get(key);
      const hashes = previous ? polygonHashes(polygons) : undefined;
      const reuse = previous && hashes ? reusePlan(previous, polygons, hashes) : undefined;
      return { previous, hashes, reuse, missing: reuse?.missing ?? polygons, count: reuse?.missingCount ?? polygons.polys.length - 1 };
    });
    const missing = plans.filter(plan => plan.count).map(plan => plan.missing);
    const all = missing.length ? await this.triangulate(missing.length === 1 ? missing[0] : concatPolygons(missing), workers, current) : { result: EMPTY, workers: 0 };
    if (!all) return undefined;
    const parts = missing.length === 1 ? [all.result] : splitTriangulation(all.result, missing);
    let part = 0;
    const latest = this.revisions.get(kind) === revision;
    const results = regions.map(({ key, polygons }, i) => {
      const { previous, hashes, reuse, count } = plans[i];
      const fresh = count ? parts[part++] : EMPTY;
      const result = reuse && count < reuse.from.length ? assembleTriangulation(previous, polygons, reuse.from, reuse.missing, fresh) : fresh;
      if (latest) held.set(key, { polygons, result, hashes });
      return result;
    });
    if (latest) {
      const live = new Set(liveKeys);
      for (const key of held.keys()) if (!live.has(key)) held.delete(key);
      this.held.set(kind, held);
    }
    return { results, workers: all.workers, triangulated: plans.reduce((sum, plan) => sum + plan.count, 0) };
  }
  /** Parallel when the packing is large and workers are available; otherwise on this thread. Undefined when the
   * workers failed after the caller stopped wanting the result, or the triangulator was disposed. */
  private async triangulate(p: Polygons, workers: number, current: () => boolean): Promise<{ result: CityGlTriangulation; workers: number } | undefined> {
    countWork('town.triangulate');
    const polys = p.polys.length - 1;
    const pool = polys > 3000 ? this.pool(workers) : [];
    if (!pool.length) return { result: triangulatePolygons(p), workers: 0 };
    const ranges = splitPolygons(p, pool.length),
      ids: number[] = [];
    try {
      const parts = await Promise.all(
        ranges.map(([from, to], k) => {
          const slice = slicePolygons(p, from, to),
            id = this.next++,
            worker = pool[k];
          ids.push(id);
          return new Promise<{ result: CityGlTriangulation; vertexOffset: number }>((resolve, reject) => {
            const timer = setTimeout(() => this.settle(id)?.reject(new Error('cityGl worker timeout')), WORKER_TIMEOUT_MS);
            this.jobs.set(id, { worker, timer, resolve: result => resolve({ result, vertexOffset: slice.vertexOffset }), reject });
            const { coords, rings, polys, hiddenEdges, omitOutline } = slice;
            const transfer: Transferable[] = [coords.buffer, rings.buffer, polys.buffer];
            if (hiddenEdges) transfer.push(hiddenEdges.buffer);
            if (omitOutline) transfer.push(omitOutline.buffer);
            worker.postMessage({ id, coords, rings, polys, hiddenEdges, omitOutline }, transfer);
          });
        }),
      );
      return { result: mergeTriangulations(parts), workers: pool.length };
    } catch {
      // The other slices of this run are not waited for: their answers and timers are dropped.
      for (const id of ids) this.settle(id);
      if (this.disposed || !current()) return undefined;
      this.broken = true;
      return { result: triangulatePolygons(p), workers: 0 };
    }
  }
  /** Ends every outstanding slice now: no timer outlives the triangulator and no run falls back to this thread. */
  dispose(): void {
    this.disposed = true;
    for (const id of [...this.jobs.keys()]) this.settle(id)!.reject(new Error('cityGl triangulator disposed'));
    this.workers.forEach(w => w.terminate());
    this.workers = [];
    this.held.clear();
    this.revisions.clear();
  }
}
