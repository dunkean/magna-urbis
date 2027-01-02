/** The page's side of the worker: what is wanted now, nearest first, and the buildings already made under a ceiling of memory. */
import type { RoofMode } from '../render/roofMode';
import { adoptHouseSurfaces } from '../render/houseSurfaceTexture';
import type { Answer, Job, Made } from './protocol';

/** Vertices and colours kept in the page. The oldest go first: a seed makes its building again in a few milliseconds. */
export const MADE_BYTES = 64 * 1048576;
/** Jobs the worker holds at once. The rest waits here, where scrolling on drops it. */
const AHEAD = 2;
/** A building that takes longer (ms) lets the others of the page go first. */
export const SLOW_MS = 50;

export type Wanted = Omit<Job, 'id'>;
export const keyOf = ({ culture, role, seed, detail, wear = 'auto', inside }: Wanted): string => `${culture}|${role}|${seed}|${detail satisfies RoofMode}|${wear}${inside ? '|inside' : ''}`;
export interface Failed {
  failed: string;
}
export const isMade = (result: Made | Failed | undefined): result is Made => !!result && 'vertices' in result;
const bytesOf = (result: Made | Failed): number => ('vertices' in result ? result.vertices.byteLength + result.look.byteLength : 0);

export interface Port {
  postMessage(job: Job): void;
  onmessage: ((event: MessageEvent<Answer>) => void) | null;
}
export class Builder {
  ready = false;
  broken?: string;
  private readonly results = new Map<string, Made | Failed>();
  private bytes = 0;
  private queue: Wanted[] = [];
  private readonly running = new Map<number, Wanted>();
  private readonly slow = new Set<string>();
  private next = 1;
  /** The first buildings also pay for the worker's own start. */
  private warming = 3;

  constructor(
    private readonly port: Port,
    private readonly changed: () => void,
    private readonly ceiling = MADE_BYTES,
  ) {
    port.onmessage = ({ data }) => this.take(data);
  }
  get(wanted: Wanted): Made | Failed | undefined {
    const key = keyOf(wanted),
      held = this.results.get(key);
    if (held) {
      this.results.delete(key);
      this.results.set(key, held);
    }
    return held;
  }
  /** The type of this culture is long to draw: its row shows each building when it comes. */
  isSlow = ({ culture, role }: Pick<Wanted, 'culture' | 'role'>): boolean => this.slow.has(`${culture}|${role}`);
  /** Everything the page shows or is about to, nearest first. What is not in the list any more is not made. */
  want(list: readonly Wanted[]): void {
    const running = new Set([...this.running.values()].map(keyOf)),
      missing = list.filter(wanted => !this.results.has(keyOf(wanted)) && !running.has(keyOf(wanted)));
    this.queue = [...missing.filter(wanted => !this.isSlow(wanted)), ...missing.filter(this.isSlow)];
    this.send();
  }
  get busy(): boolean {
    return this.running.size > 0 || this.queue.length > 0;
  }
  get held(): number {
    return this.bytes;
  }
  private send(): void {
    while (this.ready && !this.broken && this.running.size < AHEAD && this.queue.length) {
      const wanted = this.queue.shift()!,
        id = this.next++;
      this.running.set(id, wanted);
      this.port.postMessage({ id, ...wanted });
    }
  }
  private take(answer: Answer): void {
    if ('ready' in answer) this.ready = true;
    else if ('broken' in answer) this.broken = answer.broken;
    else {
      const id = 'made' in answer ? answer.made.id : answer.id,
        wanted = this.running.get(id);
      this.running.delete(id);
      // The layer numbers of its vertices are the worker's: taken even when nobody waits for the building any more.
      if ('made' in answer) adoptHouseSurfaces(answer.made.named.first, answer.made.named.list);
      if (wanted) {
        if ('made' in answer && --this.warming < 0 && answer.made.ms > SLOW_MS) this.slow.add(`${wanted.culture}|${wanted.role}`);
        this.keep(keyOf(wanted), 'made' in answer ? answer.made : { failed: answer.failed });
        this.queue = [...this.queue.filter(next => !this.isSlow(next)), ...this.queue.filter(this.isSlow)];
      }
    }
    this.send();
    this.changed();
  }
  private keep(key: string, result: Made | Failed): void {
    this.results.set(key, result);
    this.bytes += bytesOf(result);
    for (const [old, held] of this.results) {
      if (this.bytes <= this.ceiling || old === key) break;
      this.results.delete(old);
      this.bytes -= bytesOf(held);
    }
  }
}
