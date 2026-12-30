import { afterEach, describe, expect, it, vi } from 'vitest';
import { SiteQueue } from '../../src/v2/atelier/siteQueue';

class WorkerStub {
  onmessage: ((event: { data: { requests: unknown[] } }) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessageerror: (() => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
}

function setup() {
  const workers: WorkerStub[] = [];
  vi.stubGlobal('window', { setTimeout });
  vi.stubGlobal(
    'Worker',
    class extends WorkerStub {
      constructor() {
        super();
        workers.push(this);
      }
    },
  );
  const bounds = vi.fn(() => ({ top: 0, bottom: 10 }));
  const tile = { isConnected: true, getBoundingClientRect: bounds } as unknown as HTMLElement;
  const queue = new SiteQueue(tile);
  const request = (seed: number) => queue.request({ id: 'mill', culture: 'test', cfg: '{}', bank: true, activity: false, seed }, tile);
  return { queue, workers, request, bounds, tile };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('isolated sheet workers', () => {
  it('releases completed tile handlers, reuses the worker and terminates it on disposal', async () => {
    const { queue, workers, request } = setup();
    const first = request(1);
    const worker = workers[0];
    worker.onmessage!({ data: { requests: [] } });
    await expect(first).resolves.toEqual([]);
    expect(worker.onmessage).toBeNull();
    expect(worker.onerror).toBeNull();
    expect(worker.onmessageerror).toBeNull();
    const next = request(2);
    expect(workers).toHaveLength(1);
    worker.onmessage!({ data: { requests: [] } });
    await next;
    queue.dispose();
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(queue.busy).toBe(false);
  });

  it('defers layout until a worker is free and keeps different terrain configurations separate', async () => {
    const { queue, workers, request, bounds, tile } = setup();
    const all = Promise.allSettled([request(1), request(2), request(3), request(4), request(5)]);
    expect(bounds).not.toHaveBeenCalled();
    workers[0].onmessage!({ data: { requests: [] } });
    expect(bounds).toHaveBeenCalledTimes(2);
    queue.clear();
    await all;
    const next = queue.request({ id: 'mill', culture: 'test', seed: 1, cfg: '{}', bank: false, activity: false }, tile);
    expect(queue.busy).toBe(true);
    workers[2].onmessage!({ data: { requests: ['land'] } });
    await expect(next).resolves.toEqual(['land']);
    queue.dispose();
  });

  it('cancels both running lanes and the backlog without accepting a late response after refresh', async () => {
    const { queue, workers, request } = setup();
    const pending = Promise.allSettled([request(1), request(2), request(3)]);
    const late = workers[0].onmessage!;
    queue.clear();
    expect(await pending).toEqual(Array(3).fill({ status: 'rejected', reason: expect.objectContaining({ name: 'AbortError' }) }));
    expect(workers).toHaveLength(2);
    const next = request(1);
    late({ data: { requests: ['old'] } });
    expect(queue.busy).toBe(true);
    workers[2].onmessage!({ data: { requests: ['new'] } });
    await expect(next).resolves.toEqual(['new']);
    queue.dispose();
  });
});
