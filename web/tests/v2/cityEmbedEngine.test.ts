import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** The preview's worker, as the page sees it: what it was sent, and the means to answer. */
class FakeWorker {
  static started: FakeWorker[] = [];
  onerror?: () => void;
  terminated = false;
  towns: { source: string; answer: MessagePort }[] = [];
  constructor(readonly options: { name: string }) {
    FakeWorker.started.push(this);
  }
  postMessage(data: { source?: string }, ports: MessagePort[] = []) {
    if (data.source !== undefined) this.towns.push({ source: data.source, answer: ports[0] });
  }
  terminate() {
    this.terminated = true;
  }
}
vi.mock('../../src/v2/cityEmbed.worker?worker', () => ({ default: FakeWorker }));
vi.mock('../../../rust/pkg/wasm/magna_urbis_wasm_bg.wasm?url&inline', () => ({ default: 'engine.wasm' }));
const failures = vi.hoisted(() => ({ threads: 0 }));
vi.mock('../../../rust/bridge/wasmThreads', () => ({ previewEngineRest: async () => undefined, publishWasmThreads: () => {}, threadsPackage: () => undefined, wasmWorkerFailed: () => failures.threads++, wasmWorkerOptions: (name: string) => ({ name }) }));

const load = async (crossOriginIsolated = false) => {
  vi.stubGlobal('location', { href: 'https://mu.test/embed.html' });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('crossOriginIsolated', crossOriginIsolated);
  vi.stubGlobal('fetch', async () => new Response('engine'));
  return import('../../src/v2/cityEmbedEngine');
};
/** Messages between ports take a task. */
const delivered = () => new Promise(resolve => setTimeout(resolve, 20));
const progress = { type: 'progress', progress: { stage: 'terrain' } };

beforeEach(() => {
  FakeWorker.started = [];
  failures.threads = 0;
  vi.resetModules();
});
afterEach(() => vi.unstubAllGlobals());

it('keeps the engine for another burg and drops the late answers of the former one', async () => {
  const { makeTown, disposeEngine } = await load();
  const first = vi.fn(),
    second = vi.fn();
  makeTown('first', first, vi.fn());
  const [worker] = FakeWorker.started;
  worker.towns[0].answer.postMessage(progress);
  await delivered();
  makeTown('second', second, vi.fn());
  worker.towns[0].answer.postMessage(progress);
  worker.towns[1].answer.postMessage(progress);
  await delivered();
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);
  expect(FakeWorker.started).toHaveLength(1);
  disposeEngine();
});

it('starts the engine again when the former burg holds it for too long', async () => {
  const { makeTown, disposeEngine } = await load();
  makeTown('large', vi.fn(), vi.fn());
  FakeWorker.started[0].towns[0].answer.postMessage(progress);
  await delivered();
  makeTown('next', vi.fn(), vi.fn());
  await vi.waitFor(() => expect(FakeWorker.started).toHaveLength(2), 3000);
  expect(FakeWorker.started[0].terminated).toBe(true);
  expect(FakeWorker.started[1].towns.map(town => town.source)).toEqual(['next']);
  disposeEngine();
});

it('makes the same burg once without threads when the engine dies, then reports the failure', async () => {
  const { makeTown, disposeEngine } = await load(true);
  const failed = vi.fn();
  makeTown('burg', vi.fn(), failed);
  FakeWorker.started[0].onerror!();
  expect(failures.threads).toBe(1);
  expect(failed).not.toHaveBeenCalled();
  expect(FakeWorker.started[1].options.name).toContain('threads=off');
  expect(FakeWorker.started[1].towns.map(town => town.source)).toEqual(['burg']);
  FakeWorker.started[1].onerror!();
  expect(failed).toHaveBeenCalledTimes(1);
  disposeEngine();
});
