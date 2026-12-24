/**
 * The part of a shape that matters inside a box. A wood of fifty thousand points meets thousands of fields, each along a
 * few of its sides: cutting a field takes those sides only.
 */
import type { Polygon, PolyH, Vec2 } from '../gen/types';
import { pointInRing } from './zoneLayers';

export type Box = readonly [number, number, number, number];
const CHUNK = 32;
/** The boxes of the runs of CHUNK sides of a ring, one after the other. A ring is never changed in place. */
const chunks = new WeakMap<Polygon, Float64Array>();
function chunksOf(ring: Polygon): Float64Array {
  let out = chunks.get(ring);
  if (out) return out;
  const n = ring.length;
  out = new Float64Array(Math.ceil(n / CHUNK) * 4);
  for (let c = 0; c * CHUNK < n; c++) {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let i = c * CHUNK; i <= Math.min(n, (c + 1) * CHUNK); i++) {
      const { x, y } = ring[i % n];
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
    out.set([x0, y0, x1, y1], c * 4);
  }
  chunks.set(ring, out);
  return out;
}
/** The ring with every run that stays beyond one side of the box drawn straight: the same ring inside the box. `near`:
 * whether a run may meet the box. */
function windowedRing(ring: Polygon, box: Box): { ring: Polygon; near: boolean } {
  const n = ring.length;
  if (n <= CHUNK) return { ring, near: true };
  const boxes = chunksOf(ring),
    out: Vec2[] = [];
  let near = false,
    side = 0;
  for (let c = 0; c * CHUNK < n; c++) {
    const k = c * 4,
      // The sides of the box the whole run lies beyond.
      beyond = (boxes[k + 2] < box[0] ? 1 : 0) | (boxes[k] > box[2] ? 2 : 0) | (boxes[k + 3] < box[1] ? 4 : 0) | (boxes[k + 1] > box[3] ? 8 : 0),
      first = c * CHUNK;
    if (side & beyond) {
      side &= beyond;
      continue;
    }
    out.push(ring[first]);
    side = beyond;
    if (beyond) continue;
    near = true;
    for (let i = first + 1; i < Math.min(n, first + CHUNK); i++) out.push(ring[i]);
  }
  return { ring: out, near };
}
/** The shape as it is inside the box, simpler elsewhere; `covers` when it holds the whole box, undefined when it stays out. */
export function windowed(shape: PolyH, box: Box): PolyH | 'covers' | undefined {
  const centre = { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2 },
    outer = windowedRing(shape.outer, box);
  if (!outer.near && !pointInRing(centre, outer.ring)) return undefined;
  const holes: Polygon[] = [];
  for (const hole of shape.holes) {
    const { ring, near } = windowedRing(hole, box);
    if (near) holes.push(ring);
    else if (pointInRing(centre, ring)) return undefined;
  }
  if (outer.near) return { outer: outer.ring, holes };
  if (!holes.length) return 'covers';
  const [x0, y0, x1, y1] = [box[0] - 1, box[1] - 1, box[2] + 1, box[3] + 1];
  return {
    outer: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    holes,
  };
}

/** Whether two rings are the same one, written with fewer decimals. */
export const sameRing = (a: Polygon, b: Polygon): boolean => a === b || (a.length === b.length && a.every((p, i) => Math.abs(p.x - b[i].x) < 0.06 && Math.abs(p.y - b[i].y) < 0.06));
export const sameShape = (a: PolyH, b: PolyH): boolean => a.holes.length === b.holes.length && sameRing(a.outer, b.outer) && a.holes.every((hole, i) => sameRing(hole, b.holes[i]));
/** The points both rings share at their start and at their end. */
export function sharedEnds(before: Polygon, after: Polygon): { head: number; tail: number } {
  const near = (a: Vec2, b: Vec2): boolean => Math.abs(a.x - b.x) < 0.06 && Math.abs(a.y - b.y) < 0.06,
    n = before.length,
    m = after.length;
  let head = 0,
    tail = 0;
  while (head < Math.min(n, m) && near(before[head], after[head])) head++;
  while (tail < Math.min(n, m) - head && near(before[n - 1 - tail], after[m - 1 - tail])) tail++;
  return { head, tail };
}
/** The box around the points of `after` that `before` does not have, and the points beside them. */
export function changedBox(before: Polygon, after: Polygon): Box | undefined {
  const { head, tail } = sharedEnds(before, after);
  if (head === before.length && head === after.length) return undefined;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const take = (ring: Polygon): void => {
    for (let i = head - 1; i <= ring.length - tail; i++) {
      const p = ring[(i + ring.length) % ring.length];
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  };
  take(before);
  take(after);
  return [x0, y0, x1, y1];
}
