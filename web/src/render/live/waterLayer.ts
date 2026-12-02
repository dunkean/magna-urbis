import { createLiveRasterizer, vectorSubmission } from '../gpu/liveRasterizer';
import { RecordingCanvas } from '../gpu/recorder';
import type { DisplayList, GeometryPreparationStep, LivePart } from '../gpu/contract';
import type { LiveLayer } from './contract';
import type { WaterInk } from './waterInk';
import { countWork } from '../workCount';

/** Retained water geometry feeds both the overhead compositor and its terrain drape. */
export function createWaterLayer(gl: WebGL2RenderingContext, content: () => WaterInk | undefined, invalidate: () => void): LiveLayer | undefined {
  const raster = createLiveRasterizer(gl);
  if (!raster) return undefined;
  let previous: WaterInk | undefined;
  let revision = 0,
    warmed = false,
    beforeWork = 0;
  let list: DisplayList | undefined, preparing: Generator<GeometryPreparationStep> | undefined;
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const scissor: [number, number, number, number] = [0, 0, 0, 0];
  const parts: LivePart[] = [];
  const read = () => {
    const current = content();
    if (previous !== current) {
      previous = current;
      revision++;
      preparing?.return(undefined);
      preparing = list = undefined;
    }
    return current;
  };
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
    ready: () => !read() || (!!list && !preparing),
    contributes: () => !!list?.ops.length && !preparing,
    submittedWork: () => vectorSubmission(gl) !== beforeWork,
    work(budget, frame) {
      beforeWork = vectorSubmission(gl);
      const current = read();
      if (!current || !frame) return false;
      if (frame.moving) return !list || !!preparing;
      if (!warmed && !(warmed = raster.warm())) return true;
      if (!list) {
        const canvas = new RecordingCanvas(1, 1);
        current.paint(canvas.getContext('2d')!, 1);
        list = canvas.finish();
        preparing = raster.prepareSteps(list, invalidate);
        countWork('water.record');
      }
      if (!preparing) return false;
      const until = performance.now() + budget;
      do {
        const step = preparing.next();
        if (!step.done) {
          if (step.value === 'worker') break;
          continue;
        }
        preparing = undefined;
        invalidate();
        return false;
      } while (performance.now() < until);
      return true;
    },
    draw(frame) {
      if (list && !preparing) draw(list, ...frame.worldToPixel, frame.target, frame.width, frame.height, frame.dpr);
    },
    drape: {
      revision: () => {
        read();
        return revision;
      },
      ready: () => !read() || (!!list && !preparing),
      paint(tile) {
        if (!read() || !list || preparing) return;
        const target = tile.group();
        if (!target) return;
        const scale = tile.pixels / (tile.rect.maxX - tile.rect.minX);
        draw(list, scale, scale, -tile.rect.minX * scale, -tile.rect.minY * scale, target, tile.pixels, tile.pixels, scale / tile.scale);
        tile.putGroup(1);
      },
    },
    contextLost() {
      raster.dropContext();
      preparing?.return(undefined);
      preparing = list && raster.prepareSteps(list, invalidate);
      warmed = false;
    },
    stats() {
      const { drawCalls, triangles, ms } = raster.lastStats();
      return { drawCalls, triangles, ms };
    },
    dispose() {
      preparing?.return(undefined);
      raster.dispose();
    },
  };
}
