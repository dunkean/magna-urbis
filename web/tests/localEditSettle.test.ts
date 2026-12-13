import { describe, expect, it } from 'vitest';
import { createDisplayFollowUp } from '../src/v2/localEditSettle';

const deferred = () => {
  let resolve!: () => void, reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('local edit display follow-up (E15)', () => {
  it('reports the latest run as current once its display settles', async () => {
    const follow = createDisplayFollowUp();
    const token = follow.claim();
    const display = deferred();
    const calls: [boolean, unknown][] = [];
    const done = follow.follow(display.promise, token, (current, error) => calls.push([current, error]));
    expect(calls).toEqual([]);
    display.resolve();
    await done;
    expect(calls).toEqual([[true, undefined]]);
  });

  it('marks an overtaken run stale: the last choice wins', async () => {
    const follow = createDisplayFollowUp();
    const first = follow.claim(),
      firstDisplay = deferred();
    const seen: string[] = [];
    const a = follow.follow(firstDisplay.promise, first, current => seen.push(`first:${current}`));
    const second = follow.claim(),
      secondDisplay = deferred();
    const b = follow.follow(secondDisplay.promise, second, current => seen.push(`second:${current}`));
    expect(follow.current(first)).toBe(false);
    expect(follow.current(second)).toBe(true);
    secondDisplay.resolve();
    firstDisplay.resolve();
    await Promise.all([a, b]);
    expect(seen.sort()).toEqual(['first:false', 'second:true']);
  });

  it('never rejects and hands the display failure to the callback', async () => {
    const follow = createDisplayFollowUp();
    const token = follow.claim();
    let failure: unknown;
    await follow.follow(Promise.reject(new Error('timeout')), token, (_current, error) => (failure = error));
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toBe('timeout');
  });
});
