import { createLiveRasterizer, vectorSubmission } from '../gpu/liveRasterizer';
import { contextGeneration } from '../gpu/context';
import { RecordingCanvas } from '../gpu/recorder';
import { GpuStageError } from '../gpu/submission';
import type { DisplayList, GeometryPreparationStep, LivePart } from '../gpu/contract';
import type { LiveLayer, LiveLayerStats } from './contract';
import type { WaterInk } from './waterInk';
import { countWork } from '../workCount';

/** Retained water geometry feeds both the overhead compositor and its terrain drape. */
export function createWaterLayer(gl: WebGL2RenderingContext, content: () => WaterInk | undefined, invalidate: () => void): LiveLayer | undefined {
  const raster = createLiveRasterizer(gl);
  if (!raster) return undefined;
  type Drawing = { ink: WaterInk; list: DisplayList };
  let shown: Drawing | undefined;
  let preparing: { drawing: Drawing; steps: Generator<GeometryPreparationStep> } | undefined;
  let failed: { ink: WaterInk; error: GpuStageError } | undefined;
  let restoring = false;
  let beforeWork = 0;
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const scissor: [number, number, number, number] = [0, 0, 0, 0];
  const parts: LivePart[] = [];
  const cancel = (): void => {
    preparing?.steps.return(undefined);
    preparing = undefined;
  };
  const ready = (): boolean => !restoring && (!!shown || !content());
  const readyForDrape = (): boolean => !restoring && shown?.ink === content();
  const draw = (list: DisplayList, scaleX: number, scaleY: number, tx: number, ty: number, target: WebGLFramebuffer | null, w: number, h: number, dpr: number): void => {
    post[0] = scaleX;
    post[3] = scaleY;
    post[4] = tx;
    post[5] = ty;
    scissor[2] = w;
    scissor[3] = h;
    const part = (parts[0] ??= { list, post, scissor });
    part.list = list;
    part.dpr = dpr;
    raster.replayLive(parts, target, w, h);
  };
  return {
    name: 'water',
    isolated: true,
    ready,
    failure: () => (shown ? undefined : failed?.error),
    contributes: () => !restoring && !!shown?.list.ops.length,
    submittedWork: () => vectorSubmission(gl) !== beforeWork,
    work(budget, frame) {
      beforeWork = vectorSubmission(gl);
      const current = restoring ? shown?.ink : content();
      if (!frame) return restoring || current !== shown?.ink;
      if (preparing && preparing.drawing.ink !== current) cancel();
      if (failed && failed.ink === current) return false;
      failed = undefined;
      if (!restoring && current === shown?.ink) return false;
      if (!current) {
        shown = undefined;
        invalidate();
        return false;
      }
      try {
        if (!raster.warm()) return true;
        if (!preparing) {
          let drawing = restoring ? shown : undefined;
          if (!drawing) {
            const canvas = new RecordingCanvas(1, 1);
            current.paint(canvas.getContext('2d')!, 1);
            const list = canvas.finish();
            if (list.unsupported) throw new Error(list.unsupported);
            drawing = { ink: current, list };
            countWork('water.record');
          }
          preparing = { drawing, steps: raster.prepareSteps(drawing.list, invalidate) };
        }
        const until = performance.now() + budget;
        do {
          const step = preparing.steps.next();
          if (!step.done) {
            if (step.value === 'worker') break;
            continue;
          }
          shown = preparing.drawing;
          preparing = undefined;
          restoring = false;
          invalidate();
          return current !== content();
        } while (performance.now() < until);
        return true;
      } catch (cause) {
        cancel();
        if (restoring) shown = undefined;
        restoring = false;
        if (raster.lost) return false;
        const message = cause instanceof Error ? cause.message : String(cause);
        failed = { ink: current, error: new GpuStageError('upload', 'water', message, contextGeneration(gl), undefined, undefined, { cause }) };
        console.warn('Could not prepare water ink', cause);
        return current !== content();
      }
    },
    draw(frame) {
      if (!restoring && shown) draw(shown.list, ...frame.worldToPixel, frame.target, frame.width, frame.height, frame.dpr);
    },
    drape: {
      key: () => (readyForDrape() ? ['water', shown?.ink] : undefined),
      ready: readyForDrape,
      paint(tile) {
        if (restoring || !shown?.list.ops.length) return;
        const target = tile.group();
        const scale = tile.pixels / (tile.rect.maxX - tile.rect.minX);
        draw(shown.list, scale, scale, -tile.rect.minX * scale, -tile.rect.minY * scale, target, tile.pixels, tile.pixels, scale / tile.scale);
        tile.putGroup(1);
      },
    },
    invalidate() {
      failed = undefined;
    },
    contextLost() {
      cancel();
      raster.dropContext();
      restoring = !!shown;
      failed = undefined;
    },
    stats(): LiveLayerStats {
      if (!shown?.list.ops.length || restoring) return { drawCalls: 0, triangles: 0, ms: 0, pending: Number(!!preparing) };
      const { drawCalls, triangles, ms, ops, clips } = raster.lastStats();
      const { fan, solid, stroke, sprite, late } = raster.liveTally();
      return { drawCalls, triangles, ms, ops, clips, fanTriangles: fan, solidTriangles: solid, strokeTriangles: stroke, spriteTriangles: sprite, late, pending: Number(!!preparing) };
    },
    dispose() {
      cancel();
      raster.dispose();
    },
  };
}
