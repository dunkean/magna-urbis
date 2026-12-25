/** Shared boundaries: when an area's outline is pulled, the areas that lie against it follow, point for point. Pure. */
import type { Vec2 } from '../gen/core/geom';
import { pointInRing } from '../gen/geo/poly';

/** Two outlines this close (metres) are the same boundary. */
export const SHARED_GAP = 0.35;

interface Foot {
  edge: number;
  t: number;
  distance: number;
}
function footOn(ring: readonly Vec2[], p: Vec2): Foot {
  let best: Foot = { edge: 0, t: 0, distance: Infinity };
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b.x - a.x,
      dy = b.y - a.y,
      length = dx * dx + dy * dy,
      t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0,
      distance = Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
    if (distance < best.distance) best = { edge: i, t, distance };
  }
  return best;
}
const same = (a: Vec2, b: Vec2): boolean => Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
const between = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Where the boundary points of `before` go in `after`: the same points moved, one point added or one removed. */
export function boundaryMotion(before: readonly Vec2[], after: readonly Vec2[]): (edge: number, t: number) => Vec2 {
  const n = before.length;
  if (after.length === n) return (edge, t) => between(after[edge], after[(edge + 1) % n], t);
  let k = 0;
  while (k < Math.min(n, after.length) && same(before[k], after[k])) k++;
  if (after.length === n + 1) {
    // Point `k` was added on edge k - 1.
    const edgeOf = (k + n - 1) % n;
    return (edge, t) => {
      if (edge === edgeOf) {
        const a = after[(k + n) % (n + 1)],
          m = after[k % (n + 1)],
          b = after[(k + 1) % (n + 1)];
        return t < 0.5 ? between(a, m, t * 2) : between(m, b, t * 2 - 1);
      }
      return between(before[edge], before[(edge + 1) % n], t);
    };
  }
  if (after.length === n - 1) {
    const a = before[(k + n - 1) % n],
      b = before[(k + 1) % n];
    return (edge, t) => (edge === (k + n - 1) % n ? between(a, b, t / 2) : edge === k ? between(a, b, 0.5 + t / 2) : between(before[edge], before[(edge + 1) % n], t));
  }
  return (edge, t) => between(before[edge], before[(edge + 1) % n], t);
}

/** The outline `ring` of a neighbour once the boundary it shares moved from `before` to `after`; undefined when nothing
 * it shares moved. Points of the pulled outline that stand on a side of the neighbour become points of it. */
export function followBoundary(ring: readonly Vec2[], before: readonly Vec2[], after: readonly Vec2[], gap = SHARED_GAP): Vec2[] | undefined {
  const motion = boundaryMotion(before, after),
    stands: { edge: number; t: number; at: Vec2 }[] = [];
  const stand = (p: Vec2): void => {
    const foot = footOn(ring, p);
    if (foot.distance > gap) return;
    const a = ring[foot.edge],
      b = ring[(foot.edge + 1) % ring.length];
    if (Math.hypot(a.x - p.x, a.y - p.y) <= gap || Math.hypot(b.x - p.x, b.y - p.y) <= gap) return;
    stands.push({ edge: foot.edge, t: foot.t, at: p });
  };
  before.forEach(stand);
  // The point just added stands in the middle of its old side.
  if (after.length === before.length + 1)
    for (let i = 0; i < before.length; i++) {
      const middle = between(before[i], before[(i + 1) % before.length], 0.5);
      if (!same(motion(i, 0.5), middle)) stand(middle);
    }
  const full: Vec2[] = [];
  ring.forEach((p, i) => {
    full.push(p);
    for (const s of stands.filter(s => s.edge === i).sort((a, b) => a.t - b.t)) full.push(s.at);
  });
  let moved = false;
  const out = full.map(p => {
    const foot = footOn(before, p);
    if (foot.distance > gap) return { x: p.x, y: p.y };
    const was = between(before[foot.edge], before[(foot.edge + 1) % before.length], foot.t),
      now = motion(foot.edge, foot.t);
    if (same(was, now)) return { x: p.x, y: p.y };
    moved = true;
    // On the very boundary: the small gap to it closes.
    return now;
  });
  return moved ? out : undefined;
}

/** `points` with those outside `ring` put back on it, at the nearest place: a pulled point slides along the limit. */
export function heldInside(points: readonly Vec2[], ring: readonly Vec2[]): Vec2[] {
  return points.map(p => {
    if (pointInRing(ring as Vec2[], p)) return { x: p.x, y: p.y };
    const foot = footOn(ring, p);
    return foot.distance <= SHARED_GAP ? { x: p.x, y: p.y } : between(ring[foot.edge], ring[(foot.edge + 1) % ring.length], foot.t);
  });
}
