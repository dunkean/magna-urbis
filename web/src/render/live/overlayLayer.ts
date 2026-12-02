/** One prepared world drawing serves both the overhead map and the terrain drape. */
import { resetLiveState, type LiveFrame, type LiveLayer, type LiveLayerStats } from './contract';
import { CRISP_MARK, type DisplayList, type GeometryPreparationStep, type LivePart } from '../gpu/contract';
import { contextGeneration } from '../gpu/context';
import { markIndex, splitList } from '../gpu/listTools';
import { createLiveRasterizer, vectorSubmission } from '../gpu/liveRasterizer';
import { GpuStageError } from '../gpu/submission';
import { RegionalRevision } from '../regionalRevision';
import type { Rect4 } from '../view';
import type { OverlayInk } from './contourInk';

export interface LiveOverlayLayer extends LiveLayer {
  needsPanCoverage?(frame: LiveFrame): boolean;
}

export interface OverlayHost {
  readonly size: number;
  readonly ink?: OverlayInk;
  active(): boolean;
  key(light: boolean): string;
  contentRevision(): number;
  contentChanges(since: number): readonly Rect4[] | undefined;
  record(light: boolean): Generator<void, { list: DisplayList; rebound: boolean }>;
  invalidate(): void;
  now(): number;
}

interface Drawing {
  whole: DisplayList;
  above: DisplayList;
  below?: DisplayList;
  isolated: boolean;
}

export function createOverlayLayer(gl: WebGL2RenderingContext, host: OverlayHost): LiveOverlayLayer | undefined {
  const raster = createLiveRasterizer(gl);
  if (!raster) return undefined;
  let shown: Drawing | undefined,
    shownKey: string | undefined,
    shownContent = -1,
    pending: Generator<GeometryPreparationStep, Drawing | undefined> | undefined,
    pendingKey: string | undefined,
    pendingContent = -1,
    failed: GpuStageError | undefined,
    beforeWork = 0,
    inkSubmitted = false;
  const drapeRevision = new RegionalRevision();
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, clips: 0, ops: 0, fanTriangles: 0, strokeTriangles: 0, spriteTriangles: 0, late: 0, lateTotal: 0, bytes: 0, pending: 0, recorded: 0, recordMs: 0 };
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const scissor: [number, number, number, number] = [0, 0, 0, 0];
  const parts: LivePart[] = [];

  const prepare = function* (light: boolean): Generator<GeometryPreparationStep, Drawing> {
    const recorded = yield* host.record(light);
    const { list } = recorded;
    if (list.unsupported) throw new Error(list.unsupported);
    if (!recorded.rebound) {
      stats.recorded++;
      stats.recordMs = Math.max(stats.recordMs, list.stats.recordMs);
    }
    yield* raster.prepareSteps(list, host.invalidate);
    const split = host.ink ? markIndex(list, CRISP_MARK) : 0;
    const [below, above] = split > 0 ? splitList(list, split) : [undefined, list];
    return { whole: list, above, below, isolated: list.ops.some(op => op.type === 'clear' || op.composite !== 'source-over') };
  };

  const cancel = (): void => {
    pending?.return(undefined);
    pending = undefined;
    pendingKey = undefined;
  };
  const fail = (error: unknown, stage: 'upload' | 'present'): void => {
    cancel();
    shown = undefined;
    if (raster.lost) return;
    const message = error instanceof Error ? error.message : String(error);
    failed = new GpuStageError(stage, 'overlay', message, contextGeneration(gl), undefined, undefined, { cause: error });
    console.warn(`Live overlay: ${message}`);
  };

  type InkFrame = Pick<LiveFrame, 'view' | 'quality' | 'worldToPixel' | 'target' | 'width' | 'height' | 'dpr'>;
  const resetStats = (): void => {
    stats.drawCalls = stats.triangles = stats.ms = stats.clips = stats.ops = stats.fanTriangles = stats.strokeTriangles = stats.spriteTriangles = stats.late = 0;
  };
  const addStats = (part: LiveLayerStats): void => {
    for (const key of ['drawCalls', 'triangles', 'ms', 'clips', 'ops', 'fanTriangles', 'strokeTriangles', 'spriteTriangles', 'late']) stats[key] += part[key] ?? 0;
  };
  const draw = (frame: InkFrame): void => {
    const [sx, sy, tx, ty] = frame.worldToPixel;
    post[0] = sx;
    post[3] = sy;
    post[4] = tx;
    post[5] = ty;
    scissor[0] = tx;
    scissor[1] = ty;
    scissor[2] = sx * host.size + tx;
    scissor[3] = sy * host.size + ty;
    resetStats();
    const replay = (list: DisplayList): void => {
      if (!list.ops.length) return;
      const part = (parts[0] ??= { list, post, scissor });
      part.list = list;
      part.dpr = frame.dpr;
      raster.replayLive(parts, frame.target, frame.width, frame.height);
      const { fan, stroke, sprite, late } = raster.liveTally();
      const { drawCalls, triangles, ms, ops, clips } = raster.lastStats();
      addStats({ drawCalls, triangles, ms, ops, clips, fanTriangles: fan, strokeTriangles: stroke, spriteTriangles: sprite, late });
    };
    if (host.ink?.visible()) {
      if (shown?.below) replay(shown.below);
      host.ink.draw(frame);
      addStats(host.ink.stats());
      if (shown) replay(shown.above);
    } else if (shown) replay(shown.whole);
    stats.lateTotal += stats.late;
  };
  const drawable = (): boolean => !!shown && !failed && !raster.lost && host.active();
  const invalidate = (): void => {
    cancel();
    shownKey = undefined;
  };

  return {
    name: 'overlay',
    isolated: true,
    requiresIsolation: () => !!shown?.isolated,
    failure: () => failed,
    ready: drawable,
    contributes: () => !!(shown?.whole.ops.length || host.ink?.visible()),
    submittedWork: () => inkSubmitted || vectorSubmission(gl) !== beforeWork,
    drape: {
      revision: () => drapeRevision.value(),
      contentChanges: since => drapeRevision.changesSince(since),
      ready: () => !!failed || !host.active() || (drawable() && (!host.ink || host.ink.ready())),
      paint(tile) {
        if (!drawable()) return;
        const target = tile.group();
        if (!target) return;
        const { rect, pixels, scale, light } = tile,
          s = pixels / (rect.maxX - rect.minX);
        draw({ view: { cx: (rect.minX + rect.maxX) / 2, cy: (rect.minY + rect.maxY) / 2, scale }, quality: light ? 'light' : 'full', worldToPixel: [s, s, -rect.minX * s, -rect.minY * s], target, width: pixels, height: pixels, dpr: s / scale });
        tile.putGroup(1);
      },
    },
    draw(frame) {
      try {
        draw(frame);
      } catch (error) {
        fail(error, 'present');
      } finally {
        resetLiveState(gl, frame.target, frame.width, frame.height);
      }
    },
    work(budget, frame) {
      beforeWork = vectorSubmission(gl);
      inkSubmitted = false;
      if (!frame || failed || raster.lost || !host.active()) return false;
      // The drawing already covers the world. Even an outstanding content update waits for the end of a gesture.
      if (frame.moving) return !shown || !!pending || (host.ink !== undefined && !host.ink.ready());
      const deadline = host.now() + budget;
      try {
        const inkBefore = host.ink?.revision(),
          inkWork = host.ink?.work(budget * 0.5, frame) ?? false;
        if (inkBefore !== host.ink?.revision()) drapeRevision.bump();
        const light = frame.quality === 'light',
          key = host.key(light),
          content = host.contentRevision();
        if (shownKey === key && shownContent === content) return inkWork;
        if (!raster.warm()) return true;
        if (!pending || pendingKey !== key || pendingContent !== content) {
          cancel();
          pendingKey = key;
          pendingContent = content;
          pending = prepare(light);
        }
        do {
          const next = pending.next();
          if (!next.done) {
            if (next.value === 'worker') return true;
            continue;
          }
          const boxes = shownKey === key ? host.contentChanges(shownContent) : undefined;
          shown = next.value;
          shownKey = key;
          shownContent = content;
          pending = undefined;
          drapeRevision.bump(boxes);
          host.invalidate();
          return inkWork;
        } while (host.now() < deadline);
        return true;
      } catch (error) {
        fail(error, 'upload');
        return false;
      } finally {
        inkSubmitted = host.ink?.submittedWork?.() ?? false;
        stats.pending = pending || !shown ? 1 : 0;
        stats.bytes = raster.bytes() + (host.ink?.stats().bytes ?? 0);
        if (vectorSubmission(gl) !== beforeWork) resetLiveState(gl, frame.target, frame.width, frame.height);
      }
    },
    invalidate,
    lookChanged: () => drapeRevision.bump(),
    contextLost() {
      invalidate();
      raster.dropContext();
      host.ink?.contextLost();
      shown = undefined;
      failed = undefined;
    },
    stats: () => stats,
    dispose() {
      cancel();
      raster.dispose();
    },
  };
}
