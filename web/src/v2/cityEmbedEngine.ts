import CityWorker from './cityEmbed.worker?worker';
import type { CityPreviewWarmUp } from './cityPreviewMap';

// Shared by the entry and the map. Start the engine before the map modules load.
const url = new URL(location.href);
export const local = url.searchParams.get('profile') === 'local' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
export const threaded = !local && crossOriginIsolated && typeof SharedArrayBuffer === 'function' && url.searchParams.get('threads') !== 'off';
export const split = url.searchParams.get('engine') === 'split';
export const compiled = (window as Window & { magnaPreviewModule?: Promise<WebAssembly.Module | undefined> }).magnaPreviewModule;
let worker: Worker | undefined;
let priming: MessagePort | undefined;
export const engine = () => {
  if (worker) return worker;
  worker = new CityWorker({ name: 'magna-city-compact profile=' + (local ? 'local' : 'web') + ' threads=' + (threaded ? 'auto' : 'off') + (split ? ' engine=preview' : '') });
  if (threaded && compiled) {
    // Let the worker parse its imports while the page compiles the response.
    // A module is cloneable and can serve another burg if this worker is cancelled.
    const { port1, port2 } = new MessageChannel();
    worker.postMessage({ warm: true, compile: port2 } satisfies CityPreviewWarmUp, [port2]);
    void compiled.then(module => {
      try {
        port1.postMessage(module);
      } catch {
        port1.postMessage(undefined);
      } finally {
        port1.close();
      }
    });
  } else if (!local) worker.postMessage({ warm: true } satisfies CityPreviewWarmUp);
  return worker;
};

/** Only an empty frame explicitly opened in advance has idle time to run the
 * first-call paths. Never put a real burg in the queue behind this work. */
export function prepareEmptyFrame() {
  const active = engine();
  if (!threaded || !compiled || navigator.hardwareConcurrency < 8 || priming) return;
  const { port1, port2 } = new MessageChannel();
  priming = port1;
  port1.onmessage = () => {
    port1.close();
    if (priming === port1) priming = undefined;
  };
  active.postMessage({ warm: true, prime: port2 } satisfies CityPreviewWarmUp, [port2]);
}

export function cancelPreparation() {
  if (priming) disposeEngine();
}

export function disposeEngine() {
  priming?.close();
  priming = undefined;
  worker?.terminate();
  worker = undefined;
}
