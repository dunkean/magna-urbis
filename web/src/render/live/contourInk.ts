/** The overview plate and one device-resolution patch, drawn between area and semantic overlays. */
import { contourDetailCovers, contourDetailRect, type ContourDetailRect } from '../contourDetail';
import { shapeBytes, type Allocation } from '../gpu/allocation';
import { gpuContext } from '../gpu/context';
import type { DisplayList, LivePart, LiveRasterizer } from '../gpu/contract';
import { createLiveRasterizer } from '../gpu/liveRasterizer';
import { createTexture } from '../gpu/targets';
import { resetLiveState, type LiveFrame, type LiveLayerStats } from './contract';
import { createRasterQuad, type RasterQuad } from './rasterQuad';
import { countWork } from '../workCount';

/** Largest close-contour patch, in bytes (RGBA8): a 2560 x 1440 view at pixel ratio 2 with its margins fits (~92 MiB), the 8192-texel square (256 MiB) does not. */
const DETAIL_BYTES = 128 * 1048576;

export interface ContourInkSource {
  terrain: object;
  /** One coverage sprite. Its tint can change while the sprite and texture stay ready. */
  list: DisplayList;
  detail?: { size: number; density: number; paint(rect: ContourDetailRect, cssScale: number): Promise<ImageBitmap | undefined> };
}
type InkFrame = Pick<LiveFrame, 'view' | 'quality' | 'worldToPixel' | 'target' | 'width' | 'height'> & Partial<Pick<LiveFrame, 'rect' | 'dpr'>>;

export interface OverlayInk {
  ready(): boolean;
  work(budgetMs: number, frame: LiveFrame): boolean;
  submittedWork?(): boolean;
  detailReady?(frame: LiveFrame): boolean;
  draw(frame: InkFrame): void;
  stats(): LiveLayerStats;
  contextLost(): void;
  dispose(): void;
}

interface DetailRequest {
  rect: ContourDetailRect;
  dpr: number;
  image?: ImageBitmap;
}

export function createContourInk(gl: WebGL2RenderingContext, source: () => ContourInkSource | null | undefined): OverlayInk | undefined {
  let raster: LiveRasterizer | null = createLiveRasterizer(gl);
  if (!raster) return undefined;
  let terrain: object | undefined,
    shownList: DisplayList | undefined,
    current: ContourInkSource | undefined,
    pending = false;
  let prepared = false;
  let upload: Generator<void> | undefined;
  let quad: RasterQuad | undefined;
  let detail: { rect: ContourDetailRect; dpr: number; texture: WebGLTexture; allocation: Allocation } | undefined;
  let request: DetailRequest | undefined;
  let failedDetail = false,
    submitted = false;
  const post: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
  const scissor: [number, number, number, number] = [0, 0, 0, 0];
  const parts: LivePart[] = [];
  const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0, late: 0, bytes: 0, clips: 0, ops: 0, fanTriangles: 0, strokeTriangles: 0, spriteTriangles: 0 };
  const dropDetail = (lost = false): void => {
    if (!detail) return;
    if (!lost && !gl.isContextLost()) gl.deleteTexture(detail.texture);
    detail.allocation.release();
    detail = undefined;
  };
  const cancel = (): void => {
    request?.image?.close();
    request = undefined;
  };
  const covers = (frame: InkFrame): boolean => !!detail && !!current?.detail && !!frame.rect && detail.dpr === frame.dpr && contourDetailCovers(detail.rect, frame.rect, current.detail.size, frame.worldToPixel[0]);
  const prepareDetail = (next: ContourInkSource, frame: LiveFrame): boolean => {
    const source = next.detail;
    const ppm = frame.worldToPixel[0];
    if (!source || frame.moving || failedDetail || !(ppm > source.density) || covers(frame)) return false;
    if (request?.image) {
      const { image, rect, dpr } = request;
      request = undefined;
      try {
        if (dpr !== frame.dpr || !contourDetailCovers(rect, frame.rect, source.size, ppm)) return true;
        if (!quad) {
          submitted = true;
          quad = createRasterQuad(gl);
        }
        if (!quad) {
          failedDetail = true;
          return false;
        }
        // The current view already outgrew the old patch. Free its charge before reserving the replacement.
        dropDetail();
        const storage = createTexture(gl, { owner: 'overlay:contour-detail', width: rect.width, height: rect.height, format: 'RGBA8' });
        if (!storage.ok) {
          submitted ||= storage.reason === 'storage';
          failedDetail = storage.reason !== 'budget';
          return false;
        }
        submitted = true;
        let installed = false;
        try {
          gl.bindTexture(gl.TEXTURE_2D, storage.handle);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
          if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) {
            failedDetail = true;
            return false;
          }
          detail = { rect, dpr, texture: storage.handle, allocation: storage.allocation };
          installed = true;
          countWork('contour.detailUpload');
        } finally {
          gl.bindTexture(gl.TEXTURE_2D, null);
          if (!installed) {
            gl.deleteTexture(storage.handle);
            storage.allocation.release();
          }
        }
      } finally {
        image.close();
      }
      return false;
    }
    if (request) return true;
    const gpu = gpuContext(gl);
    let rect = contourDetailRect(frame.rect, source.size, ppm, Math.min(8192, gpu.limits().maxTextureSize));
    // Bounded in bytes as well as in texels: an 8K view with its margin would ask for 256 MiB, taken from the ground's
    // refinement pages. Past the bound the patch shrinks; one that can no longer reach the view's density is not made,
    // and the overlay's own contour ink shows.
    if (rect && rect.width * rect.height * 4 > DETAIL_BYTES) rect = contourDetailRect(frame.rect, source.size, ppm, Math.floor(Math.max(rect.width, rect.height) * Math.sqrt(DETAIL_BYTES / (rect.width * rect.height * 4))));
    if (!rect || ppm > rect.density * 1.001) return false;
    if (gpu.ledger.used() - (detail?.allocation.bytes ?? 0) + shapeBytes({ format: 'RGBA8', width: rect.width, height: rect.height }) > gpu.ledger.limit) return false;
    const job: DetailRequest = { rect, dpr: frame.dpr };
    request = job;
    const finish = (image?: ImageBitmap): void => {
      if (request !== job) {
        image?.close();
      } else if (image) job.image = image;
      else {
        request = undefined;
        failedDetail = true;
      }
    };
    void source.paint(rect, frame.view.scale).then(finish, () => finish());
    return true;
  };
  const release = (): void => {
    cancel();
    dropDetail();
    failedDetail = false;
    raster?.dispose();
    raster = null;
    current = shownList = terrain = undefined;
    parts.length = 0;
    prepared = false;
    upload = undefined;
    stats.bytes = 0;
  };
  return {
    ready: () => !pending,
    submittedWork: () => submitted,
    detailReady: covers,
    work(budgetMs, frame) {
      submitted = false;
      const next = source();
      pending = next === null;
      if (!next) {
        current = undefined;
        if (pending) {
          cancel();
          dropDetail();
          failedDetail = false;
        } else release();
        return pending;
      }
      if ((terrain && terrain !== next.terrain) || (shownList && shownList !== next.list)) release();
      if (current && current !== next) {
        cancel();
        dropDetail();
        failedDetail = false;
      }
      raster ??= createLiveRasterizer(gl);
      if (!raster) throw new Error('Contour rasterizer unavailable');
      terrain = next.terrain;
      shownList = next.list;
      current = next;
      const warm = raster!.warm();
      if (!prepared) {
        upload ??= raster!.prepareSteps(next.list);
        const deadline = performance.now() + budgetMs;
        do {
          if (upload.next().done) {
            prepared = true;
            upload = undefined;
            countWork('contour.upload');
            break;
          }
        } while (performance.now() < deadline);
      }
      pending = !warm || !prepared;
      const refining = !pending && prepareDetail(next, frame);
      stats.bytes = raster!.bytes() + (detail?.allocation.bytes ?? 0);
      return pending || refining;
    },
    draw(frame) {
      stats.drawCalls = stats.triangles = stats.ms = stats.late = 0;
      stats.clips = stats.ops = stats.fanTriangles = stats.strokeTriangles = stats.spriteTriangles = 0;
      if (!current || pending) return;
      const [sx, sy, tx, ty] = frame.worldToPixel;
      // Motion snapshots omit the live viewport and can be reused outside the detail patch.
      if (detail && quad && covers(frame)) {
        const { rect, texture } = detail;
        const started = performance.now();
        resetLiveState(gl, frame.target, frame.width, frame.height);
        quad.draw(texture, ((rect.minX * sx + tx) * 2) / frame.width - 1, 1 - ((rect.minY * sy + ty) * 2) / frame.height, ((rect.maxX * sx + tx) * 2) / frame.width - 1, 1 - ((rect.maxY * sy + ty) * 2) / frame.height, 1);
        stats.drawCalls = 1;
        stats.triangles = 2;
        stats.ms = performance.now() - started;
        return;
      }
      post[0] = sx;
      post[3] = sy;
      post[4] = tx;
      post[5] = ty;
      scissor[2] = frame.width;
      scissor[3] = frame.height;
      if (parts[0]?.list !== current.list) parts[0] = { list: current.list, post, scissor };
      raster!.replayLive(parts, frame.target, frame.width, frame.height);
      const drawn = raster!.lastStats(),
        tally = raster!.liveTally();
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
      cancel();
      dropDetail(true);
      quad = undefined;
      failedDetail = false;
      raster?.dropContext();
      prepared = false;
      upload = undefined;
      pending = true;
      stats.bytes = 0;
    },
    dispose() {
      release();
      if (quad && !gl.isContextLost()) quad.dispose();
      quad = undefined;
    },
  };
}
