/** Render mode and frame statistics for the city display.
 * `render=gpu|cpu|auto`: URL parameter, persisted in localStorage. gpu draws everything WebGL2 can
 * where the plan supports it, cpu forces the Canvas 2D path,
 * auto uses WebGL2 whenever the frame allows it. */
export type RenderMode = 'gpu' | 'cpu' | 'auto';
export interface RenderStats {
  path: 'gpu' | 'cpu';
  mode: RenderMode;
  ms: number;
  drawCalls: number;
  frames: number;
  reason?: string;
}
const KEY = 'magna.renderMode';
const valid = (v: unknown): v is RenderMode => v === 'gpu' || v === 'cpu' || v === 'auto';
const listeners = new Set<() => void>();
let mode: RenderMode | undefined;
export function getRenderMode(): RenderMode {
  if (mode) return mode;
  let value: unknown;
  try {
    value = new URLSearchParams(location.search).get('render');
  } catch {
    /* no location */
  }
  if (!valid(value)) {
    try {
      value = localStorage.getItem(KEY);
    } catch {
      /* storage blocked */
    }
  }
  return (mode = valid(value) ? value : 'auto');
}
export function setRenderMode(next: RenderMode): void {
  mode = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage blocked */
  }
  try {
    const url = new URL(location.href);
    url.searchParams.set('render', next);
    history.replaceState(history.state, '', url);
  } catch {
    /* no history */
  }
  for (const l of listeners) l();
}
export const onRenderMode = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const stats: RenderStats = { path: 'cpu', mode: 'auto', ms: 0, drawCalls: 0, frames: 0 };
export function reportRenderStats(patch: Partial<RenderStats>): RenderStats {
  Object.assign(stats, patch, { mode: getRenderMode(), frames: stats.frames + (patch.path ? 1 : 0) });
  if (typeof window !== 'undefined') (window as unknown as { magnaRenderStats?: RenderStats }).magnaRenderStats = stats;
  return stats;
}
