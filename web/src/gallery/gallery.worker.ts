/**
 * The worker of the gallery. Its first message is the engine, which the page asked for before any script was there: it is known
 * before the modules that look for one are (rust/bridge/wasmRuntime.ts). The jobs follow (jobs.ts).
 */
import type { Job } from './protocol';

const scope = self as unknown as { onmessage: ((event: MessageEvent<Job | { engine: WebAssembly.Module }>) => void) | null; magnaEngineModule?: Promise<WebAssembly.Module> };
let given: (module: WebAssembly.Module) => void;
scope.magnaEngineModule = new Promise(resolve => (given = resolve));
const jobs = import('./jobs');
scope.onmessage = ({ data }) => {
  if ('engine' in data) given(data.engine);
  else void jobs.then(({ take }) => take(data));
};
