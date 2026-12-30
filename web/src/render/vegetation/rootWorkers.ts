/**
 * The page's side of the root workers: the root blocks of the physical looks (Satellite) made off the page. A large wood took
 * the page's thread ten seconds, and every gesture waited behind its slices.
 *
 * A worker holds one source at a time (rootSource.ts). The page copies to it only the arrays it lacks, a few megabytes per slice:
 * an edit sends the rasters it remade, a new town its ground blocks. Blocks are then asked by their number, a few in flight,
 * and their answers wait in the job until the tree layer's next slice.
 */
import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import type { FarmTree } from '../farmTrees';
import type { YardTree } from '../terrain3dTrees';
import type { RootBlock } from './rootCache';
import { swapArrays, type RootArray, type RootMessage, type RootReply } from './rootJobs';
import type { TreeRootSource } from './rootSource';

/** A block asked of a worker: `block` once it is made. */
export interface RootJob {
  block?: RootBlock;
  /** The worker's own time (diagnostics). */
  ms: number;
}
interface Lane {
  worker: Worker;
  /** Arrays it holds. */
  held: Set<number>;
  jobs: Map<number, RootJob>;
}

/** Blocks in flight per worker: about a frame of its work (a dense block takes it a few milliseconds), so that it does not wait for the page's
 * next slice, and a camera that moves waits for no more than these before its own blocks are made. */
const IN_FLIGHT = 8;
/** Copied at a time (bytes): about 2 ms of the page. */
const COPY_BYTES = 4 << 20;
/** Without a request for this long, the workers end and give back their copies of the grids. */
const IDLE_MS = 60_000;

let arraySerial = 0;
const arrayIds = new WeakMap<RootArray, number>();
const arrayId = (array: RootArray): number => {
  let id = arrayIds.get(array);
  if (id === undefined) arrayIds.set(array, (id = ++arraySerial));
  return id;
};

export class RootWorkers {
  /** A worker could not start or failed: the page makes its blocks itself from then on. */
  failed = false;
  private lanes: Lane[] = [];
  private sending?: { source: TreeRootSource; steps: Generator<void, void>; sent: boolean };
  private serial = 0;
  private idle?: ReturnType<typeof setTimeout>;

  /** Two on a computer with cores to spare, each with its own copy of the grids; one otherwise. */
  private start(): void {
    const count = !handheldDevice() && (navigator.hardwareConcurrency || 4) >= 6 ? 2 : 1;
    while (this.lanes.length < count) {
      const lane: Lane = { worker: new Worker(new URL('./roots.worker.ts', import.meta.url), { type: 'module', name: 'magna-tree-roots' }), held: new Set(), jobs: new Map() };
      lane.worker.onmessage = ({ data }: MessageEvent<RootReply>) => {
        const job = lane.jobs.get(data.id);
        lane.jobs.delete(data.id);
        if (data.error) this.fail(data.error);
        else if (job) Object.assign(job, { block: data.block, ms: data.ms });
      };
      lane.worker.onerror = event => this.fail(event.message || 'worker stopped');
      lane.worker.onmessageerror = () => this.fail('unreadable answer');
      this.lanes.push(lane);
    }
  }

  /** Sends the workers what they lack of `source`, until `deadline`. False while something is left to send, and after a failure. */
  publish(source: TreeRootSource, deadline: number): boolean {
    if (this.failed) return false;
    try {
      if (this.sending?.source !== source) {
        this.start();
        this.sending = { source, steps: this.send(source), sent: false };
      }
      while (!this.sending.sent) {
        if (performance.now() >= deadline) return false;
        this.sending.sent = !!this.sending.steps.next().done;
      }
      return true;
    } catch (error) {
      this.fail(String(error));
      return false;
    }
  }

  private *send(source: TreeRootSource): Generator<void, void> {
    const arrays = new Map<number, RootArray>(),
      message: RootMessage = {
        kind: 'source',
        source: swapArrays(source, ArrayBuffer.isView, (array: RootArray) => {
          const id = arrayId(array);
          arrays.set(id, array);
          return { array: id };
        }),
      };
    let copied = 0;
    for (const { worker, held } of this.lanes) {
      for (const [id, array] of arrays) {
        if (held.has(id)) continue;
        // The page goes on using its array: a copy is transferred, made in parts (the holdings raster has up to 38 MB).
        const copy = new (array.constructor as new (length: number) => Uint8Array)(array.length),
          part = COPY_BYTES / array.BYTES_PER_ELEMENT;
        for (let at = 0; at < array.length; at += part) {
          const values = array.subarray(at, at + part);
          copy.set(values as Uint8Array, at);
          if ((copied += values.byteLength) >= COPY_BYTES) {
            copied = 0;
            yield;
          }
        }
        this.post(worker, { kind: 'array', array: id, data: copy }, [copy.buffer]);
        held.add(id);
      }
      this.post(worker, message);
      for (const id of held) if (!arrays.has(id)) held.delete(id);
    }
  }
  private post(worker: Worker, message: RootMessage, transfer: Transferable[] = []): void {
    worker.postMessage(message, transfer);
  }

  /** The least busy worker with room for one more block. Answers nobody waits for any more still count: the worker makes them first. */
  private lane(wide: boolean): Lane | undefined {
    const least = this.lanes.reduce<Lane | undefined>((best, lane) => (best && best.jobs.size <= lane.jobs.size ? best : lane), undefined);
    return least && least.jobs.size < (wide ? 3 * IN_FLIGHT : IN_FLIGHT) ? least : undefined;
  }
  /** Asks for a block of the source last published; undefined when the workers have enough to do. */
  request(bx: number, by: number, farms?: readonly FarmTree[], yards?: readonly YardTree[], wide = false): RootJob | undefined {
    // At rest on a large view, a small queue drains before the next redraw.
    // Keep the normal short queue on the move and when fetching the fringe.
    const lane = this.lane(wide);
    if (!lane) return undefined;
    const id = ++this.serial,
      job: RootJob = { ms: 0 };
    lane.jobs.set(id, job);
    this.post(lane.worker, { kind: 'block', id, bx, by, farms: farms?.length ? farms : undefined, yards: yards?.length ? yards : undefined });
    this.watch();
    return job;
  }
  private watch(): void {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => (this.lanes.some(lane => lane.jobs.size) ? this.watch() : this.stop()), IDLE_MS);
  }

  private fail(reason: string): void {
    if (this.failed) return;
    this.failed = true;
    console.warn('Tree root workers failed, the page makes the trees:', reason);
    this.stop();
  }
  private stop(): void {
    clearTimeout(this.idle);
    for (const { worker } of this.lanes) worker.terminate();
    this.lanes = [];
    this.sending = undefined;
  }
  dispose(): void {
    this.stop();
  }
}
