/** Conversation between a workshop tab and the map that opened it. Each request
 * has its own id, so a late answer is credited to the version it applied. */
import type { Point } from './types';

interface ApplyRequest {
  id: string;
  source: string;
  shift?: Point;
}
export type ApplyResult = { ok: true } | { busy: true } | { error: string };
type Channel = Pick<BroadcastChannel, 'postMessage' | 'onmessage'>;

/** Map side: one change at a time, and an answer to every request. */
export function answerWorkshop(channel: Channel, apply: (source: string, shift?: Point) => Promise<void>, closed: () => boolean) {
  let busy = false;
  channel.onmessage = async ({ data }) => {
    const { id, source, shift } = data as ApplyRequest;
    const reply = (result: ApplyResult) => {
      if (!closed()) channel.postMessage({ id, ...result });
    };
    if (busy) return reply({ busy: true });
    busy = true;
    try {
      await apply(source, shift);
      reply({ ok: true });
    } catch (e) {
      reply({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = false;
    }
  };
}

interface LinkEvents<T> {
  /** The map now shows this version, even when the answer came after the wait. */
  applied(version: T): void;
  /** End of the wait for the last request. Undefined when the map stayed silent. */
  settled(result?: ApplyResult): void;
}

/** Workshop side. */
export function connectMap<T>(channel: Channel, { applied, settled }: LinkEvents<T>, patience = 20000) {
  const sent = new Map<string, T>();
  let waiting: { id: string; timer: ReturnType<typeof setTimeout> } | undefined;
  const settle = (result?: ApplyResult) => {
    clearTimeout(waiting?.timer);
    waiting = undefined;
    settled(result);
  };
  channel.onmessage = ({ data }) => {
    const { id, ...result } = data as { id: string } & ApplyResult;
    if (!sent.has(id)) return;
    const version = sent.get(id)!;
    sent.delete(id);
    if ('ok' in result) applied(version);
    if (waiting?.id === id) settle(result);
  };
  return {
    get applying() {
      return !!waiting;
    },
    send(version: T, source: string, shift?: Point) {
      if (waiting) return;
      const id = crypto.randomUUID();
      sent.set(id, version);
      waiting = { id, timer: setTimeout(settle, patience) };
      channel.postMessage({ id, source, shift } satisfies ApplyRequest);
    },
  };
}
