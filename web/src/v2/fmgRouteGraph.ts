import { dist, lerp, type Vec2 } from '../gen/core/geom';
import { segHit } from '../gen/core/pline';
import { GridIndex } from '../gen/geo/spatial';
import { ringContains } from '../render/ringRows';

type Line = { a: Vec2; b: Vec2 };
export interface RouteLine {
  path: Vec2[];
  deck?: boolean;
  source?: string;
  rank: number;
}
export interface RouteNode {
  point: Vec2;
  edges: RouteEdge[];
}
export interface RouteEdge {
  to: RouteNode;
  length: number;
  line?: RouteLine;
}
type Mark = { t: number; node: RouteNode };
interface Segment extends Line {
  id: number;
  line: RouteLine;
  marks: Mark[];
  start: boolean;
  end: boolean;
}

const EPS = 1e-6;
const MODEL_JOIN = 0.1;
const node = (point: Vec2): RouteNode => ({ point, edges: [] });
const box = (a: Vec2, b: Vec2, pad = 0): [number, number, number, number] => [Math.min(a.x, b.x) - pad, Math.min(a.y, b.y) - pad, Math.max(a.x, b.x) + pad, Math.max(a.y, b.y) + pad];

export function project(p: Vec2, a: Vec2, b: Vec2): { distance: number; t: number } {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return { distance: Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy), t };
}

function ringSegments(points: readonly Vec2[], closed: boolean, add: (a: Vec2, b: Vec2) => void): void {
  for (let i = 1; i < points.length; i++) add(points[i - 1], points[i]);
  if (closed && points.length > 2 && dist(points[0], points.at(-1)!) > EPS) add(points.at(-1)!, points[0]);
}

/** Split each road at actual banks. Water rings are even-odd within a group and unioned across groups. */
function waterCuts(groups: Vec2[][][]) {
  const shore = new GridIndex<Line>(32);
  const bounds = groups.map(group => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const ring of group) {
      ringSegments(ring, true, (a, b) => shore.insertSegThin(a, b, { a, b }));
      for (const p of ring) {
        x0 = Math.min(x0, p.x);
        y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x);
        y1 = Math.max(y1, p.y);
      }
    }
    return { x0, y0, x1, y1, group };
  });
  const wet = ({ x, y }: Vec2): boolean => bounds.some(({ x0, y0, x1, y1, group }) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && group.reduce((inside, ring) => inside !== ringContains(ring, x, y), false));
  return {
    dry(a: Vec2, b: Vec2): [number, number][] {
      const cuts = [0, 1];
      shore.forEachIn(...box(a, b), ({ a: p, b: q }) => {
        const hit = segHit(a, b, p, q);
        if (hit && hit.t > EPS && hit.t < 1 - EPS) cuts.push(hit.t);
      });
      cuts.sort((p, q) => p - q);
      const runs: [number, number][] = [];
      for (let i = 1; i < cuts.length; i++) {
        const lo = cuts[i - 1],
          hi = cuts[i];
        if (hi - lo > EPS && !wet(lerp(a, b, (lo + hi) / 2))) runs.push([lo, hi]);
      }
      return runs;
    },
  };
}

/** Intersections and abutments form junctions. Adjacent axes within survey precision may transfer between their own
 * points, and the renderer can omit the transfer from its ink. A deck only joins other lines at its landings. */
export function routeGraph(lines: readonly RouteLine[], walls: readonly { points: readonly Vec2[]; closed: boolean }[], water: Vec2[][][]) {
  const wallsAt = new GridIndex<Line>(32);
  for (const { points, closed } of walls) ringSegments(points, closed, (a, b) => wallsAt.insertSegThin(a, b, { a, b }));
  const wallHits = (a: Vec2, b: Vec2): [number, number][] =>
    wallsAt.query(...box(a, b, EPS)).flatMap<[number, number]>(w => {
      const hit = segHit(a, b, w.a, w.b);
      if (hit) return [[hit.t, hit.t]];
      const overlap = [w.a, w.b]
        .map(p => project(p, a, b))
        .filter(p => p.distance <= EPS)
        .map(p => p.t);
      if (project(a, w.a, w.b).distance <= EPS) overlap.push(0);
      if (project(b, w.a, w.b).distance <= EPS) overlap.push(1);
      return overlap.length ? [[Math.min(...overlap), Math.max(...overlap)]] : [];
    });
  const blocked = (a: Vec2, b: Vec2): boolean => wallHits(a, b).length > 0;
  const { dry } = waterCuts(water);
  const dryJoin = (a: Vec2, b: Vec2): boolean => dry(a, b).some(([lo, hi]) => lo === 0 && hi === 1);
  const index = new GridIndex<Segment>(32);
  const segments: Segment[] = [];
  const connect = (a: RouteNode, b: RouteNode, line?: RouteLine): void => {
    if (a === b) return;
    const length = dist(a.point, b.point);
    a.edges.push({ to: b, length, line });
    b.edges.push({ to: a, length, line });
  };
  for (const line of lines) {
    let previous: RouteNode | undefined;
    for (let i = 1; i < line.path.length; i++) {
      const a = line.path[i - 1],
        b = line.path[i];
      const length = dist(a, b);
      if (length <= EPS) continue;
      const prior = previous;
      previous = undefined;
      let spans: [number, number][] = line.deck ? [[0, 1]] : dry(a, b);
      // Do not turn two sides of a cut into a near junction.
      const pad = MODEL_JOIN / length;
      for (const [from, to] of wallHits(a, b)) {
        spans = spans
          .flatMap(
            ([lo, hi]) =>
              [
                [lo, Math.min(hi, from - pad)],
                [Math.max(lo, to + pad), hi],
              ] as [number, number][],
          )
          .filter(([lo, hi]) => hi - lo > EPS);
      }
      for (const [lo, hi] of spans) {
        const from = lo === 0 ? (prior ?? node(a)) : node(lerp(a, b, lo));
        const to = node(hi === 1 ? b : lerp(a, b, hi));
        const segment = {
          a: from.point,
          b: to.point,
          line,
          id: segments.length,
          start: lo === 0 && i === 1,
          end: hi === 1 && i === line.path.length - 1,
          marks: [
            { t: 0, node: from },
            { t: 1, node: to },
          ],
        };
        index.insertSegThin(segment.a, segment.b, segment);
        segments.push(segment);
        if (hi === 1) previous = to;
      }
    }
  }
  const at = (s: Segment, t: number): RouteNode => {
    const mark = s.marks.find(m => Math.abs(m.t - t) < EPS);
    if (mark) return mark.node;
    const vertex = node(lerp(s.a, s.b, t));
    s.marks.push({ t, node: vertex });
    return vertex;
  };
  const landing = (s: Segment, t: number): boolean => (s.start && t <= EPS) || (s.end && t >= 1 - EPS);
  const junction = (s: Segment, t: number, other: Segment, u: number): void => {
    if ((s.line.deck && !landing(s, t)) || (other.line.deck && !landing(other, u))) return;
    connect(at(s, t), at(other, u));
  };
  const contact = (s: Segment, other: Segment): void => {
    for (const t of [0, 1]) {
      const p = t ? s.b : s.a;
      const { distance, t: u } = project(p, other.a, other.b);
      const q = lerp(other.a, other.b, u);
      if (distance <= EPS || (distance <= MODEL_JOIN && landing(s, t) && !blocked(p, q) && (s.line.deck || other.line.deck || dryJoin(p, q)))) junction(s, t, other, u);
    }
  };
  for (const s of segments)
    index.forEachIn(...box(s.a, s.b, MODEL_JOIN), other => {
      if (other.id <= s.id || s.line === other.line) return;
      const hit = segHit(s.a, s.b, other.a, other.b);
      if (hit) junction(s, hit.t, other, hit.u);
      else {
        contact(s, other);
        contact(other, s);
      }
    });

  return {
    segments,
    anchors(p: Vec2, reach: number): { node: RouteNode; distance: number }[] {
      const candidates = index.queryPt(p, reach).flatMap(s => {
        if (s.line.deck) return [];
        const { distance, t } = project(p, s.a, s.b);
        const q = lerp(s.a, s.b, t);
        return distance <= reach && (distance <= EPS || (!blocked(p, q) && dryJoin(p, q))) ? [{ s, t, distance }] : [];
      });
      const nearest = candidates.reduce((d, candidate) => Math.min(d, candidate.distance), Infinity);
      return candidates.filter(candidate => candidate.distance <= nearest + 6).map(({ s, t, distance }) => ({ node: at(s, t), distance }));
    },
    finish(): void {
      for (const s of segments) {
        const marks = s.marks.sort((a, b) => a.t - b.t);
        for (let i = 1; i < marks.length; i++) connect(marks[i - 1].node, marks[i].node, s.line);
      }
    },
  };
}
