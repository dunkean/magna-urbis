import { isConvex } from '../../gen/geo/split';
import { toGeom } from '../../gen/geo/bool';
import polygonClipping from '../../vendor/polygonClipping';
import type { Design, Point, Shape } from './types';
import { bbox } from '../../gen/core/geom';
import { poleOf } from '../../gen/names/pole';
import { area } from './geometry';
import { keptCity } from './citySource';

export const plotKey = 'mu-atelier:plot';
export const zero = { x: 0, y: 0 };
export function offset(p: Point, by: Point, angle = 0) {
  const rad = (angle * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad);
  return { x: p.x + c * by.x - s * by.y, y: p.y + s * by.x + c * by.y };
}
const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });

export function localPlot(plot: Shape, origin: Point, angle = 0): Shape {
  const local = (p: Point) => offset(zero, minus(p, origin), -angle);
  return { outer: plot.outer.map(local), holes: plot.holes.map(r => r.map(local)) };
}

export function midpoint(points: Point[]) {
  const box = bbox(points);
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

// projectCity centres edited volumes on their bounding box. Keep the
// survey origin fixed instead, so moving one wing never moves its neighbours.
export function projectionOffset(d: Design) {
  if (keptCity(d)) return zero;
  const points = d.levels.slice(d.basements ?? 0).flatMap(l => l.parts.flatMap(p => p.outer));
  return points.length ? midpoint(points) : zero;
}

export function designInside(d: Design, plot: Shape) {
  const parts = d.levels.flatMap(l => l.parts);
  return !parts.length || insidePlot(parts, plot);
}

// Only a full replacement may choose a new origin. Never move or shrink
// hand-drawn volumes to make a failed edit fit.
export function fitOrigin(d: Design, plot: Shape): Point | undefined {
  const parts = d.levels.flatMap(l => l.parts);
  if (!parts.length) return zero;
  const middle = midpoint(parts.flatMap(p => p.outer));
  const test = (at: Point) => {
    const shift = minus(at, middle);
    return insidePlot(parts, localPlot(plot, shift)) ? shift : undefined;
  };
  return test(midpoint(plot.outer)) ?? test(poleOf(plot.outer, plot.holes).p);
}

export function insidePlot(parts: Shape[], plot: Shape) {
  if (!parts.length || parts.some(p => p.outer.length < 3 || !(area(p) > 0.01))) return false;
  // A segment joining two interior points stays inside a convex lot.
  // Leave contacts, reverse winding, concavities and courtyards to MU's
  // polygon difference, with the original absolute city coordinates.
  const ring = plot.outer;
  if (!plot.holes.length && ring.length >= 3 && isConvex(ring, 0)) {
    let contact = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        dx = b.x - a.x,
        dy = b.y - a.y;
      for (const part of parts)
        for (const p of part.outer) {
          const cross = dx * (p.y - a.y) - dy * (p.x - a.x);
          if (cross < -1e-8) return false;
          if (!(cross > 1e-8)) contact = true;
        }
    }
    if (!contact) return true;
  }
  const difference = polygonClipping.difference as (a: ReturnType<typeof toGeom>, b: ReturnType<typeof toGeom>) => ReturnType<typeof toGeom>;
  const target = toGeom(plot);
  return parts.every(part => difference(toGeom(part), target).length === 0);
}
