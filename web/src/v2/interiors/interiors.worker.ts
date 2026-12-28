/** Draws floor plans beside the page: a very large building takes seconds. */
import init, { interior_plan_json } from '../../../../rust/pkg/interiors/magna_urbis_interiors_wasm.js';
import wasmUrl from '../../../../rust/pkg/interiors/magna_urbis_interiors_wasm_bg.wasm?url&inline';

let ready: Promise<unknown> | undefined;
self.onmessage = async (event: MessageEvent<{ job: number; card: string; seed: string }>) => {
  const { job, card, seed } = event.data;
  try {
    await (ready ??= init({ module_or_path: wasmUrl }));
  } catch (error) {
    // Asked again with the next building.
    ready = undefined;
    return self.postMessage({ job, error: String(error instanceof Error ? error.message : error), missing: true });
  }
  try {
    self.postMessage({ job, plan: interior_plan_json(card, seed) });
  } catch (error) {
    self.postMessage({ job, error: String(error instanceof Error ? error.message : error) });
  }
};
