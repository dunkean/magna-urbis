import { createLiveRasterizer, vectorSubmission } from '../gpu/liveRasterizer';
import { RecordingCanvas } from '../gpu/recorder';
import type { DisplayList, LivePart } from '../gpu/contract';
import type { LiveLayer } from './contract';
import type { WaterInk } from './waterInk';

const inkScale = (scale: number): number => 2 ** (Math.round(8 * Math.log2(scale)) / 8);

/** Retained water geometry feeds both the overhead compositor and its terrain drape. */
export function createWaterLayer(gl: WebGL2RenderingContext, content: () => WaterInk | undefined, invalidate: () => void): LiveLayer | undefined {
  const raster = createLiveRasterizer(gl);
  if (!raster) return undefined;
  let previous: WaterInk | undefined;
  let revision = 0,
    warmed = false,
    beforeWork = 0;
  let shown: DisplayList | undefined,
    shownScale = 0;
  let preparing: { key: number; list: DisplayList; steps: Generator<void> } | undefined;
  const lists = new Map<number, DisplayList>();
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const scissor: [number, number, number, number] = [0, 0, 0, 0];
  const parts: LivePart[] = [];
  const read = () => {
    const current = content();
    if (previous !== current) {
      previous = current;
      revision++;
      preparing?.steps.return(undefined);
      preparing = shown = undefined;
      shownScale = 0;
      lists.clear();
      raster.releasePreparedLists();
    }
    return current;
  };
  const make = (ink: WaterInk, scale: number) => {
    const canvas = new RecordingCanvas(1, 1);
    ink.paint(canvas.getContext('2d')!, scale);
    return canvas.finish();
  };
  const remember = (scale: number, list: DisplayList) => {
    if (lists.size === 8) lists.delete(lists.keys().next().value!);
    lists.set(scale, list);
  };
  const draw = (list: DisplayList, scaleX: number, scaleY: number, tx: number, ty: number, target: WebGLFramebuffer | null, w: number, h: number): void => {
    post[0] = scaleX;
    post[3] = scaleY;
    post[4] = tx;
    post[5] = ty;
    scissor[2] = w;
    scissor[3] = h;
    const part = (parts[0] ??= { list, post, scissor });
    part.list = list;
    raster.replayLive(parts, target, w, h);
  };
  return {
    name: 'water',
    isolated: true,
    ready: frame => !read() || (!!shown && (shownScale === inkScale(frame.view.scale) || frame.moving)),
    contributes: () => !!shown?.ops.length,
    submittedWork: () => vectorSubmission(gl) !== beforeWork,
    work(budget, frame) {
      beforeWork = vectorSubmission(gl);
      const current = read();
      if (!current || !frame) return false;
      if (!warmed && !(warmed = raster.warm())) return true;
      const key = inkScale(frame.view.scale);
      if (key === shownScale) return false;
      const known = lists.get(key);
      if (known) {
        shown = known;
        shownScale = key;
        invalidate();
        return false;
      }
      if (preparing?.key !== key) {
        preparing?.steps.return(undefined);
        const list = make(current, key);
        preparing = { list, key, steps: raster.prepareSteps(list) };
      }
      const until = performance.now() + budget;
      do {
        if (!preparing.steps.next().done) continue;
        shown = preparing.list;
        shownScale = key;
        remember(key, shown);
        preparing = undefined;
        invalidate();
        return false;
      } while (performance.now() < until);
      return true;
    },
    draw(frame) {
      if (shown) draw(shown, ...frame.worldToPixel, frame.target, frame.width, frame.height);
    },
    drape: {
      revision: () => {
        read();
        return revision;
      },
      ready: () => !read() || warmed || (warmed = raster.warm()),
      paint(tile) {
        const current = read();
        if (!current) return;
        const target = tile.group();
        if (!target) return;
        const key = inkScale(tile.scale);
        let list = lists.get(key);
        if (!list) {
          list = make(current, key);
          remember(key, list);
        }
        const scale = tile.pixels / (tile.rect.maxX - tile.rect.minX);
        draw(list, scale, scale, -tile.rect.minX * scale, -tile.rect.minY * scale, target, tile.pixels, tile.pixels);
        tile.putGroup(1);
      },
    },
    contextLost() {
      raster.dropContext();
      shown = undefined;
      shownScale = 0;
      preparing = undefined;
      lists.clear();
      warmed = false;
    },
    stats() {
      const { drawCalls, triangles, ms } = raster.lastStats();
      return { drawCalls, triangles, ms };
    },
    dispose: () => raster.dispose(),
  };
}
