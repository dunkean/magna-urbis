/**
 * The preview's engine: one worker per frame, started before its burg is known and kept between burgs.
 *
 * It makes one town at a time. Another burg abandons the town being made, which stops at the end of its stage: the engine stays
 * loaded. Starting it again costs more than most stages, so only a stage that lasts (a large town) is cut short that way.
 */
import CityWorker from './cityEmbed.worker?worker';
import type { CityPreviewRequest, CityPreviewResponse, CityPreviewWarmUp } from './cityPreviewMap';
import { previewEngineRest, publishWasmThreads, threadsPackage, wasmWorkerFailed, wasmWorkerOptions } from '../../../rust/bridge/wasmThreads';
import { ENGINE_REQUEST } from '../../../rust/bridge/terrainProgress';
import wasmUrl from '../../../rust/pkg/wasm/magna_urbis_wasm_bg.wasm?url&inline';

/** An abandoned town holds the engine no longer than this. */
const ABANDON_MS = 1500;
/** Another burg often follows; after that the engine gives its memory back. */
const KEEP_MS = 120_000;
/** A hamlet made for nobody: its stages compile the code that the first burg runs. */
const REHEARSAL = JSON.stringify({ format: 'fmg-burg-v1', i: 0, name: 'Rehearsal', population: 90, mfcgSeed: '80256182', river: false, coast: null, culture: { base: 'English', type: 'Generic' } });

const url = new URL(location.href);
export const local = url.searchParams.get('profile') === 'local' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
const isolated = !local && crossOriginIsolated && typeof SharedArrayBuffer === 'function' && url.searchParams.get('threads') !== 'off';
/** The engine in two files, to compare (rust/scripts/previewEngine.mjs). */
const split = url.searchParams.get('engine') === 'split';
/** An isolated page compiles the engine from its head (previewHead in vite.v2.config.ts); each worker receives the module. */
const compiled = isolated ? (window as Window & { magnaPreviewModule?: Promise<WebAssembly.Module | undefined> }).magnaPreviewModule : undefined;

/** A town somebody asked for: `begun` once the loaded engine works on it. */
interface Town {
  source: string;
  listen(answer: CityPreviewResponse): void;
  failed(error: Error): void;
  answers: MessagePort;
  begun?: true;
}
const ignore = () => undefined;
let worker: Worker | undefined,
  making: Town | undefined,
  /** The engine's threads stopped it once: it goes on without them. */
  threads = isolated,
  asked = false,
  restAsked = false,
  idle: ReturnType<typeof setTimeout> | undefined,
  /** An abandoned stage is cut short then. */
  late: ReturnType<typeof setTimeout> | undefined;

const read = async (address: string, request = ENGINE_REQUEST) => void (await (await fetch(address, request)).body?.pipeTo(new WritableStream()));
/** The engine's file comes together with the worker's script, which asks for it only once parsed and then reads this download. */
async function download() {
  if (asked || local || compiled) return;
  asked = true;
  await read((threads && (await threadsPackage(split)?.wasm())) || wasmUrl);
}
/** The second file comes while the town is made, or the thread that needs it would wait for the network. */
async function downloadRest() {
  if (restAsked || !split || !threads) return;
  restAsked = true;
  const address = await previewEngineRest();
  if (address) await read(address, { ...ENGINE_REQUEST, priority: 'low' });
}

function rest() {
  clearTimeout(idle);
  idle = setTimeout(disposeEngine, KEEP_MS);
}

/** Starts the engine, when it is not there yet. */
export function engine(): Worker {
  if (worker) return worker;
  void download().catch(ignore);
  const name = 'magna-city-compact profile=' + (local ? 'local' : 'web') + (split ? ' engine=preview' : ''),
    started = (worker = new CityWorker(threads ? wasmWorkerOptions(name) : { name: name + ' threads=off' }));
  started.onerror = started.onmessageerror = () => worker === started && stopped();
  if (threads && compiled) {
    // The worker parses its script meanwhile.
    const { port1, port2 } = new MessageChannel();
    started.postMessage({ warm: true, compile: port2 } satisfies CityPreviewWarmUp, [port2]);
    void compiled.then(module => {
      try {
        port1.postMessage(module);
      } catch {
        port1.postMessage(undefined);
      } finally {
        port1.close();
      }
    });
  } else if (!local) started.postMessage({ warm: true } satisfies CityPreviewWarmUp);
  rest();
  return started;
}

/** Makes the burg of `source`. `listen` receives every answer; `failed` is told when the engine died of it. */
export function makeTown(source: string, listen: Town['listen'], failed: Town['failed']): void {
  const active = engine(),
    { port1, port2 } = new MessageChannel(),
    town: Town = { source, listen, failed, answers: port1 };
  if (making?.begun) late ??= setTimeout(cut, ABANDON_MS);
  making?.answers.close();
  making = town;
  clearTimeout(idle);
  port1.onmessage = ({ data }: MessageEvent<CityPreviewResponse>) => {
    if (making !== town) return;
    town.begun = true;
    clearTimeout(late);
    late = undefined;
    const drawing = data.type === 'city-preview';
    if (drawing) {
      publishWasmThreads(data.wasm);
      void downloadRest().catch(ignore);
    }
    if (data.type === 'error' || (drawing && data.step === 'complete')) {
      port1.close();
      making = undefined;
      rest();
    }
    town.listen(data);
  };
  active.postMessage({ source, local, quick: true } satisfies CityPreviewRequest, [port2]);
}

/** Nobody waits for the town being made any more: it is finished unseen. */
export function leaveTown(): void {
  clearTimeout(late);
  late = undefined;
  if (making) making.listen = making.failed = ignore;
}

/** A frame opened before its burg is known has the time to run everything once. */
export function rehearse(): void {
  if (threads && compiled && navigator.hardwareConcurrency >= 8) makeTown(REHEARSAL, ignore, ignore);
}

/** The engine starts again for the town that waits. */
function cut() {
  const town = making;
  disposeEngine();
  if (town && town.listen !== ignore) makeTown(town.source, town.listen, town.failed);
}

/** The worker died, or its script did not load. */
function stopped() {
  // The memory that its threads share is the likeliest cause: the same burg, once more, without them.
  if (threads && making) {
    threads = false;
    wasmWorkerFailed('town preview');
    return cut();
  }
  const town = making;
  disposeEngine();
  town?.failed(new Error('The city generator stopped.'));
}

export function disposeEngine(): void {
  clearTimeout(idle);
  clearTimeout(late);
  late = undefined;
  making?.answers.close();
  making = undefined;
  worker?.terminate();
  worker = undefined;
}
