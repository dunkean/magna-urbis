/**
 * Whether the page's generation chain is running: a generation the page asked for, from its first stage until its map
 * is displayed (v2/page/generation.ts marks each run, v2/fullGeneration.ts a chain of them as one). Optional GPU work
 * that competes with it waits: on ANGLE D3D11 the first draw of a shader compiles it (FXC) in the GPU process, and the
 * prewarm of another look's ground family (live/groundLayer.ts) doubled a cold generation (F-report Phase 6, ~14 s →
 * ~30 s) when its warm-up draws ran during it. Background places (the small-place queue) are not a chain: they do not
 * hold that work back.
 *
 * One state for the page, as there is one engine. Marks nest: a chain holds its runs, so the gate opens once, when the
 * outermost one ends, and the idle listeners hear it at that moment. The page's `aria-busy` is no substitute: it is a
 * UI state and falls between the runs of a chain.
 */
let runs = 0;
const idleListeners = new Set<() => void>();

/** A generation run or chain starts; call the returned function once it ended, however (result, failure, cancellation). */
export function noteGenerationRun(): () => void {
  runs++;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (--runs) return;
    for (const listener of [...idleListeners]) listener();
  };
}

export const generationRunning = (): boolean => runs > 0;

/** Calls `listener` each time generation becomes idle; returns the unsubscription. */
export function onGenerationIdle(listener: () => void): () => void {
  idleListeners.add(listener);
  return () => idleListeners.delete(listener);
}
