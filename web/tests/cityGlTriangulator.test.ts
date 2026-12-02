import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CityGlPacker } from '../src/render/cityGlBuild';
import { Triangulator } from '../src/render/city/gl/triangulator';

// Counts the triangulations made on this thread: a canceled run must make none.
const onThread = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../src/render/cityGlBuild', async original => {
  const module = await original<typeof import('../src/render/cityGlBuild')>();
  return {
    ...module,
    triangulatePolygons: (...args: Parameters<typeof module.triangulatePolygons>) => {
      onThread.calls++;
      return module.triangulatePolygons(...args);
    },
  };
});

/** A worker that never answers on its own: the test fails it, or lets its timeout run. */
class SilentWorker {
  static made: SilentWorker[] = [];
  onmessage?: (e: MessageEvent) => void;
  onerror?: (e: ErrorEvent) => void;
  posted = 0;
  terminated = false;
  constructor() {
    SilentWorker.made.push(this);
  }
  postMessage(): void {
    this.posted++;
  }
  terminate(): void {
    this.terminated = true;
  }
}

/** More than the 3,000 polygons below which the triangulator stays on this thread. */
function manySquares() {
  const packer = new CityGlPacker({ x: 0, y: 0 });
  for (let i = 0; i < 3200; i++) {
    const x = (i % 80) * 4,
      y = Math.floor(i / 80) * 4;
    packer.add(
      {
        outer: [
          { x, y },
          { x: x + 2, y },
          { x: x + 2, y: y + 2 },
          { x, y: y + 2 },
        ],
        holes: [],
      },
      i,
    );
  }
  return packer.done();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', SilentWorker);
  SilentWorker.made = [];
  onThread.calls = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('settles at once when a worker fails, and triangulates on this thread once', async () => {
  const triangulator = new Triangulator();
  const run = triangulator.run([{ key: 1, polygons: manySquares() }], 2, 'plan', [1], () => true);
  expect(SilentWorker.made).toHaveLength(2);
  SilentWorker.made[0].onerror?.(new Event('error') as ErrorEvent);
  const result = await run;
  expect(result?.workers).toBe(0);
  expect(onThread.calls).toBe(1);
  // The other slice's timer was dropped with it: a minute later nothing runs again.
  await vi.advanceTimersByTimeAsync(61000);
  expect(onThread.calls).toBe(1);
  expect(vi.getTimerCount()).toBe(0);
  triangulator.dispose();
});

it('makes no triangulation for a run disposed while its workers are busy, even past the timeout', async () => {
  const triangulator = new Triangulator();
  const run = triangulator.run([{ key: 1, polygons: manySquares() }], 2, 'plan', [1], () => true);
  triangulator.dispose();
  expect(await run).toBeUndefined();
  expect(SilentWorker.made.every(w => w.terminated)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(61000);
  expect(onThread.calls).toBe(0);
});

it('does not fall back on this thread for a run its caller no longer wants', async () => {
  const triangulator = new Triangulator();
  let wanted = true;
  const run = triangulator.run([{ key: 1, polygons: manySquares() }], 2, 'plan', [1], () => wanted);
  wanted = false;
  await vi.advanceTimersByTimeAsync(60000);
  expect(await run).toBeUndefined();
  expect(onThread.calls).toBe(0);
  triangulator.dispose();
});
