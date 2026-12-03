/** Debug only (`&gpu=ops`, style/trace.ts): GPU time of each replayed vector op, summed per layer and op kind into
 * `__muLive.opGpu` (moving frames only). Timer queries cannot nest: the compositor's frame and layer timers are off. */
import { replayOpProbe } from '../gpu/replay';
import { gpuContext } from '../gpu/context';
import type { DisplayList } from '../gpu/contract';

type Op = DisplayList['ops'][number];
export interface OpGpuTotals {
  frames: number;
  /** key -> [summed ms, ops] */
  ops: Record<string, [number, number]>;
}

export function installOpProbe(gl: WebGL2RenderingContext, totals: OpGpuTotals): { frame(moving: boolean): void; layer(name: string): void } {
  const extension = gpuContext(gl).timer.extension;
  const pending: { query: WebGLQuery; key: string }[] = [];
  const free: WebGLQuery[] = [];
  let layer = '',
    moving = false,
    open = false;
  const describe = (op: Op): string => {
    if (op.type === 'sprites') return 'sprites';
    if (op.type === 'clear') return 'clear';
    const paint = op.paint.kind,
      composite = op.composite === 'source-over' ? '' : ' ' + op.composite;
    return `${op.type} ${paint}${composite}${op.clip ? ' clipped' : ''}`;
  };
  const poll = (): void => {
    while (pending.length && gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
      const { query, key } = pending.shift()!;
      const ms = Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
      const entry = (totals.ops[key] ??= [0, 0]);
      entry[0] += ms;
      entry[1]++;
      free.push(query);
    }
  };
  replayOpProbe.begin = op => {
    if (!extension || !moving || open || pending.length > 4096) return;
    const query = free.pop() ?? gl.createQuery();
    if (!query) return;
    gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
    pending.push({ query, key: `${layer}: ${describe(op)}` });
    open = true;
  };
  replayOpProbe.end = () => {
    if (!open) return;
    gl.endQuery(extension!.TIME_ELAPSED_EXT);
    open = false;
  };
  return {
    frame(isMoving) {
      poll();
      moving = isMoving;
      if (moving) totals.frames++;
    },
    layer(name) {
      layer = name;
    },
  };
}
