// Browser WASM execution mode, without loading any package (page code imports
// this; the loader is `wasmRuntime.ts`).
//
// `?threads=auto|on|off|pool` on the page (default auto). auto/on load
// `pkg/wasm-threads` when the page is cross-origin isolated (COOP/COEP headers,
// or the coi-serviceworker on github.io) and SharedArrayBuffer exists; otherwise
// the single-thread `pkg/wasm`. `pool` keeps the single-thread package and
// spreads independent work over several workers (`urbanPool.ts`).
// Workers do not see the page URL: page code passes the setting through the
// worker name (`wasmWorkerOptions()`). The chosen mode is on
// `window.magnaWasmThreads` (expected mode first, then what a worker reported).

import { deviceWorkerName, handheldDevice } from './deviceClass';

export type WasmThreadsSetting = 'auto' | 'on' | 'off' | 'pool';
export type WasmThreadsMode = 'threads' | 'single' | 'pool';
export interface WasmThreadsInfo {
  setting: WasmThreadsSetting;
  mode: WasmThreadsMode;
  /** Rayon pool threads (threads mode) or pool workers (pool mode); 1 otherwise. */
  threads: number;
  /** Why auto/on stayed single-threaded, when it did. */
  reason?: string;
}

/** Upper bound of rayon threads / pool workers: memory per thread and diminishing returns. */
export const MAX_WASM_THREADS = 8;
const MAX_EXPLICIT_WASM_THREADS = 24;
const SETTINGS: readonly string[] = ['auto', 'on', 'off', 'pool'];

// Lazy and empty when the threads package was not built: auto then falls back.
const threadsJs = import.meta.glob('../pkg/wasm-threads/magna_urbis_wasm.js');
const threadsWasm = import.meta.glob<string>('../pkg/wasm-threads/magna_urbis_wasm_bg.wasm', { query: '?url&inline', import: 'default' });
// The same package in two files, the second loaded on demand (rust/scripts/previewEngine.mjs): for the worker of the town preview,
// which says so in its name (`engine=preview`).
const previewJs = import.meta.glob('../pkg/wasm-threads-preview/magna_urbis_wasm.js');
const previewWasm = import.meta.glob<string>('../pkg/wasm-threads-preview/magna_urbis_wasm_bg.wasm', { query: '?url&inline', import: 'default' });
const previewRest = import.meta.glob<string>('../pkg/wasm-threads-preview/magna_urbis_wasm_deferred.wasm', { query: '?url&inline', import: 'default' });
/** The address of the second file, which the page asks for while the town is computed: a call that needs it finds it there. */
export const previewEngineRest = (): Promise<string> | undefined => Object.values(previewRest)[0]?.();
type ThreadsPackage = { js: () => Promise<unknown>; wasm: () => Promise<string> };
/** The threads package of this realm, when it was built. */
export function threadsPackage(preview = inWorker() && /(?:^|\s)engine=preview\b/.test(scope.name ?? '')): ThreadsPackage | undefined {
  const files = (js: typeof previewJs, wasm: typeof previewWasm): ThreadsPackage | undefined => (Object.keys(js).length && Object.keys(wasm).length ? { js: Object.values(js)[0], wasm: Object.values(wasm)[0] } : undefined);
  return (preview && files(previewJs, previewWasm)) || files(threadsJs, threadsWasm);
}

const scope = globalThis as unknown as { name?: string; location?: { search?: string }; WorkerGlobalScope?: unknown; magnaWasmThreads?: WasmThreadsInfo };
export const inWorker = (): boolean => typeof scope.WorkerGlobalScope === 'function' && globalThis instanceof (scope.WorkerGlobalScope as typeof Object);

/** The requested setting: worker name (`threads=…`) in workers, page query otherwise. */
export function wasmThreadsSetting(): WasmThreadsSetting {
  if (inWorker()) {
    const named = /(?:^|[\s;&])threads=(auto|on|off|pool)\b/.exec(scope.name ?? '')?.[1];
    if (named) return named as WasmThreadsSetting;
  }
  try {
    const query = new URLSearchParams(scope.location?.search ?? '').get('threads');
    if (query && SETTINGS.includes(query)) return query as WasmThreadsSetting;
  } catch {
    /* no location */
  }
  return 'auto';
}
// Page side: a threads start that failed or timed out (e.g. a WebView that never starts the rayon
// workers) is remembered for a few days, so the next visits start the single-thread package at once.
const FAILURE_KEY = 'magna-urbis-wasm-threads-failure',
  FAILURE_DAYS = 3;
let startupFailureThisVisit: string | undefined;
function rememberedFailure(): string | undefined {
  try {
    const stored = JSON.parse(globalThis.localStorage?.getItem(FAILURE_KEY) ?? 'null') as { at: number; reason: string } | null;
    if (!stored || typeof stored.reason !== 'string') return undefined;
    // A suspended or busy tab can miss the startup deadline on a working device.
    const cooldown = stored.reason.includes('did not start within') ? 10 * 60_000 : FAILURE_DAYS * 864e5;
    return Date.now() - stored.at < cooldown ? stored.reason : undefined;
  } catch {
    return undefined;
  }
}
/** Options for `new Worker(...)` / Vite `?worker` constructors: carries the setting and the device class. */
export function wasmWorkerOptions(name = 'magna-wasm', threadCount?: number): WorkerOptions {
  const setting = wasmThreadsSetting();
  const limit = threadCount === undefined ? '' : ` threadCount=${threadCount}`;
  return { name: deviceWorkerName(`${name} threads=${workerFailure || (setting === 'auto' && (startupFailureThisVisit || rememberedFailure())) ? 'off' : setting}${limit}`) };
}
let workerFailure: string | undefined;
/**
 * Page side: a WASM worker died (uncaught error, crash, out of memory). Workers
 * created afterwards with `wasmWorkerOptions()` load the single-thread package;
 * the reason is recorded on `window.magnaWasmThreads`.
 */
export function wasmWorkerFailed(reason: string): void {
  const setting = wasmThreadsSetting();
  if (workerFailure || setting === 'off' || setting === 'pool') return;
  workerFailure = `worker stopped (${reason}): single-thread package from now on`;
  console.warn(`WASM ${workerFailure}`);
  scope.magnaWasmThreads = { setting, mode: 'single', threads: 1, reason: workerFailure };
}
export const threadsIsolated = (): boolean => !!(globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated && typeof SharedArrayBuffer === 'function';
export const threadsPackageBuilt = (): boolean => !!threadsPackage();
/** Rayon threads / pool workers for this device: cores - 1, capped; at most 3 on a 4 GB device (per-thread scratch memory).
 * A handheld has 2-4 fast cores among slow ones and a tab killed near 1-1.5 GB: at most min(4, cores - 2), 2 on a 4 GB device. */
export function wasmThreadCount(handheld = handheldDevice()): number {
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency > 0 ? navigator.hardwareConcurrency : 4;
  const memory = typeof navigator !== 'undefined' ? (navigator as { deviceMemory?: number }).deviceMemory : undefined;
  const small = memory !== undefined && memory <= 4;
  if (handheld) return Math.max(1, Math.min(cores - 2, 4, small ? 2 : 4));
  return Math.max(1, Math.min(cores - 1, MAX_WASM_THREADS, small ? 3 : MAX_WASM_THREADS));
}

function workerThreadCount(): number {
  const count = inWorker() ? Number(/(?:^|\s)threadCount=(\d+)\b/.exec(scope.name ?? '')?.[1]) : NaN;
  return validExplicitThreadCount(count) ? count : wasmThreadCount();
}

function validExplicitThreadCount(count: number): boolean {
  return Number.isInteger(count) && count >= 1 && count <= MAX_EXPLICIT_WASM_THREADS;
}

/** Optional studio URL override. Keep the automatic limit for other workers and ordinary visits. */
export function requestedWasmThreadCount(search: string): number | undefined {
  const count = Number(new URLSearchParams(search).get('threadCount'));
  if (!validExplicitThreadCount(count)) return undefined;
  return Math.min(count, navigator.hardwareConcurrency || count);
}

/** What the loader would choose here, without loading anything. */
export function expectedWasmThreads(setting = wasmThreadsSetting()): WasmThreadsInfo {
  if (setting === 'off') return { setting, mode: 'single', threads: 1 };
  if (setting === 'pool') return { setting, mode: 'pool', threads: wasmThreadCount() };
  const reason = !threadsIsolated() ? 'page not cross-origin isolated (no SharedArrayBuffer)' : !threadsPackageBuilt() ? 'pkg/wasm-threads not built' : undefined;
  return reason ? { setting, mode: 'single', threads: 1, reason } : { setting, mode: 'threads', threads: workerThreadCount() };
}

let current: WasmThreadsInfo | undefined;
/** Loader side: the mode actually loaded in this realm. */
export function setWasmThreadsInfo(info: WasmThreadsInfo): void {
  current = info;
}
/** The mode loaded in this realm, else the one a worker reported, else the expectation. */
export function wasmThreadsInfo(): WasmThreadsInfo {
  return current ?? scope.magnaWasmThreads ?? expectedWasmThreads();
}
/** Record the WASM mode reported by a worker. */
export function publishWasmThreads(info: WasmThreadsInfo | undefined): void {
  if (!info) return;
  scope.magnaWasmThreads = info;
  if (info.reason?.startsWith('threads package failed to start') && !startupFailureThisVisit) {
    startupFailureThisVisit = info.reason;
    try {
      globalThis.localStorage?.setItem(FAILURE_KEY, JSON.stringify({ at: Date.now(), reason: info.reason }));
    } catch {
      /* storage unavailable */
    }
  }
}
if (!inWorker()) {
  const remembered = wasmThreadsSetting() === 'auto' ? rememberedFailure() : undefined;
  scope.magnaWasmThreads ??= remembered ? { setting: 'auto', mode: 'single', threads: 1, reason: `${remembered} (remembered: single-thread package)` } : expectedWasmThreads();
}
