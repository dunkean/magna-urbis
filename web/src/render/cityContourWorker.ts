import type { TerrainData } from '../../../rust/bridge/terrain';
import { loadRenderGeometry } from '../../../rust/bridge/renderGeometry';
import { cityContourPaths, cityFineContourBlocks, type ContourWorkerRequest, type ContourWorkerResponse } from './cityContours';
import { CONTOUR_THIN_OPACITY } from './gpu/contract';

let terrain: TerrainData | undefined;
const encoder = new TextEncoder();
let queue = Promise.resolve();
const fixedPaths = new WeakMap<object, { thin?: Path2D; index?: Path2D }>();
self.onmessage = ({ data }: MessageEvent<ContourWorkerRequest>) => {
  // Capture each source before the asynchronous bridge load; requests for other maps cannot replace it.
  if (data.terrain) terrain = data.terrain as TerrainData;
  const source = terrain;
  queue = queue.then(async () => {
    const response: ContourWorkerResponse = { id: data.id },
      transfer: Transferable[] = [];
    const paths = (p: { thin: string; index: string }): { thin: Uint8Array; index: Uint8Array } => {
      const thin = encoder.encode(p.thin),
        index = encoder.encode(p.index);
      transfer.push(thin.buffer, index.buffer);
      return { thin, index };
    };
    try {
      await loadRenderGeometry();
      if (!source) throw new Error('Contour samples are missing.');
      if (data.fine) response.blocks = cityFineContourBlocks(source, data.landform, data.scale, data.fine).map(({ key, block }) => ({ key, ...paths(block) }));
      else {
        const p = cityContourPaths(source, data.landform, data.scale, data.topographic, undefined, data.detail, data.sparse);
        if (data.paint) {
          const { width, height, density, minX, minY, tint, thin, index } = data.paint;
          let strokes = fixedPaths.get(p);
          if (!strokes) {
            strokes = { thin: p.thin ? new Path2D(p.thin) : undefined, index: p.index ? new Path2D(p.index) : undefined };
            fixedPaths.set(p, strokes);
          }
          const canvas = new OffscreenCanvas(width, height);
          // Keep the worker's rasterization off the navigation context's GPU queue.
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) throw new Error('Cannot rasterize detailed contours.');
          ctx.setTransform(density, 0, 0, density, -minX * density, -minY * density);
          ctx.strokeStyle = `rgb(${tint[0] * 255} ${tint[1] * 255} ${tint[2] * 255})`;
          ctx.lineCap = ctx.lineJoin = 'round';
          if (strokes.thin) {
            ctx.globalAlpha = tint[3] * CONTOUR_THIN_OPACITY;
            ctx.lineWidth = thin;
            ctx.stroke(strokes.thin);
          }
          if (strokes.index) {
            ctx.globalAlpha = tint[3];
            ctx.lineWidth = index;
            ctx.stroke(strokes.index);
          }
          response.image = await createImageBitmap(canvas, { premultiplyAlpha: 'premultiply' });
          transfer.push(response.image);
        } else response.paths = { step: p.step, ...paths(p) };
      }
    } catch (error) {
      response.error = String(error);
    }
    self.postMessage(response, { transfer });
  });
};
