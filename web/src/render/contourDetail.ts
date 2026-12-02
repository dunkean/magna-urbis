import type { ContourTint } from './gpu/contract';
import type { Rect4 } from './view';

export interface ContourDetailRect extends Rect4 {
  density: number;
  width: number;
  height: number;
}

export interface ContourDetailPaint extends ContourDetailRect {
  tint: ContourTint['rgba'];
  thin: number;
  index: number;
}

/** Leave room for a pan at the same scale without building another texture. */
export function contourDetailRect(view: Rect4, world: number, pixelsPerMetre: number, maxSide: number): ContourDetailRect | undefined {
  const left = Math.max(0, view.minX),
    top = Math.max(0, view.minY),
    right = Math.min(world, view.maxX),
    bottom = Math.min(world, view.maxY);
  if (!(right > left && bottom > top && pixelsPerMetre > 0)) return undefined;
  const w = right - left,
    h = bottom - top;
  const requested = 2 ** (Math.ceil(Math.log2(pixelsPerMetre) * 4) / 4);
  const density = Math.min(requested, (maxSide - 2) / Math.max(w, h));
  const padX = Math.min(w / 8, ((maxSide - 2) / density - w) / 2);
  const padY = Math.min(h / 8, ((maxSide - 2) / density - h) / 2);
  const x = Math.floor(Math.max(0, left - padX) * density),
    y = Math.floor(Math.max(0, top - padY) * density);
  const width = Math.ceil(Math.min(world, right + padX) * density) - x,
    height = Math.ceil(Math.min(world, bottom + padY) * density) - y;
  return { density, width, height, minX: x / density, minY: y / density, maxX: (x + width) / density, maxY: (y + height) / density };
}

export function contourDetailCovers(detail: ContourDetailRect, view: Rect4, world: number, pixelsPerMetre: number): boolean {
  return (
    pixelsPerMetre <= detail.density * 1.001 &&
    pixelsPerMetre >= detail.density * 0.8 &&
    Math.max(0, view.minX) >= detail.minX - 1e-6 &&
    Math.max(0, view.minY) >= detail.minY - 1e-6 &&
    Math.min(world, view.maxX) <= detail.maxX + 1e-6 &&
    Math.min(world, view.maxY) <= detail.maxY + 1e-6
  );
}
