/** Debug only (`&gpu=ops`, style/trace.ts): GPU time of each replayed vector op, summed per layer and op kind into
 * `__muLive.opGpu` (moving frames only). Timer queries cannot nest: the compositor's frame and layer timers are off. */
import { replayOpProbe } from '../gpu/replay';
import { gpuContext } from '../gpu/context';
import type { DisplayList } from '../gpu/contract';
import { vectorDrawTiming } from '../style/trace';

type Op = DisplayList['ops'][number];
export interface OpGpuTotals {
  frames: number;
  /** key -> [summed ms, ops] */
  ops: Record<string, [number, number]>;
  /** Semantic drawing section -> GPU ms, submission ms, measured ops. */
  features?: Record<string, [number, number, number]>;
}

export function installOpProbe(gl: WebGL2RenderingContext, totals: OpGpuTotals) {
  const clock = gpuContext(gl).timer;
  const names = new WeakMap<Op, string>();
  let started = 0;
  const pending: { query: WebGLQuery; key: string; feature: string; cpu: number; epoch: number; series: OpGpuTotals['ops'] }[] = [];
  const free: WebGLQuery[] = [];
  let layer = '',
    moving = false,
    epoch = 0,
    open: 'native' | 'op' | undefined;
  const describe = (op: Op): string => {
    if (op.type === 'sprites') return 'sprites';
    if (op.type === 'clear') return 'clear';
    const paint = op.paint.kind,
      composite = op.composite === 'source-over' ? '' : ' ' + op.composite;
    return `${op.type} ${paint}${composite}${op.clip ? ' clipped' : ''}`;
  };
  const poll = (): void => {
    let ready = 0;
    for (const sample of pending) {
      if (!gl.getQueryParameter(sample.query, gl.QUERY_RESULT_AVAILABLE)) break;
      ready++;
    }
    epoch = clock.current();
    let consumed = 0;
    for (const sample of pending) {
      const { query, key, feature, cpu } = sample;
      if (sample.epoch !== epoch) {
        gl.deleteQuery(query);
        consumed++;
        continue;
      }
      if (consumed >= ready) break;
      consumed++;
      free.push(query);
      if (sample.series !== totals.ops) continue;
      const ms = Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6;
      if (!Number.isFinite(ms) || ms < 0) continue;
      const entry = (totals.ops[key] ??= [0, 0]);
      entry[0] += ms;
      entry[1]++;
      const grouped = ((totals.features ??= {})[feature] ??= [0, 0, 0]);
      grouped[0] += ms;
      grouped[1] += cpu;
      grouped[2]++;
    }
    if (consumed) pending.splice(0, consumed);
  };
  replayOpProbe.tagList = list => {
    let feature = '',
      last = 0;
    for (const mark of list.marks ?? []) {
      if (!mark.name.startsWith('feature/')) continue;
      if (feature) for (let i = last; i < mark.at; i++) names.set(list.ops[i], feature);
      last = mark.at;
      feature = mark.name.slice(8);
    }
    if (feature) for (let i = last; i < list.ops.length; i++) names.set(list.ops[i], feature);
  };
  const begin = (owner: 'op' | 'native', key: string, feature: string): boolean => {
    const extension = clock.extension;
    if (!extension || !moving || open || pending.length > 4096) return false;
    const query = free.pop() ?? gl.createQuery();
    if (!query) return false;
    gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
    pending.push({ query, key, feature, cpu: 0, epoch, series: totals.ops });
    started = performance.now();
    open = owner;
    return true;
  };
  const end = (owner: 'op' | 'native'): void => {
    if (open !== owner) return;
    pending[pending.length - 1].cpu = performance.now() - started;
    gl.endQuery(clock.extension!.TIME_ELAPSED_EXT);
    open = undefined;
  };
  replayOpProbe.begin = op => begin('op', `${layer}: ${describe(op)}`, op.type === 'stroke' && op.contourLine ? 'Contours' : (names.get(op) ?? layer));
  replayOpProbe.end = () => end('op');
  vectorDrawTiming.begin = (context, feature) => context === gl && begin('native', `${layer}: ${feature}`, feature);
  vectorDrawTiming.end = () => end('native');
  const ownedHook = replayOpProbe.begin;
  return {
    frame(isMoving: boolean) {
      poll();
      moving = isMoving;
      if (moving) totals.frames++;
    },
    layer(name: string) {
      layer = name;
    },
    group(section: string) {
      return begin('native', `${layer}: ${section}`, `${layer} ${section}`);
    },
    endGroup() {
      end('native');
    },
    endLayer() {
      if (open) end(open);
    },
    endFrame() {
      if (open) end(open);
      moving = false;
    },
    contextLost() {
      pending.length = free.length = 0;
      open = undefined;
      moving = false;
    },
    dispose() {
      if (!gl.isContextLost()) {
        if (open) end(open);
        for (const { query } of pending) gl.deleteQuery(query);
        for (const query of free) gl.deleteQuery(query);
      }
      if (replayOpProbe.begin === ownedHook) {
        delete replayOpProbe.tagList;
        delete replayOpProbe.begin;
        delete replayOpProbe.end;
        delete vectorDrawTiming.begin;
        delete vectorDrawTiming.end;
      }
    },
  };
}
