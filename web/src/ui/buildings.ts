/** Small on purpose: the worker starts and the engine reaches it while the page's own script is still on its way. */
const worker = new Worker(new URL('../gallery/gallery.worker.ts', import.meta.url), { type: 'module', name: 'gallery threads=off' }),
  { engine } = window.galleryStart,
  early: MessageEvent[] = [];
worker.onmessage = event => void early.push(event);
// Plans are drawn by the page with the same engine (rust/bridge/wasmRuntime.ts).
(globalThis as { magnaEngineModule?: Promise<WebAssembly.Module> }).magnaEngineModule = engine;
engine.then(
  module => worker.postMessage({ engine: module }),
  error => worker.onmessage?.(new MessageEvent('message', { data: { broken: String(error) } })),
);
void import('../gallery/main').then(({ start }) => start(worker, early));
export {};
