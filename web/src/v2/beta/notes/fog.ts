/** The players' blank country: parchment over everything, torn open where they have been. Drawn over the map or over a picture. */
import type { Reveal } from '../../gameNotes';
import { traceReveal } from './reveal';

/** Pixels of the target: its size, the map metres at its middle, pixels per metre, and pixels per CSS pixel. */
export interface FogCamera {
  width: number;
  height: number;
  cx: number;
  cy: number;
  scale: number;
  dpr: number;
}
let sheet: HTMLCanvasElement | undefined;
function parchment(): HTMLCanvasElement {
  if (sheet) return sheet;
  sheet = document.createElement('canvas');
  sheet.width = sheet.height = 256;
  const ctx = sheet.getContext('2d')!;
  ctx.fillStyle = '#ebdfc4';
  ctx.fillRect(0, 0, 256, 256);
  let seed = 7;
  const next = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 520; i++) {
    ctx.fillStyle = next() < 0.5 ? 'rgb(120 88 48 / 0.05)' : 'rgb(255 250 232 / 0.12)';
    ctx.fillRect(next() * 256, next() * 256, 1 + next() * 9, 0.8 + next());
  }
  return sheet;
}
export function fogShape(reveals: readonly Reveal[]): Path2D | undefined {
  if (!reveals.length) return undefined;
  const path = new Path2D();
  for (const reveal of reveals) traceReveal(path, reveal);
  return path;
}
/** `split`: opaque on its left, a veil of `veil` on its right, where the master sees what is still unknown. */
export function paintFog(ctx: CanvasRenderingContext2D, camera: FogCamera, shapes: readonly Path2D[], split: number, veil: number): void {
  const { width, height, cx, cy, scale, dpr } = camera,
    left = width / 2 - cx * scale,
    top = height / 2 - cy * scale;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, width, height);
  const paper = ctx.createPattern(parchment(), 'repeat')!,
    grain = 256 * dpr;
  // The paper moves with the map.
  paper.setTransform(new DOMMatrix([dpr, 0, 0, dpr, left % grain, top % grain]));
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, split, height);
  if (veil && split < width) {
    ctx.globalAlpha = veil;
    ctx.fillRect(split, 0, width - split, height);
    ctx.globalAlpha = 1;
  }
  if (!shapes.length) return;
  ctx.setTransform(scale, 0, 0, scale, left, top);
  ctx.lineJoin = 'round';
  // Ink runs into the paper along the tear; the half inside goes with the paper.
  for (const [size, colour] of [
    [26, 'rgb(84 54 24 / 0.1)'],
    [11, 'rgb(84 54 24 / 0.18)'],
    [3, 'rgb(62 40 20 / 0.75)'],
  ] as const) {
    ctx.lineWidth = (size * dpr) / scale;
    ctx.strokeStyle = colour;
    for (const shape of shapes) ctx.stroke(shape);
  }
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000';
  for (const shape of shapes) ctx.fill(shape);
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
