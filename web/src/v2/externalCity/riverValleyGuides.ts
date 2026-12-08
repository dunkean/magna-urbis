import type { RiverGuide } from '../../../../rust/bridge/waterNative';

type Point = [number, number];
const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (x: number, y: number): Point => {
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length];
};

function nearest(line: Point[], point: Point) {
  let best = { point: line[0], direction: [1, 0] as Point, distance: Infinity };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      dx = b[0] - a[0],
      dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    const q: Point = [a[0] + t * dx, a[1] + t * dy],
      distance = gap(q, point);
    if (distance < best.distance) best = { point: q, direction: unit(dx, dy), distance };
  }
  return best;
}

/** A boundary's direction is a short reach's bearing, not the last wiggle of the source map. */
function boundaryDirection(points: Point[], end: boolean): Point {
  const line = end ? [...points].reverse() : points,
    start = line[0];
  let remaining = 0.06;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      length = gap(a, b);
    if (length >= remaining || i === line.length - 1) {
      const t = Math.min(1, remaining / (length || 1));
      const p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      return end ? unit(start[0] - p[0], start[1] - p[1]) : unit(p[0] - start[0], p[1] - start[1]);
    }
    remaining -= length;
  }
  return [1, 0];
}

function curve(guide: RiverGuide, mapWidth: number, outletDirection?: Point): RiverGuide {
  const last = guide.points.length - 1;
  const indices = [...new Set([0, ...(guide.anchors ?? []), last])].sort((a, b) => a - b);
  const knots = indices.map(i => {
    const point = guide.points[i];
    if (!i || i === last) return point;
    const place = guide.avoid?.find(place => gap(place.point, point) <= 0.08);
    if (!place) return point;
    const before = guide.points[i - 1],
      after = guide.points[i + 1];
    const dx = after[0] - before[0],
      dy = after[1] - before[1];
    const side = dx * (place.point[1] - point[1]) - dy * (place.point[0] - point[0]) < 0 ? -1 : 1;
    const incoming = unit(place.point[0] - guide.points[0][0], place.point[1] - guide.points[0][1]);
    const outgoing = unit(guide.points[last][0] - place.point[0], guide.points[last][1] - place.point[1]);
    const flow = unit(incoming[0] + outgoing[0], incoming[1] + outgoing[1]);
    if (Math.hypot(...flow) < 0.5) return point;
    const distance = gap(place.point, point);
    // Keep the burg on its source bank, at the same distance. The local contact
    // follows the broad flow, not the angle of a much larger FMG cell.
    return [place.point[0] + side * flow[1] * distance, place.point[1] - side * flow[0] * distance] as Point;
  });
  const spans = knots.slice(1).map((p, i) => gap(knots[i], p));
  const tangents = knots.map((p, i): Point => {
    if (!i) return boundaryDirection(guide.points, false);
    if (i === knots.length - 1) return outletDirection ?? boundaryDirection(guide.points, true);
    const a = unit(p[0] - knots[i - 1][0], p[1] - knots[i - 1][1]);
    const b = unit(knots[i + 1][0] - p[0], knots[i + 1][1] - p[1]);
    const along = unit(a[0] + b[0], a[1] + b[1]);
    // At the burg's closest bank point, pass alongside the dry ground, rather than
    // carrying FMG's corner through that point and bending again on either side.
    const place = guide.avoid?.find(place => gap(place.point, p) < 0.2);
    if (!place) return along;
    const tangent = unit(-(p[1] - place.point[1]), p[0] - place.point[0]);
    return tangent[0] * along[0] + tangent[1] * along[1] < 0 ? [-tangent[0], -tangent[1]] : tangent;
  });
  const sample = (factor: number) => {
    const points: Point[] = [knots[0]],
      anchors: number[] = [];
    for (let i = 1; i < knots.length; i++) {
      const a = knots[i - 1],
        b = knots[i],
        u = tangents[i - 1],
        v = tangents[i];
      const incoming = (Math.min(spans[i - 1], spans[i - 2] ?? Infinity, 0.75) * factor) / 3;
      const outgoing = (Math.min(spans[i - 1], spans[i] ?? Infinity, 0.75) * factor) / 3;
      const steps = Math.max(8, Math.min(32, Math.ceil(spans[i - 1] / 0.025)));
      for (let k = 1; k <= steps; k++) {
        if (k === steps) {
          if (gap(points.at(-1)!, b) > 1e-10) points.push(b);
          continue;
        }
        const t = k / steps,
          s = 1 - t;
        const point = [0, 1].map(axis => Math.max(0, Math.min(1, s * s * s * a[axis] + 3 * s * s * t * (a[axis] + incoming * u[axis]) + 3 * s * t * t * (b[axis] - outgoing * v[axis]) + t * t * t * b[axis]))) as Point;
        if (gap(points.at(-1)!, point) > 1e-10) points.push(point);
      }
      if (i + 1 < knots.length) anchors.push(points.length - 1);
    }
    return { ...guide, points, anchors };
  };
  for (const factor of [1, 0.75, 0.5, 0.25]) {
    const result = sample(factor);
    if ((guide.avoid ?? []).every(place => nearest(result.points, place.point).distance * mapWidth >= place.radius - 1e-6)) return result;
  }
  // An unusually constrained bank keeps its safe axis rather than flooding the burg.
  return guide;
}

/** FMG supplies the border bearings and topology. Its interior vertices are not a local riverbed. */
export function riverValleyGuides(guides: RiverGuide[], mapWidth: number): RiverGuide[] {
  const out: RiverGuide[] = [];
  for (const original of guides) {
    let guide = original,
      outletDirection: Point | undefined;
    if (guide.host !== undefined && out[guide.host]) {
      const junction = nearest(out[guide.host].points, guide.points.at(-1)!);
      const points = [...guide.points];
      points[points.length - 1] = junction.point;
      const approach = boundaryDirection(points, true);
      const merging: Point = [approach[0] + junction.direction[0], approach[1] + junction.direction[1]];
      outletDirection = Math.hypot(...merging) > 0.2 ? unit(...merging) : junction.direction;
      guide = { ...guide, points, anchors: guide.anchors?.filter(i => gap(points[i], junction.point) * mapWidth > guide.width * 3), avoid: guide.avoid?.map(place => ({ ...place, radius: Math.min(place.radius, gap(place.point, junction.point) * mapWidth * 0.85) })) };
    }
    out.push(curve(guide, mapWidth, outletDirection));
  }
  return out;
}
