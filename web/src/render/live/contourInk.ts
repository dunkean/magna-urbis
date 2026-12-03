/** Replays fixed contours in world coordinates between land and the rest of the overlay. */
import type { DisplayList, GeometryPreparationStep, LivePart } from '../gpu/contract';
import { createLiveRasterizer, vectorSubmission } from '../gpu/liveRasterizer';
import type { LiveFrame, LiveLayerStats } from './contract';

export interface ContourInkSource {
  list: DisplayList;
  applyLook?(): void;
}
type InkFrame = Pick<LiveFrame, 'view' | 'quality' | 'worldToPixel' | 'target' | 'width' | 'height'> & Partial<Pick<LiveFrame, 'dpr'>>;

export interface OverlayInk {
  visible(): boolean;
  content(): ContourInkSource | undefined;
  revision(): number;
  ready(): boolean;
  work(budgetMs: number, frame: LiveFrame): boolean;
  submittedWork?(): boolean;
  draw(frame: InkFrame): void;
  stats(): LiveLayerStats;
  invalidate(): void;
  contextLost(): void;
  dispose(): void;
}

export function createContourInk(gl: WebGL2RenderingContext, source: (scale: number) => ContourInkSource | null | undefined, wake?: () => void): OverlayInk | undefined {
  const raster = createLiveRasterizer(gl);
  if (!raster) return undefined;
  let retained: DisplayList | undefined;
  let shown: ContourInkSource | undefined;
  let upload: { list: DisplayList; steps: Generator<GeometryPreparationStep> } | undefined;
  let failed: DisplayList | undefined;
  let revision = 0;
  let pending = false;
  let restoring = false;
  let beforeWork = 0;
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const scissor: [number, number, number, number] = [0, 0, 0, 0];
  const parts: LivePart[] = [];
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, late: 0, bytes: 0, clips: 0, ops: 0, fanTriangles: 0, strokeTriangles: 0, spriteTriangles: 0 };
  const cancel = (): void => {
    upload?.steps.return(undefined);
    upload = undefined;
  };

  return {
    visible: () => !restoring && !!shown?.list.ops.length,
    content: () => shown,
    revision: () => revision,
    ready: () => !pending && !failed,
    submittedWork: () => vectorSubmission(gl) !== beforeWork,
    work(budgetMs, frame) {
      beforeWork = vectorSubmission(gl);
      const next = restoring ? shown : source(frame.view.scale);
      if (upload && upload.list !== next?.list) cancel();
      if (next === null) return (pending = true);
      if (failed && failed === next?.list) return (pending = false);
      failed = undefined;
      if (next && retained !== next.list) {
        try {
          if (!raster.warm()) return (pending = true);
          upload ??= { list: next.list, steps: raster.prepareSteps(next.list, wake) };
          const deadline = performance.now() + budgetMs;
          do {
            const step = upload.steps.next();
            if (step.done) {
              retained = upload.list;
              upload = undefined;
              break;
            }
            if (step.value === 'worker') break;
          } while (performance.now() < deadline);
        } catch (error) {
          cancel();
          if (restoring) {
            shown = undefined;
            restoring = false;
            wake?.();
          }
          failed = next.list;
          console.warn('Could not prepare contour ink', error);
          return (pending = false);
        }
      }
      stats.bytes = raster.bytes();
      if (upload) return (pending = true);
      if (restoring || next !== shown) {
        shown = next;
        revision++;
      }
      pending = restoring;
      restoring = false;
      return pending;
    },
    draw(frame) {
      stats.drawCalls = stats.triangles = stats.ms = stats.late = 0;
      stats.clips = stats.ops = stats.fanTriangles = stats.strokeTriangles = stats.spriteTriangles = 0;
      const list = shown?.list;
      if (restoring || !list?.ops.length) return;
      shown?.applyLook?.();
      const [sx, sy, tx, ty] = frame.worldToPixel;
      post[0] = sx;
      post[3] = sy;
      post[4] = tx;
      post[5] = ty;
      scissor[2] = frame.width;
      scissor[3] = frame.height;
      const part = (parts[0] ??= { list, post, scissor });
      part.list = list;
      part.dpr = frame.dpr;
      raster.replayLive(parts, frame.target, frame.width, frame.height);
      const drawn = raster.lastStats(),
        tally = raster.liveTally();
      stats.drawCalls = drawn.drawCalls;
      stats.triangles = drawn.triangles;
      stats.ms = drawn.ms;
      stats.clips = drawn.clips;
      stats.ops = drawn.ops;
      stats.late = tally.late;
      stats.fanTriangles = tally.fan;
      stats.strokeTriangles = tally.stroke;
      stats.spriteTriangles = tally.sprite;
    },
    stats: () => stats,
    invalidate() {
      failed = undefined;
    },
    contextLost() {
      cancel();
      raster.dropContext();
      retained = undefined;
      failed = undefined;
      pending = restoring = !!shown;
      stats.bytes = 0;
    },
    dispose() {
      cancel();
      raster.dispose();
    },
  };
}
