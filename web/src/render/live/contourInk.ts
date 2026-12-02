/** Replays fixed contours in world coordinates between land and the rest of the overlay. */
import type { DisplayList, GeometryPreparationStep, LivePart } from '../gpu/contract';
import { createLiveRasterizer, vectorSubmission } from '../gpu/liveRasterizer';
import type { LiveFrame, LiveLayerStats } from './contract';

export interface ContourInkSource {
  terrain: object;
  list: DisplayList;
}
type InkFrame = Pick<LiveFrame, 'view' | 'quality' | 'worldToPixel' | 'target' | 'width' | 'height'> & Partial<Pick<LiveFrame, 'dpr'>>;

export interface OverlayInk {
  visible(): boolean;
  revision(): number;
  ready(): boolean;
  work(budgetMs: number, frame: LiveFrame): boolean;
  submittedWork?(): boolean;
  draw(frame: InkFrame): void;
  stats(): LiveLayerStats;
  contextLost(): void;
  dispose(): void;
}

export function createContourInk(gl: WebGL2RenderingContext, source: () => ContourInkSource | null | undefined, wake?: () => void): OverlayInk | undefined {
  const raster = createLiveRasterizer(gl);
  if (!raster) return undefined;
  let terrain: object | undefined;
  let list: DisplayList | undefined;
  let upload: Generator<GeometryPreparationStep> | undefined;
  let shownSource: ContourInkSource | null | undefined,
    revision = 0;
  let visible = false;
  let pending = false;
  let beforeWork = 0;
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const scissor: [number, number, number, number] = [0, 0, 0, 0];
  const parts: LivePart[] = [];
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, late: 0, bytes: 0, clips: 0, ops: 0, fanTriangles: 0, strokeTriangles: 0, spriteTriangles: 0 };

  return {
    visible: () => visible && !pending && !!list?.ops.length,
    revision: () => revision,
    ready: () => !pending,
    submittedWork: () => vectorSubmission(gl) !== beforeWork,
    work(budgetMs) {
      beforeWork = vectorSubmission(gl);
      const next = source();
      if (next !== shownSource) {
        shownSource = next;
        revision++;
      }
      visible = !!next;
      if (!next) return (pending = next === null);
      if (terrain && terrain !== next.terrain) raster.releasePreparedLists();
      if (list !== next.list || terrain !== next.terrain) {
        upload?.return(undefined);
        terrain = next.terrain;
        list = next.list;
        upload = raster.prepareSteps(list, wake);
      }
      const warm = raster.warm();
      if (upload) {
        const deadline = performance.now() + budgetMs;
        do {
          const next = upload.next();
          if (next.done) upload = undefined;
          else if (next.value === 'worker') break;
        } while (upload && performance.now() < deadline);
      }
      stats.bytes = raster.bytes();
      return (pending = !warm || !!upload);
    },
    draw(frame) {
      stats.drawCalls = stats.triangles = stats.ms = stats.late = 0;
      stats.clips = stats.ops = stats.fanTriangles = stats.strokeTriangles = stats.spriteTriangles = 0;
      if (!visible || pending || !list?.ops.length) return;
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
    contextLost() {
      raster.dropContext();
      upload?.return(undefined);
      upload = list && raster.prepareSteps(list, wake);
      pending = true;
      stats.bytes = 0;
    },
    dispose() {
      upload?.return(undefined);
      raster.dispose();
    },
  };
}
