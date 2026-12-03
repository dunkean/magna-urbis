import { gpuContext } from '../gpu/context';

const TIMER_QUERIES = 4;

/** A whole frame on the context's shared disjoint epoch. Only the next frame polls results, with no waiting. */
/** `begin(moving)` tags the frame: `record` gets it back with the frame's time. */
export function createGpuTimer(gl: WebGL2RenderingContext, record: (ms: number, moving: boolean) => void) {
  const clock = gpuContext(gl).timer;
  const pending: { query: WebGLQuery; epoch: number; moving: boolean }[] = [];
  const free: WebGLQuery[] = [];
  let open: { query: WebGLQuery; epoch: number; moving: boolean } | undefined;

  const end = (): void => {
    if (!open) return;
    if (!gl.isContextLost()) {
      gl.endQuery(clock.extension!.TIME_ELAPSED_EXT);
      pending.push(open);
    }
    open = undefined;
  };

  return {
    begin(moving = false): void {
      const extension = clock.extension;
      if (!extension || open) return;
      let ready = 0;
      for (const { query } of pending) {
        if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
        ready++;
      }
      if (!ready && pending.length === TIMER_QUERIES) return;
      // Check after availability and immediately before the new query, once for both operations.
      const epoch = clock.current();
      let consumed = 0;
      for (const sample of pending) {
        if (sample.epoch === epoch) {
          if (consumed >= ready) break;
          const ms = Number(gl.getQueryParameter(sample.query, gl.QUERY_RESULT)) / 1e6;
          if (Number.isFinite(ms) && ms >= 0) record(ms, sample.moving);
          free.push(sample.query);
        } else gl.deleteQuery(sample.query);
        consumed++;
      }
      if (consumed) pending.splice(0, consumed);
      if (pending.length >= TIMER_QUERIES) return;
      const query = free.pop() ?? gl.createQuery();
      if (!query) return;
      gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
      open = { query, epoch, moving };
    },
    end,
    contextLost(): void {
      open = undefined;
      pending.length = free.length = 0;
    },
    dispose(): void {
      end();
      for (const { query } of pending) gl.deleteQuery(query);
      for (const query of free) gl.deleteQuery(query);
      pending.length = free.length = 0;
    },
  };
}
