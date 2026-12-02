/**
 * Whether the page's generation stages are running: the engine worker computes a run the page asked for
 * (StudioClient.run, v2/client.ts, marks each one). Optional GPU work that competes with it waits: on ANGLE D3D11 the
 * first draw of a shader compiles it (FXC) in the GPU process, and the prewarm of another look's ground family
 * (live/groundLayer.ts) doubled a cold generation (F-report Phase 6, ~14 s → ~30 s) when its warm-up draws ran during it.
 *
 * One state for the page, as there is one engine. A chain of stages (full generation, the background places) runs as
 * consecutive runs with short gaps for display between them; `QUIET_MS` keeps those gaps "running" so that a warm-up
 * does not land in one. The page's `aria-busy` is no substitute: it is a UI state and falls between those runs too.
 */
const QUIET_MS = 1500;

let runs = 0,
  quietTimer: ReturnType<typeof setTimeout> | undefined;
const idleListeners = new Set<() => void>();

/** A generation run starts; call the returned function once it ended, however (result, failure, cancellation). */
export function noteGenerationRun(): () => void {
  runs++;
  clearTimeout(quietTimer);
  quietTimer = undefined;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (--runs) return;
    quietTimer = setTimeout(() => {
      quietTimer = undefined;
      for (const listener of [...idleListeners]) listener();
    }, QUIET_MS);
  };
}

/** A run is in flight or ended less than `QUIET_MS` ago. */
export const generationRunning = (): boolean => runs > 0 || quietTimer !== undefined;

/** Calls `listener` each time generation becomes idle; returns the unsubscription. */
export function onGenerationIdle(listener: () => void): () => void {
  idleListeners.add(listener);
  return () => idleListeners.delete(listener);
}
