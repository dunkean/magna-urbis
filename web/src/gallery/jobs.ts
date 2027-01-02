/** Draws the buildings the page asks for, one at a time, in the order they come. */
import { loadSingleWasm } from '../../../rust/bridge/wasmRuntime';
import { houseSurfaceCount } from '../render/houseSurfaceTexture';
import { produce } from './produce';
import type { Answer, Job } from './protocol';

const scope = self as unknown as { postMessage(message: Answer, transfer?: Transferable[]): void };
const started = performance.now();
/** The wall and roof drawings the page has the names of. */
let told = 0;
const engine = loadSingleWasm().then(
  wasm => {
    scope.postMessage({ ready: true, ms: performance.now() - started });
    return wasm;
  },
  error => void scope.postMessage({ broken: String(error) }),
);
let last: Promise<unknown> = engine;
export function take(job: Job): void {
  last = last.then(async () => {
    const wasm = await engine;
    if (!wasm) return;
    try {
      const made = await produce(wasm, job, told);
      told = houseSurfaceCount();
      scope.postMessage({ made }, [made.vertices.buffer, made.look.buffer, ...(made.trees ? [made.trees.buffer] : [])]);
    } catch (error) {
      scope.postMessage({ id: job.id, failed: error instanceof Error ? error.message : String(error) });
    }
  });
}
