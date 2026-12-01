import { pngRows } from '../raster';
import type { View } from '../view';

export interface ExportFrame {
  view: View;
  width: number;
  height: number;
}

export interface ExportTile extends ExportFrame {
  /** Origin in the full image, including the gutter. */
  x: number;
  y: number;
}

const TILE_EDGE = 1024;
const GUTTER = 12;
const STRIPE_BYTES = 8 * 1024 * 1024;

/** Read north-first straight RGBA from the compositor's premultiplied framebuffer. */
export function readFramePixels(gl: WebGL2RenderingContext, width: number, height: number, bytes: Uint8Array): void {
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  if (gl.isContextLost()) throw new Error('The WebGL context was lost during export.');
  const stride = 4 * width;
  for (let a = 0, b = (height - 1) * stride; a < b; a += stride, b -= stride)
    for (let x = 0; x < stride; x++) {
      const top = bytes[a + x];
      bytes[a + x] = bytes[b + x];
      bytes[b + x] = top;
    }
  for (let i = 0; i < width * height * 4; i += 4) {
    const alpha = bytes[i + 3];
    if (alpha === 0 || alpha === 255) continue;
    for (let c = 0; c < 3; c++) bytes[i + c] = Math.min(255, Math.round((255 * bytes[i + c]) / alpha));
  }
}

/** One projection, a padded framebuffer region at a time, and at most one stripe of uncompressed output. */
export async function exportTiledPng(frame: ExportFrame, render: (tile: ExportTile, pixels: Uint8Array) => Promise<void>): Promise<Blob> {
  const { width, height, view } = frame;
  if (![width, height].every(edge => Number.isSafeInteger(edge) && edge > 0 && edge < 2 ** 31) || !Number.isFinite(view.scale) || view.scale <= 0) throw new RangeError('Invalid export frame.');
  const stride = width * 4;
  const edge = Math.min(width, TILE_EDGE);
  const rows = Math.min(height, TILE_EDGE, Math.max(1, Math.floor(STRIPE_BYTES / stride)));
  const stripe = new Uint8Array(stride * rows);
  const scratch = new Uint8Array(Math.min(width, edge + 2 * GUTTER) * Math.min(height, rows + 2 * GUTTER) * 4);
  const png = pngRows(width, height);
  for (let y = 0; y < height; y += rows) {
    const interiorHeight = Math.min(rows, height - y);
    for (let x = 0; x < width; x += edge) {
      const interiorWidth = Math.min(edge, width - x);
      const left = Math.max(0, x - GUTTER);
      const top = Math.max(0, y - GUTTER);
      const w = Math.min(width, x + interiorWidth + GUTTER) - left;
      const h = Math.min(height, y + interiorHeight + GUTTER) - top;
      const tile = { x: left, y: top, width: w, height: h, view: { cx: view.cx + (left + (w - width) / 2) / view.scale, cy: view.cy + (top + (h - height) / 2) / view.scale, scale: view.scale } };
      await render(tile, scratch.subarray(0, w * h * 4));
      for (let row = 0; row < interiorHeight; row++) {
        const from = ((y - top + row) * w + x - left) * 4;
        stripe.set(scratch.subarray(from, from + interiorWidth * 4), row * stride + x * 4);
      }
    }
    for (let row = 0; row < interiorHeight; row++) png.row(stripe.subarray(row * stride, (row + 1) * stride));
  }
  return png.finish();
}
