/** Editing the geometry of a street in an already surveyed town. Keep
 * the bends between control points instead of routing a new regional road. */
import { polygonArea } from '../gen/core/geom';
import type { Polyline, Vec2, World } from '../gen/types';
import { editableRoadGeometry, roadArcs, roadGeometry, sameRoadPoint, type EditableRoad, type RoadGeometry } from './roadControlModel';
import { nearestOnPolyline } from './networkEdits';

export function innerStreet(road: EditableRoad): boolean {
  return !!road.urban && !road.urban.access && road.urban.role !== 'regional' && road.urban.role !== 'approach';
}

export function reshapeStreet(road: EditableRoad, controls: Polyline, mapSize: number): RoadGeometry {
  if (controls.length < 2 || controls.some((p, i) => !Number.isFinite(p.x + p.y) || (i > 0 && sameRoadPoint(controls[i - 1], p)))) {
    throw new Error('A road needs two distinct points.');
  }
  const base = editableRoadGeometry(road, mapSize);
  if (base.controls.length !== controls.length) return roadGeometry(controls, controls);
  const arcs = roadArcs(base.path);
  let edge = 0;
  const path = base.path.map((p, i) => {
    if (i > base.controlIndices[edge + 1]) edge++;
    const a = base.controlIndices[edge],
      b = base.controlIndices[edge + 1];
    if (i === a) return { ...controls[edge] };
    if (i === b) return { ...controls[edge + 1] };
    const t = (arcs[i] - arcs[a]) / Math.max(1e-8, arcs[b] - arcs[a]);
    const shift = (key: 'x' | 'y') => (1 - t) * (controls[edge][key] - base.path[a][key]) + t * (controls[edge + 1][key] - base.path[b][key]);
    return { x: p.x + shift('x'), y: p.y + shift('y') };
  });
  return roadGeometry(path, controls);
}

export interface StreetMove {
  layout: string;
  old: Polyline;
  next: Polyline;
  width: number;
}

/** Carry each curb with the centre line, including a bend introduced in
 * the middle of a long straight frontage. Only the across-street movement
 * is transferred: a junction along the street does not drag the lot sideways. */
export function frontageMotion(move: StreetMove): (ring: Polyline) => Polyline {
  const { old, next, width } = move;
  if (old.length < 2 || next.length < 2) return ring => ring;
  const reach = 1.5 + width / 2;
  const length = roadArcs(old);
  const position = (p: Vec2) => {
    const { segment, distance, t, point } = nearestOnPolyline(old, p);
    const span = length[segment + 1] - length[segment];
    return { distance, point, segment, span, at: length[segment] + span * t };
  };
  const knots = next.map((p, i) => {
    const hit = position(p);
    const q = i === 0 ? old[0] : i === next.length - 1 ? old.at(-1)! : hit.point;
    const at = i === 0 ? 0 : i === next.length - 1 ? length.at(-1)! : hit.at;
    return { at, x: p.x - q.x, y: p.y - q.y };
  });
  // A folded street or a split with a gap is recut by clipping alone.
  if (knots.some((k, i) => (i > 0 && k.at <= knots[i - 1].at + 1e-5) || Math.hypot(k.x, k.y) > Math.max(8, 2 * width))) return ring => ring;
  return ring => {
    const feet = ring.map(position);
    if (!feet.some(h => h.distance <= reach)) return ring;
    const out: Polyline = [];
    let moved = false;
    const add = (p: Vec2, h: ReturnType<typeof position>) => {
      if (h.distance > reach || h.span < 1e-6) return void out.push(p);
      const j = Math.max(
        1,
        knots.findIndex(k => k.at >= h.at - 1e-6),
      );
      const a = knots[j - 1],
        b = knots[j],
        t = (h.at - a.at) / (b.at - a.at);
      const u = old[h.segment],
        v = old[h.segment + 1];
      const nx = (u.y - v.y) / h.span,
        ny = (v.x - u.x) / h.span;
      const offset = (a.x + (b.x - a.x) * t) * nx + (a.y + (b.y - a.y) * t) * ny;
      moved ||= Math.abs(offset) > 1e-5;
      out.push({ x: p.x + offset * nx, y: p.y + offset * ny });
    };
    ring.forEach((p, i) => {
      const j = (i + 1) % ring.length,
        a = feet[i],
        b = feet[j];
      add(p, a);
      if (a.distance > reach || b.distance > reach || Math.abs(b.at - a.at) < 0.1) return;
      const reverse = b.at < a.at;
      for (let k = 1; k < knots.length - 1; k++) {
        const knot = knots[reverse ? knots.length - 1 - k : k];
        const t = (knot.at - a.at) / (b.at - a.at);
        if (t <= 0.001 || t >= 0.999) continue;
        const q = { x: p.x + (ring[j].x - p.x) * t, y: p.y + (ring[j].y - p.y) * t };
        add(q, position(q));
      }
    });
    // A drag through the block must not invert its polygon. Clipping still
    // removes any ground occupied by the new street in this case.
    return moved && polygonArea(out) * polygonArea(ring) > 0 ? out : ring;
  };
}

/** Broad-phase once per drag. Only nearby edges are tested while moving. */
export function streetFronts(world: World, road: EditableRoad): (next: RoadGeometry) => Polyline[] {
  const town = world.settlements?.find(t => t.key === road.urban?.key);
  const parcels = (town?.main ? world.urban : town?.urban)?.parcels;
  if (!parcels?.length) return () => [];
  const { path } = editableRoadGeometry(road, world.mapSize);
  const reach = 1.5 + road.width / 2;
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  for (const p of path) {
    left = Math.min(left, p.x - reach);
    right = Math.max(right, p.x + reach);
    top = Math.min(top, p.y - reach);
    bottom = Math.max(bottom, p.y + reach);
  }
  const inside = (p: Vec2) => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom && nearestOnPolyline(path, p).distance <= reach;
  const fronts = parcels.filter(p => p.poly.some(inside));
  return next => {
    const follow = frontageMotion({ layout: road.urban!.layout, old: path, next: next.path, width: road.width });
    return fronts.map(p => follow(p.poly));
  };
}
