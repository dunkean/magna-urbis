/** Physical curtain runs shared by the studio, lightweight previews and route tracing. */
import type { Enclosure, Point, Shape } from '../../../rust/bridge/urban';
import { polygonArea } from '../gen/core/geom';
import { landGate } from './gatePassage';

export interface WallPiece {
  points: Point[];
  closed: boolean;
  water: boolean;
}

interface SightLines {
  pieces: WallPiece[];
  gates: [Point, Point][];
}

const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
interface Ring {
  pts: Point[];
  cum: number[];
  length: number;
  out: number;
}
function ringOf(path: readonly Point[]): Ring | undefined {
  const pts: Point[] = [];
  for (const p of path) if (Number.isFinite(p.x) && Number.isFinite(p.y) && (!pts.length || dist(pts[pts.length - 1], p) > 1e-6)) pts.push(p);
  while (pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 1e-6) pts.pop();
  if (pts.length < 3) return undefined;
  const cum = [0];
  for (let i = 0; i < pts.length; i++) cum.push(cum[i] + dist(pts[i], pts[(i + 1) % pts.length]));
  // Counter-clockwise rings (positive area) have their outside on the right of each edge.
  return { pts, cum, length: cum[pts.length], out: polygonArea(pts) > 0 ? 1 : -1 };
}
/** Arc length of the point of the ring nearest to p. */
function project(r: Ring, p: Point): { s: number; d: number; tangent: Point } {
  let best = { s: 0, d: Infinity, tangent: { x: 1, y: 0 } };
  for (let i = 0, n = r.pts.length; i < n; i++) {
    const a = r.pts[i],
      b = r.pts[(i + 1) % n],
      dx = b.x - a.x,
      dy = b.y - a.y,
      l2 = dx * dx + dy * dy;
    if (l2 < 1e-12) continue;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)),
      d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
    if (d < best.d) {
      const l = Math.sqrt(l2);
      best = { s: r.cum[i] + t * l, d, tangent: { x: dx / l, y: dy / l } };
    }
  }
  return best;
}
const wrap = (r: Ring, s: number): number => ((s % r.length) + r.length) % r.length;
function pointAt(r: Ring, s: number): Point {
  s = wrap(r, s);
  let lo = 0,
    hi = r.pts.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (r.cum[m] <= s) lo = m;
    else hi = m - 1;
  }
  const a = r.pts[lo],
    b = r.pts[(lo + 1) % r.pts.length],
    l = r.cum[lo + 1] - r.cum[lo],
    t = l > 0 ? (s - r.cum[lo]) / l : 0;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
/** The ring between arc lengths s0 < s1 (s1 may pass the start once). */
function subPath(r: Ring, s0: number, s1: number): Point[] {
  const n = r.pts.length,
    out = [pointAt(r, s0)],
    base = Math.floor(s0 / r.length) * r.length;
  for (let j = 0; j < 3 * n; j++) {
    const v = base + Math.floor(j / n) * r.length + r.cum[j % n];
    if (v > s0 + 1e-6 && v < s1 - 1e-6) out.push(r.pts[j % n]);
    if (v >= s1) break;
  }
  out.push(pointAt(r, s1));
  return out;
}
/** Offset a polyline along the outward normal (mitred joins, bounded). */
function offsetLine(points: readonly Point[], d: number, out: number, closed: boolean): Point[] {
  const n = points.length,
    normals: Point[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = points[i],
      b = points[(i + 1) % n],
      l = dist(a, b) || 1;
    normals.push({ x: (out * (b.y - a.y)) / l, y: (-out * (b.x - a.x)) / l });
  }
  if (!normals.length) return points.slice();
  return points.map((p, i) => {
    const prev = closed ? normals[(i - 1 + segs) % segs] : normals[Math.max(0, i - 1)],
      next = closed ? normals[i % segs] : normals[Math.min(segs - 1, i)];
    let mx = prev.x + next.x,
      my = prev.y + next.y;
    const ml = Math.hypot(mx, my);
    if (ml < 1e-6) {
      mx = next.x;
      my = next.y;
    } else {
      mx /= ml;
      my /= ml;
    }
    const k = d / Math.max(0.4, mx * next.x + my * next.y);
    return { x: p.x + mx * k, y: p.y + my * k };
  });
}

function curtainPlan(e: Enclosure, r: Ring, offset: number, legacy = false) {
  // Water spans: the curtain between the two banks of a water gate stands on arches.
  const cuts: Array<{ a: number; b: number; kind: 'water' | 'shore' | 'gate' }> = [],
    waterEnds: number[] = [];
  for (const g of e.gatehouses ?? [])
    if (['water', 'shore'].includes(g.kind) && g.passage?.length === 2) {
      const sa = project(r, g.passage[0]).s,
        sb = project(r, g.passage[1]).s,
        ab = wrap(r, sb - sa);
      if (ab < 1e-3 || r.length - ab < 1e-3) continue;
      if (g.kind === 'shore' || ab <= r.length / 2) cuts.push({ a: sa, b: sa + ab, kind: g.kind === 'shore' ? 'shore' : 'water' });
      else cuts.push({ a: sb, b: sb + r.length - ab, kind: g.kind === 'shore' ? 'shore' : 'water' });
      waterEnds.push(sa, sb);
    }
  // Land gates: the gatehouse passage (street width + 1) where it crosses both curtain faces, measured along the curtain.
  const inner = e.kind === 'wall' ? -1.5 : -0.75,
    outer = inner + (e.curtain_width_m || (e.kind === 'wall' ? 3 : 1.5));
  const jambs: Shape[] = [];
  const plainEnds: number[] = [];
  e.gates.forEach((gate, i) => {
    const at = project(r, gate);
    if (waterEnds.some(s => Math.min(wrap(r, s - at.s), wrap(r, at.s - s)) < 2)) return;
    const { lo, hi, plain } = landGate(e, i, at.tangent, inner, outer, legacy);
    cuts.push({ a: at.s + lo, b: at.s + hi, kind: 'gate' });
    if (plain && !legacy && e.kind === 'wall') plainEnds.push(at.s + lo, at.s + hi);
  });
  const pieces: WallPiece[] = [],
    gates: [Point, Point][] = [];
  if (!cuts.length) pieces.push({ points: offsetLine(r.pts, offset, r.out, true), closed: true, water: false });
  else {
    const kind = (s: number): 'gate' | 'shore' | 'water' | 'curtain' => {
      let section: 'gate' | 'water' | 'curtain' = 'curtain';
      for (const c of cuts) {
        const t = wrap(r, s - c.a);
        if (t < c.b - c.a) {
          if (c.kind === 'shore') return 'shore';
          if (c.kind === 'gate' || section === 'curtain') section = c.kind;
        }
      }
      return section;
    };
    const marks = [...new Set(cuts.flatMap(c => [wrap(r, c.a), wrap(r, c.b)]).map(s => Math.round(s * 1000) / 1000))].sort((a, b) => a - b);
    const runs: Array<{ a: number; b: number; k: ReturnType<typeof kind> }> = [];
    for (let i = 0; i < marks.length; i++) {
      const a = marks[i],
        b = i + 1 < marks.length ? marks[i + 1] : marks[0] + r.length;
      if (b - a < 1e-3) continue;
      const k = kind((a + b) / 2),
        last = runs[runs.length - 1];
      if (last && last.k === k && Math.abs(last.b - a) < 1e-6) last.b = b;
      else runs.push({ a, b, k });
    }
    if (runs.length > 1) {
      const first = runs[0],
        last = runs[runs.length - 1];
      if (first.k === last.k && Math.abs(last.b - (first.a + r.length)) < 1e-6) {
        first.a = last.a - r.length;
        runs.pop();
      }
    }
    const lines = runs.map(run => offsetLine(subPath(r, run.a, run.b), offset, r.out, false));
    const drawable = (k: ReturnType<typeof kind>): boolean => k === 'water' || k === 'curtain';
    for (const [i, run] of runs.entries()) {
      const line = lines[i];
      if (drawable(run.k)) pieces.push({ points: line, closed: false, water: run.k === 'water' });
      // Cap the masonry beside a simple opening. Work from the surviving
      // runs so merged cuts and shore gaps never get free-standing posts.
      if (run.k === 'curtain' && plainEnds.length) {
        for (const start of [true, false]) {
          const s = start ? run.a : run.b;
          if (!plainEnds.some(t => Math.min(wrap(r, t - s), wrap(r, s - t)) < 0.001)) continue;
          const a = start ? line[0] : line.at(-1)!;
          const b = start ? line[1] : line.at(-2)!;
          const len = dist(a, b);
          if (len < 0.1) continue;
          const dx = (b.x - a.x) / len,
            dy = (b.y - a.y) / len;
          const depth = Math.min(3, len, (run.b - run.a) / 2);
          const h = (outer - inner) / 2;
          const corner = (x: number, y: number) => ({ x: a.x + dx * x - dy * y, y: a.y + dy * x + dx * y });
          jambs.push({ outer: [corner(0, -h), corner(depth, -h), corner(depth, h), corner(0, h)], holes: [] });
        }
      }
      if (run.k !== 'gate') continue;
      const prev = (i + runs.length - 1) % runs.length,
        next = (i + 1) % runs.length;
      const a = drawable(runs[prev].k) ? lines[prev].at(-1)! : line[0],
        b = drawable(runs[next].k) ? lines[next][0] : line.at(-1)!;
      if (dist(a, b) > 1e-3) gates.push([a, b]);
    }
  }
  return { pieces, gates, jambs };
}

export const hasDetail = (e: Enclosure): boolean => !!e.style || (e.curtain_width_m ?? 0) > 0 || !!e.towers_detail?.length;

export function enclosurePlan(e: Enclosure) {
  const ring = ringOf(e.path);
  if (!ring) return undefined;
  const h = e.kind === 'wall' ? 1.5 : 0.75;
  const width = (e.curtain_width_m ?? 0) > 0 ? e.curtain_width_m! : 2 * h;
  const offset = width / 2 - h;
  const lines = curtainPlan(e, ring, offset, !hasDetail(e));
  return { ...lines, width, offset, points: ring.pts };
}

export function enclosureSightLines(e: Enclosure): SightLines {
  return enclosurePlan(e) ?? { pieces: [], gates: [] };
}
