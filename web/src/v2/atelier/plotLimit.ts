import { isConvex } from '../../gen/geo/split';
import { clip, size } from './planFootprint';
import type { Design, Point, Shape } from './types';
import { bbox } from '../../gen/core/geom';
import { poleOf } from '../../gen/names/pole';
import { area } from './geometry';
import { keptCity, withoutAttic } from './citySource';

export { plotKey } from './editorTab';
export const zero = { x: 0, y: 0 };
export function offset(p: Point, by: Point, angle = 0) {
  const rad = (angle * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad);
  return { x: p.x + c * by.x - s * by.y, y: p.y + s * by.x + c * by.y };
}
const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });

// The main component frames the generator. A detached wing can occupy
// another connected component of the same parcel beyond a party wall.
export type Plot = Shape & { neighbours?: number; wings?: Shape[] };
export const cells = (plot: Plot): Shape[] => [plot, ...(plot.wings ?? [])];

export function localPlot(plot: Plot, origin: Point, angle = 0): Plot {
  const local = (p: Point) => offset(zero, minus(p, origin), -angle);
  const move = (s: Shape) => ({ outer: s.outer.map(local), holes: s.holes.map(r => r.map(local)) });
  return { ...move(plot), neighbours: plot.neighbours, wings: plot.wings?.map(move) };
}

export function midpoint(points: Point[]) {
  const box = bbox(points);
  return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
}

// projectCity centres edited volumes on their bounding box. Keep the
// survey origin fixed instead, so moving one wing never moves its neighbours.
export function projectionOffset(d: Design) {
  if (keptCity(d)) return zero;
  const points = withoutAttic(d)
    .levels.slice(d.basements ?? 0)
    .flatMap(l => l.parts.flatMap(p => p.outer));
  return points.length ? midpoint(points) : zero;
}

export function designInside(d: Design, plot: Plot) {
  const parts = d.levels.flatMap(l => l.parts);
  return !parts.length || insidePlot(parts, plot);
}

// Only a full replacement may choose a new origin. Never move or shrink
// hand-drawn volumes to make a failed edit fit.
export function fitOrigin(d: Design, plot: Plot): Point | undefined {
  const parts = d.levels.flatMap(l => l.parts);
  if (!parts.length) return zero;
  const middle = midpoint(parts.flatMap(p => p.outer));
  const test = (at: Point) => {
    const shift = minus(at, middle);
    return insidePlot(parts, localPlot(plot, shift)) ? shift : undefined;
  };
  return test(midpoint(plot.outer)) ?? test(poleOf(plot.outer, plot.holes).p);
}

/** How far a corner moves when the workshop writes it in whole centimetres (m), half their diagonal, and the millimetres of the towns. */
const ROUNDED = 0.008;
/** Whether what `parts` have outside or over others is thinner than that everywhere. The towns stand their rows on the limits of the lots, and a
 * wall comes back from the workshop on the other side of one: nobody has drawn that. */
export const hairline = (over: readonly Shape[]): boolean =>
  over.every(({ outer, holes }) => {
    const round = outer.reduce((sum, p, i) => sum + Math.hypot(p.x - outer[(i + 1) % outer.length].x, p.y - outer[(i + 1) % outer.length].y), 0);
    return size([{ outer, holes }]) < 1e-8 + (ROUNDED * round) / 2;
  });

export function insidePlot(parts: Shape[], plot: Plot) {
  if (!parts.length || parts.some(p => p.outer.length < 3 || !(area(p) > 0.01))) return false;
  // A segment joining two interior points stays inside a convex lot.
  // Leave contacts, reverse winding, concavities and courtyards to MU's
  // polygon difference, with the original absolute city coordinates.
  const ring = plot.outer;
  if (!plot.wings?.length && !plot.holes.length && ring.length >= 3 && isConvex(ring, 0)) {
    let contact = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        dx = b.x - a.x,
        dy = b.y - a.y;
      for (const part of parts)
        for (const p of part.outer) {
          const cross = dx * (p.y - a.y) - dy * (p.x - a.x);
          if (!(cross > 1e-8)) contact = true;
        }
    }
    if (!contact) return true;
  }
  const target = cells(plot);
  return parts.every(part => hairline(clip([part], target, 'difference')));
}
