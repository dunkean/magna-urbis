/** The page's side of the house workers: a few houses at a time go to the least busy of them (houseTasks.ts), and what comes back
 * waits for the next slice of the buildings layer (buildingsAway.ts). */
import { deviceWorkerName, handheldDevice } from '../../../../rust/bridge/deviceClass';
import { visualEffects } from '../visualEffects';
import type { BuildingPaint, BuildingSeat } from './buildingsMesh';
import { lookOf, type HouseReply, type HouseRequest, type HouseTask } from './houseTasks';

interface Lane {
  worker: Worker;
  look: number;
  waiting: Map<number, (reply: HouseReply) => void>;
}
/** Tasks in a worker at once: it goes on while the page is busy, and a camera that turns waits for no more. */
const IN_FLIGHT = 3;
/** Without a request for this long, the workers end. */
const IDLE_MS = 60_000;
/** Half of the threads of the machine, which also prepare the ground and the trees. */
const lanesOf = (): number => (handheldDevice() ? 1 : Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) >> 1)));

export class HouseMeshers {
  /** A worker could not start or stopped: the page makes the houses itself from then on. */
  failed = typeof Worker === 'undefined';
  private lanes: Lane[] = [];
  private look?: Extract<HouseRequest, { look: unknown }>['look'];
  private lookFor?: unknown[];
  private looks = 0;
  private serial = 0;
  private idle?: ReturnType<typeof setTimeout>;

  /** Loads the workers, before the first house is asked. */
  warm(): void {
    if (this.failed || this.lanes.length) return;
    try {
      this.start();
      this.watch();
    } catch (error) {
      this.fail(String(error));
    }
  }
  private start(): void {
    for (let count = lanesOf(); this.lanes.length < count;) {
      const waiting: Lane['waiting'] = new Map(),
        worker = new Worker(new URL('./houseMesher.worker.ts', import.meta.url), { type: 'module', name: deviceWorkerName('magna-houses') });
      worker.onmessage = ({ data }: MessageEvent<HouseReply>) => {
        const answer = waiting.get(data.id);
        waiting.delete(data.id);
        answer?.(data);
      };
      worker.onerror = event => this.fail(event.message || 'worker stopped');
      worker.onmessageerror = () => this.fail('unreadable answer');
      this.lanes.push({ worker, look: 0, waiting });
    }
  }
  private free(): Lane | undefined {
    const least = this.lanes.reduce<Lane | undefined>((best, lane) => (best && best.waiting.size <= lane.waiting.size ? best : lane), undefined);
    return least && least.waiting.size < IN_FLIGHT ? least : undefined;
  }
  get room(): boolean {
    return !this.failed && (!this.lanes.length || !!this.free());
  }
  /** What the next tasks are painted with. */
  wear(paint: BuildingPaint, seat: NonNullable<BuildingSeat['own']>): void {
    const modes = (['minimal', 'flat', 'v2', 'crafted', 'ultra'] as const).map(mode => [mode, visualEffects(mode)] as const),
      now = [paint, seat, ...modes.map(([, effects]) => effects)];
    if (this.lookFor?.every((v, i) => v === now[i])) return;
    this.lookFor = now;
    this.look = lookOf(
      paint,
      seat,
      modes.map(([mode, effects]) => [mode, { ...effects }]),
    );
    this.looks++;
  }
  /** Sends a task; false when it cannot leave the page. `answer` may come after the houses are gone. */
  send(task: Omit<HouseTask, 'id'>, answer: (reply: HouseReply) => void): boolean {
    try {
      this.start();
      const lane = this.free() ?? this.lanes[0],
        id = ++this.serial;
      if (lane.look !== this.looks) this.post(lane, { look: this.look! });
      lane.look = this.looks;
      this.post(lane, { task: { ...task, id } });
      lane.waiting.set(id, answer);
      this.watch();
      return true;
    } catch (error) {
      if (!this.lanes.length) this.fail(String(error));
      return false;
    }
  }
  private post(lane: Lane, message: HouseRequest): void {
    lane.worker.postMessage(message);
  }
  private watch(): void {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => (this.lanes.some(lane => lane.waiting.size) ? this.watch() : this.stop()), IDLE_MS);
  }
  private fail(reason: string): void {
    if (this.failed) return;
    this.failed = true;
    console.warn('House workers failed, the page makes the houses:', reason);
    const waiting = this.lanes.flatMap(lane => [...lane.waiting]);
    this.stop();
    for (const [id, answer] of waiting) answer({ id, error: reason });
  }
  private stop(): void {
    clearTimeout(this.idle);
    for (const { worker } of this.lanes) worker.terminate();
    this.lanes = [];
  }
  dispose(): void {
    this.stop();
  }
}
