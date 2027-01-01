import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { answerWorkshop, connectMap, type ApplyResult } from '../../src/v2/atelier/mapLink';

type End = Parameters<typeof answerWorkshop>[0];
/** Two ends of a channel delivering at once. */
function wire(): [End, End] {
  const ends = [{ onmessage: null }, { onmessage: null }] as unknown as [End, End];
  ends.forEach((end, i) => (end.postMessage = (data: unknown) => ends[1 - i].onmessage?.call(ends[1 - i] as BroadcastChannel, { data: structuredClone(data) } as MessageEvent)));
  return ends;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('credits a late answer to the version it applied and says when the map is busy', async () => {
  const [workshop, map] = wire();
  const finish: (() => void)[] = [];
  const sources: string[] = [];
  answerWorkshop(
    map,
    source => {
      sources.push(source);
      return new Promise<void>(resolve => finish.push(resolve));
    },
    () => false,
  );
  const applied: string[] = [],
    settled: (ApplyResult | undefined)[] = [];
  const link = connectMap<string>(workshop, { applied: v => applied.push(v), settled: r => settled.push(r) }, 1000);
  link.send('first', 'A');
  expect(link.applying).toBe(true);
  vi.advanceTimersByTime(1000);
  expect(link.applying).toBe(false);
  expect(settled).toEqual([undefined]);

  link.send('second', 'B');
  expect(settled[1]).toEqual({ busy: true });
  expect(link.applying).toBe(false);
  expect(sources).toEqual(['A']);
  expect(applied).toEqual([]);

  finish[0]();
  await vi.runAllTimersAsync();
  expect(applied).toEqual(['first']);
  expect(settled).toHaveLength(2);

  link.send('second', 'B');
  finish[1]();
  await vi.runAllTimersAsync();
  expect(applied).toEqual(['first', 'second']);
  expect(settled[2]).toEqual({ ok: true });
});

it('reports a refused building without crediting it', async () => {
  const [workshop, map] = wire();
  answerWorkshop(
    map,
    () => Promise.reject(Error('Outside the plot')),
    () => false,
  );
  const applied = vi.fn(),
    settled = vi.fn();
  connectMap(workshop, { applied, settled }).send(1, 'A');
  await vi.runAllTimersAsync();
  expect(settled.mock.calls).toEqual([[{ error: 'Outside the plot' }]]);
  expect(applied).not.toHaveBeenCalled();
});
