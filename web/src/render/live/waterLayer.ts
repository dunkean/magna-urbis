import { Retained } from './retained';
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
  const drawing = new Retained<WaterInk | undefined, Drawing>();
  let restore: Drawing | undefined;
  let failure: GpuStageError | undefined;
  let beforeWork = 0;
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const scissor: [number, number, number, number] = [0, 0, 0, 0];
  const parts: LivePart[] = [];
  const readyForDrape = (): boolean => drawing.shown?.ink === content();
  const now = () => performance.now();
  function* prepare(ink: WaterInk): Generator<GeometryPreparationStep, Drawing> {
    let candidate = restore?.ink === ink ? restore : undefined;
    restore = undefined;
    if (!candidate) {
      const canvas = new RecordingCanvas(1, 1);
      ink.paint(canvas.getContext('2d')!, 1);
      const list = canvas.finish();
      if (list.unsupported) throw new Error(list.unsupported);
      candidate = { ink, list };
      countWork('water.record');
    }
    yield* raster!.prepareSteps(candidate.list, invalidate);
    return candidate;
  }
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
    ready: frame => {
      if (frame?.exportBackground === undefined) return !!drawing.shown || !content();
      if (drawing.status === 'failed' && failure) throw failure;
      return drawing.matches(content());
    },
    failure: () => (drawing.shown || drawing.status !== 'failed' ? undefined : failure),
    contributes: () => !!drawing.shown?.list.ops.length,
    submittedWork: () => vectorSubmission(gl) !== beforeWork,
    work(budget, frame) {
      beforeWork = vectorSubmission(gl);
      const ink = content();
      const ticket = drawing.request(ink);
      if (drawing.current || drawing.status === 'failed') return false;
      if (!frame) return true;
      try {
        if (ink) {
          if (!raster.warm() || drawing.advance(ticket, () => prepare(ink), now() + budget, now)) return true;
        } else drawing.promote(ticket, undefined);
        invalidate();
        return ink !== content();
      } catch (cause) {
        if (raster.lost) return false;
        drawing.reject(ticket);
        const message = cause instanceof Error ? cause.message : String(cause);
        failure = new GpuStageError('upload', 'water', message, contextGeneration(gl), undefined, undefined, { cause });
        console.warn('Could not prepare water ink', cause);
        return ink !== content();
      }
    },
    draw(frame) {
      if (drawing.shown) draw(drawing.shown.list, ...frame.worldToPixel, frame.target, frame.width, frame.height, frame.dpr);
    },
    drape: {
      key: () => (readyForDrape() ? ['water', drawing.shown?.ink] : undefined),
      ready: readyForDrape,
      paint(tile) {
        const shown = drawing.shown;
        if (!shown?.list.ops.length) return;
        const target = tile.group();
        const scale = tile.pixels / (tile.rect.maxX - tile.rect.minX);
        draw(shown.list, scale, scale, -tile.rect.minX * scale, -tile.rect.minY * scale, target, tile.pixels, tile.pixels, scale / tile.scale);
        tile.putGroup(1);
      },
    },
    invalidate() {
      if (drawing.status === 'failed') drawing.invalidate();
    },
    contextLost() {
      restore = drawing.shown;
      drawing.reset();
      raster.dropContext();
    },
    stats(): LiveLayerStats {
      if (!drawing.shown?.list.ops.length) return { drawCalls: 0, triangles: 0, ms: 0, pending: Number(!readyForDrape() && drawing.status !== 'failed') };
      const { drawCalls, triangles, ms, ops, clips } = raster.lastStats();
      const { fan, solid, stroke, sprite, late } = raster.liveTally();
      return { drawCalls, triangles, ms, ops, clips, fanTriangles: fan, solidTriangles: solid, strokeTriangles: stroke, spriteTriangles: sprite, late, pending: Number(!readyForDrape() && drawing.status !== 'failed') };
    },
    dispose() {
      drawing.reset();
      raster.dispose();
    },
  };
}
