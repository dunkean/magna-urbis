import type { Domain, Ring } from '../scene';

export function trace(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, rings: Domain): void {
  ctx.beginPath();
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) i ? ctx.lineTo(ring[i], ring[i + 1]) : ctx.moveTo(ring[0], ring[1]);
    ctx.closePath();
  }
}
export function insideRing(ring: Ring, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
/** Distance from a point to a ring's edge, negative within it. */
export function ringDistance(ring: Ring, x: number, y: number): number {
  let best = Infinity;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) best = Math.min(best, segmentDistance(x, y, ring[j], ring[j + 1], ring[i], ring[i + 1]));
  return insideRing(ring, x, y) ? -best : best;
}
export function segmentDistance(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax,
    dy = by - ay,
    t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
