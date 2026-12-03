import type { FillRule, LineCap, LineJoin, PathGeometry } from './contract';
import { resolveFillRings } from '../../vendor/polygonClipping';
import { earcut } from '../cityGlEarcut';

export const SEGMENT_STRIDE = 6; // ax, ay, bx, by, length at a, flags
export const CONTOUR_STRIDE = 8; // endpoints and their shared extrusion normals
export const DISC_STRIDE = 4; // x, y, length, flags
export const JOIN_STRIDE = 8; // previous xy, vertex xy, next xy, length, kind (1 bevel, 2 miter)
export const STROKE_START = 1;
export const STROKE_END = 2;
export const STROKE_CLOSED = 4;
export const STROKE_DOT = 8;

export interface StrokeOptions {
  width: number;
  cap: LineCap;
  join: LineJoin;
  miterLimit: number;
  contourLine?: true;
}
export interface StrokeGeometry {
  readonly segments: Float32Array;
  readonly discs: Float32Array;
  readonly joins: Float32Array;
  /** Plain join triangles, x,y,length per vertex. The GPU can instead extrude `joins` in device space. */
  readonly triangles: Float32Array;
}

class Floats {
  private data = new Float32Array(96);
  private size = 0;
  push(...values: number[]): void {
    if (this.size + values.length > this.data.length) {
      const next = new Float32Array(Math.max(this.data.length * 2, this.size + values.length));
      next.set(this.data);
      this.data = next;
    }
    this.data.set(values, this.size);
    this.size += values.length;
  }
  done(): Float32Array {
    return this.data.slice(0, this.size);
  }
}

/** Signed fans deliberately retain orientation: stencil winding removes holes and overlaps. */
export function fillFans(geometry: PathGeometry): Float32Array {
  const { points: p, starts } = geometry;
  let count = 0;
  for (let s = 0; s + 1 < starts.length; s++) count += Math.max(0, starts[s + 1] - starts[s] - 2);
  const out = new Float32Array(count * 6);
  let k = 0;
  for (let s = 0; s + 1 < starts.length; s++) {
    const a = starts[s] * 2;
    for (let i = starts[s] + 1; i + 1 < starts[s + 1]; i++) {
      out[k++] = p[a];
      out[k++] = p[a + 1];
      out[k++] = p[i * 2];
      out[k++] = p[i * 2 + 1];
      out[k++] = p[i * 2 + 2];
      out[k++] = p[i * 2 + 3];
    }
  }
  return out;
}

/** Fill rules a mesh is asked for: bit 1 evenodd, bit 2 nonzero. */
export const EVENODD = 1;
export const NONZERO = 2;
export const ruleBit = (rule: FillRule): number => (rule === 'evenodd' ? EVENODD : NONZERO);
/** Rules plain triangles are exact for: both, or the one rule asked for when the two disagree. */
export type SolidRule = FillRule | 'both';
/**
 * A fill as triangles.
 * - `solid` set: plain triangles that cover every inside point of that rule exactly once, painted without the stencil
 *   (replay.ts).
 * - `solid` undefined: stencil winding triangles, exact for any rule. Each ring adds its own winding: earcut triangles
 *   oriented like the ring when the ring is simple, its fan otherwise. Only the ring's inside is touched, where a fan
 *   from one vertex of a long coastline sweeps the samples of its whole hull many times over.
 */
export interface FillMesh {
  readonly data: Float32Array;
  readonly solid?: SolidRule;
  /** Winding triangles stay inside their rings (no fan): the cover can draw them instead of the bounding box. */
  readonly compact?: boolean;
}
/** Debug tally (test hook, through the geometry worker): paths and rings by the mesh they got, vertices in brackets.
 * Off unless the request asks for it (setFillDiagnostics). */
export const fillDiagnostics: Record<string, number> = {};
let diagnosticsOn = false;
export const setFillDiagnostics = (on: boolean): void => {
  diagnosticsOn = on;
};
const tally = (key: string, vertices: number): void => {
  if (!diagnosticsOn) return;
  fillDiagnostics[key] = (fillDiagnostics[key] ?? 0) + 1;
  fillDiagnostics[key + ' [vertices]'] = (fillDiagnostics[key + ' [vertices]'] ?? 0) + vertices;
};

/** Work beyond which a path keeps its plain fans (grid cells, segment pairs and containment tests: about 10 ms). */
const FILL_WORK = 8_000_000;

const orient = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
/** c lies on the closed segment ab, given orient(a, b, c) = 0. */
const within = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean => Math.min(ax, bx) <= cx && cx <= Math.max(ax, bx) && Math.min(ay, by) <= cy && cy <= Math.max(ay, by);

/**
 * The triangles of a fill, made once at preparation (the geometry worker). `solid` false: the plain fans (`fillFans`).
 * Rings that neither cross nor touch (other than at shared vertices) nest: the fill rule picks the faces between a ring and its direct children, and
 * earcut triangulates each face with the children as holes (`solid`). Otherwise each ring gets its own winding
 * triangles (see FillMesh). Every vertex is a path vertex and every edge a path edge, so coverage under MSAA matches
 * the stencil fans sample for sample.
 */
export function fillMesh(geometry: PathGeometry, solid = true, rules = EVENODD | NONZERO): FillMesh {
  if (!solid) return { data: fillFans(geometry) };
  const { points: p, starts } = geometry;
  // Rings: distinct consecutive vertices, the closing duplicate dropped. Fewer than three cover nothing.
  const ringStart: number[] = [],
    ids: number[] = [];
  for (let s = 0; s + 1 < starts.length; s++) {
    const from = ids.length;
    for (let i = starts[s]; i < starts[s + 1]; i++) {
      const last = ids.length > from ? ids[ids.length - 1] : -1;
      if (last < 0 || p[i * 2] !== p[last * 2] || p[i * 2 + 1] !== p[last * 2 + 1]) ids.push(i);
    }
    if (ids.length - from > 1 && p[ids[from] * 2] === p[ids[ids.length - 1] * 2] && p[ids[from] * 2 + 1] === p[ids[ids.length - 1] * 2 + 1]) ids.pop();
    if (ids.length - from < 3) ids.length = from;
    else ringStart.push(from);
  }
  const rings = ringStart.length,
    edges = ids.length;
  if (!rings) return { data: new Float32Array(0), solid: 'both' };
  ringStart.push(edges);
  // Edge e joins ids[e] to ids[next[e]], the following vertex of its ring.
  const next = new Uint32Array(edges),
    ringOf = new Uint32Array(edges);
  for (let r = 0; r < rings; r++)
    for (let e = ringStart[r]; e < ringStart[r + 1]; e++) {
      next[e] = e + 1 < ringStart[r + 1] ? e + 1 : ringStart[r];
      ringOf[e] = r;
    }
  const contacts = edgeContacts(p, ids, next, ringOf, rings, geometry.bbox);
  if (!contacts) {
    tally('fans (budget)', edges);
    return { data: fillFans(geometry) };
  }
  const { crossed, between, touches } = contacts;
  // Signed area and box of each ring.
  const area = new Float64Array(rings),
    box = new Float64Array(rings * 4);
  for (let r = 0; r < rings; r++) {
    let sum = 0,
      x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let e = ringStart[r]; e < ringStart[r + 1]; e++) {
      const a = ids[e] * 2,
        b = ids[next[e]] * 2;
      sum += p[a] * p[b + 1] - p[b] * p[a + 1];
      x0 = Math.min(x0, p[a]);
      y0 = Math.min(y0, p[a + 1]);
      x1 = Math.max(x1, p[a]);
      y1 = Math.max(y1, p[a + 1]);
    }
    area[r] = sum / 2;
    box[r * 4] = x0;
    box[r * 4 + 1] = y0;
    box[r * 4 + 2] = x1;
    box[r * 4 + 3] = y1;
  }
  if (between < 2 && !crossed.some(touch => touch > 1)) {
    const faces = nestedFaces(p, ids, next, ringStart, area, box, rules, touches);
    if (faces) {
      tally(`solid ${faces.solid}`, edges);
      return faces;
    }
  }
  // Resolve compound shore and land boundaries once in the worker. Accumulating signed windings
  // through intersections preserves islands and holes even when several opposite rings overlap.
  if ((rules === EVENODD || rules === NONZERO) && edges <= 32768 && rings <= 512) {
    const rule = rules === EVENODD ? 'evenodd' : 'nonzero';
    const contours = Array.from({ length: rings }, (_, r) => ids.slice(ringStart[r], ringStart[r + 1]).map(i => [p[i * 2], p[i * 2 + 1]]));
    try {
      const result = resolveFillRings(contours, rule);
      const vertices: number[] = [];
      for (const polygon of result) {
        const coords: number[] = [],
          holes: number[] = [];
        let expected = 0;
        for (const ring of polygon) {
          if (coords.length) holes.push(coords.length / 2);
          let area = 0;
          for (let i = 0; i + 1 < ring.length; i++) {
            coords.push(ring[i][0], ring[i][1]);
            area += orient(ring[0][0], ring[0][1], ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]);
          }
          expected += holes.length ? -Math.abs(area) : Math.abs(area);
        }
        const mesh = triangulate(coords, holes);
        let covered = 0;
        for (let i = 0; i < mesh.length; i += 6) covered += Math.abs(orient(mesh[i], mesh[i + 1], mesh[i + 2], mesh[i + 3], mesh[i + 4], mesh[i + 5]));
        if (Math.abs(covered - expected) > 1e-6 * expected) throw new Error('Ambiguous fill area');
        for (const v of mesh) vertices.push(v);
      }
      tally('solid crossing', edges);
      return { data: new Float32Array(vertices), solid: rule };
    } catch {
      // A numerically ambiguous intersection retains the original winding geometry.
    }
  }
  // Winding triangles ring by ring.
  const out: number[] = [],
    coords: number[] = [];
  let compact = true;
  for (let r = 0; r < rings; r++) {
    const from = ringStart[r],
      to = ringStart[r + 1],
      sign = Math.sign(area[r]);
    let done = false;
    if (crossed[r] < 2 && sign) {
      coords.length = 0;
      for (let e = from; e < to; e++) coords.push(p[ids[e] * 2], p[ids[e] * 2 + 1]);
      const t = triangulate(coords, []);
      let sum = 0;
      for (let i = 0; i < t.length; i += 6) sum += Math.abs(orient(t[i], t[i + 1], t[i + 2], t[i + 3], t[i + 4], t[i + 5]));
      if (Math.abs(sum / 2 - Math.abs(area[r])) <= 1e-6 * Math.abs(area[r])) {
        for (let i = 0; i < t.length; i += 6) {
          // Each triangle turns like its ring: INCR or DECR as the ring's fan would.
          const flip = Math.sign(orient(t[i], t[i + 1], t[i + 2], t[i + 3], t[i + 4], t[i + 5])) !== sign;
          out.push(t[i], t[i + 1], flip ? t[i + 4] : t[i + 2], flip ? t[i + 5] : t[i + 3], flip ? t[i + 2] : t[i + 4], flip ? t[i + 3] : t[i + 5]);
        }
        done = true;
      }
    }
    tally(done ? 'winding rings' : crossed[r] === 2 ? 'fan rings (self-crossing)' : 'fan rings (earcut)', to - from);
    if (done) continue;
    compact = false;
    const a = ids[from] * 2;
    for (let e = from + 1; e + 1 < to; e++) out.push(p[a], p[a + 1], p[ids[e] * 2], p[ids[e] * 2 + 1], p[ids[e + 1] * 2], p[ids[e + 1] * 2 + 1]);
  }
  return { data: new Float32Array(out), compact };
}

/**
 * Earcut as flat x,y triangles, with the collinear ring vertices it drops put back. Earcut never cuts a zero-area ear, so
 * it removes the vertices along a straight run of a ring; a neighbouring fill that keeps them would meet the long edge at
 * T-junctions, where snapped rasterization flips samples along the shared line. Each triangle edge that skipped ring
 * vertices is split at them again (fan from the opposite corner, or from the centroid when two edges need it).
 */
function triangulate(coords: number[], holes: number[]): number[] {
  const tris = earcut(coords, holes),
    n = coords.length / 2,
    starts = [0, ...holes, n],
    ringFrom = new Int32Array(n),
    ringTo = new Int32Array(n);
  for (let k = 0; k + 1 < starts.length; k++)
    for (let i = starts[k]; i < starts[k + 1]; i++) {
      ringFrom[i] = starts[k];
      ringTo[i] = starts[k + 1];
    }
  const step = (i: number, d: number): number => (i + d >= ringTo[i] ? ringFrom[i] : i + d < ringFrom[i] ? ringTo[i] - 1 : i + d);
  const onSegment = (u: number, v: number, w: number): boolean => {
    const ux = coords[u * 2],
      uy = coords[u * 2 + 1],
      vx = coords[v * 2],
      vy = coords[v * 2 + 1],
      wx = coords[w * 2],
      wy = coords[w * 2 + 1];
    return orient(ux, uy, vx, vy, wx, wy) === 0 && (wx - ux) * (vx - wx) + (wy - uy) * (vy - wy) > 0;
  };
  // Ring vertices strictly inside the edge u-v, in order from u: the straight run the edge stands for, if any.
  const skipped = (u: number, v: number): number[] => {
    if (ringFrom[u] !== ringFrom[v]) return [];
    for (const d of [1, -1]) {
      const run: number[] = [];
      let w = step(u, d);
      for (; w !== v && onSegment(u, v, w) && run.length < n; w = step(w, d)) run.push(w);
      if (w === v) return run;
    }
    return [];
  };
  const out: number[] = [];
  const point = (i: number): void => void out.push(coords[i * 2], coords[i * 2 + 1]);
  for (let t = 0; t < tris.length; t += 3) {
    const corners = [tris[t], tris[t + 1], tris[t + 2]],
      runs = corners.map((u, k) => skipped(u, corners[(k + 1) % 3])),
      split = runs.filter(run => run.length).length;
    if (!split) for (const i of corners) point(i);
    else if (split === 1) {
      const k = runs.findIndex(run => run.length),
        chain = [corners[k], ...runs[k], corners[(k + 1) % 3]],
        apex = corners[(k + 2) % 3];
      for (let i = 0; i + 1 < chain.length; i++) {
        point(chain[i]);
        point(chain[i + 1]);
        point(apex);
      }
    } else {
      const chain = corners.flatMap((u, k) => [u, ...runs[k]]),
        gx = (coords[corners[0] * 2] + coords[corners[1] * 2] + coords[corners[2] * 2]) / 3,
        gy = (coords[corners[0] * 2 + 1] + coords[corners[1] * 2 + 1] + coords[corners[2] * 2 + 1]) / 3;
      for (let i = 0; i < chain.length; i++) {
        point(chain[i]);
        point(chain[(i + 1) % chain.length]);
        out.push(gx, gy);
      }
    }
  }
  return out;
}

/**
 * Contacts between edges, found in a uniform grid of about one edge per cell: `crossed[r]` 1 when ring r touches itself
 * at a vertex, 2 when its own edges cross or overlap; `between` the same between two rings. A touch at a shared vertex
 * where the two boundaries pass through each other is a crossing. `touches`: the shared vertices ("x,y"). Null past
 * the budget.
 */
function edgeContacts(p: Float32Array, ids: number[], next: Uint32Array, ringOf: Uint32Array, rings: number, bbox: PathGeometry['bbox']): { crossed: Uint8Array; between: number; touches: Set<string> } | null {
  const edges = ids.length,
    crossed = new Uint8Array(rings),
    touches = new Set<string>(),
    // Ring visits (ids positions) at each shared vertex.
    visits = new Map<string, Set<number>>();
  let between = 0,
    work = 0;
  // 0: none, 1: the edges share an end point, 2: any other contact; adjacent edges count only when they fold back.
  const contact = (e: number, f: number): number => {
    const a = ids[e] * 2,
      b = ids[next[e]] * 2,
      c = ids[f] * 2,
      d = ids[next[f]] * 2;
    const ax = p[a],
      ay = p[a + 1],
      bx = p[b],
      by = p[b + 1],
      cx = p[c],
      cy = p[c + 1],
      dx = p[d],
      dy = p[d + 1];
    if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx) || Math.max(ay, by) < Math.min(cy, dy) || Math.max(cy, dy) < Math.min(ay, by)) return 0;
    const ef = next[e] === f,
      fe = next[f] === e;
    if (ef || fe) {
      // Adjacent edges share one vertex (both ends in a triangle ring): only a fold back along the same line overlaps.
      const fold = (ux: number, uy: number, vx: number, vy: number, wx: number, wy: number): boolean => orient(ux, uy, vx, vy, wx, wy) === 0 && (vx - ux) * (wx - vx) + (vy - uy) * (wy - vy) < 0;
      return (ef && fold(ax, ay, bx, by, dx, dy)) || (fe && fold(cx, cy, dx, dy, bx, by)) ? 2 : 0;
    }
    const d1 = orient(cx, cy, dx, dy, ax, ay),
      d2 = orient(cx, cy, dx, dy, bx, by),
      d3 = orient(ax, ay, bx, by, cx, cy),
      d4 = orient(ax, ay, bx, by, dx, dy);
    if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 2;
    const touch = (d1 === 0 && within(cx, cy, dx, dy, ax, ay)) || (d2 === 0 && within(cx, cy, dx, dy, bx, by)) || (d3 === 0 && within(ax, ay, bx, by, cx, cy)) || (d4 === 0 && within(ax, ay, bx, by, dx, dy));
    if (!touch) return 0;
    // A shared end point and nothing else is a vertex touch; collinear edges from it overlap when they leave it the same way.
    const [vx, vy, ox, oy, qx, qy] = ax === cx && ay === cy ? [ax, ay, bx, by, dx, dy] : ax === dx && ay === dy ? [ax, ay, bx, by, cx, cy] : bx === cx && by === cy ? [bx, by, ax, ay, dx, dy] : bx === dx && by === dy ? [bx, by, ax, ay, cx, cy] : [NaN, NaN, 0, 0, 0, 0];
    if (vx !== vx) return 2;
    return d1 === 0 && d2 === 0 && (ox - vx) * (qx - vx) + (oy - vy) * (qy - vy) > 0 ? 2 : 1;
  };
  const [x0, y0, x1, y1] = bbox,
    w = Math.max(x1 - x0, 1e-30),
    h = Math.max(y1 - y0, 1e-30),
    side = Math.sqrt((w * h) / edges) || 1,
    nx = Math.max(1, Math.min(2048, Math.ceil(w / side))),
    ny = Math.max(1, Math.min(2048, Math.ceil(h / side))),
    sx = nx / w,
    sy = ny / h;
  const range = new Int32Array(4);
  const cellRange = (e: number): void => {
    const a = ids[e] * 2,
      b = ids[next[e]] * 2;
    range[0] = Math.min(nx - 1, Math.max(0, Math.floor((Math.min(p[a], p[b]) - x0) * sx)));
    range[1] = Math.min(ny - 1, Math.max(0, Math.floor((Math.min(p[a + 1], p[b + 1]) - y0) * sy)));
    range[2] = Math.min(nx - 1, Math.max(0, Math.floor((Math.max(p[a], p[b]) - x0) * sx)));
    range[3] = Math.min(ny - 1, Math.max(0, Math.floor((Math.max(p[a + 1], p[b + 1]) - y0) * sy)));
  };
  const counts = new Uint32Array(nx * ny + 1);
  for (let e = 0; e < edges; e++) {
    cellRange(e);
    work += (range[2] - range[0] + 1) * (range[3] - range[1] + 1);
    if (work > FILL_WORK) return null;
    for (let j = range[1]; j <= range[3]; j++) for (let i = range[0]; i <= range[2]; i++) counts[j * nx + i + 1]++;
  }
  for (let c = 1; c < counts.length; c++) counts[c] += counts[c - 1];
  const cells = new Uint32Array(counts[nx * ny]),
    fill = counts.slice(0, nx * ny);
  for (let e = 0; e < edges; e++) {
    cellRange(e);
    for (let j = range[1]; j <= range[3]; j++) for (let i = range[0]; i <= range[2]; i++) cells[fill[j * nx + i]++] = e;
  }
  for (let c = 0; c < nx * ny; c++) {
    const from = counts[c],
      to = counts[c + 1];
    work += ((to - from) * (to - from - 1)) / 2;
    if (work > FILL_WORK) return null;
    for (let i = from; i < to; i++)
      for (let j = i + 1; j < to; j++) {
        const e = cells[i],
          f = cells[j],
          r = ringOf[e];
        if (r === ringOf[f] ? crossed[r] === 2 : between === 2) continue;
        const kind = contact(e, f);
        if (!kind) continue;
        if (r === ringOf[f]) crossed[r] = Math.max(crossed[r], kind);
        else between = Math.max(between, kind);
        if (kind !== 1) continue;
        // The shared end point and the visits of both rings there.
        for (const g of [e, f])
          for (const k of [g, next[g]])
            for (const h of [e, f])
              for (const l of [h, next[h]])
                if (h !== g && p[ids[k] * 2] === p[ids[l] * 2] && p[ids[k] * 2 + 1] === p[ids[l] * 2 + 1]) {
                  const key = p[ids[k] * 2] + ',' + p[ids[k] * 2 + 1];
                  let set = visits.get(key);
                  if (!set) visits.set(key, (set = new Set()));
                  set.add(k);
                }
      }
  }
  // At a shared vertex, two visits whose edge sectors interleave pass through each other: a crossing.
  const dir = (k: number, to: number): [number, number] => [p[ids[to] * 2] - p[ids[k] * 2], p[ids[to] * 2 + 1] - p[ids[k] * 2 + 1]];
  const cross = (a: [number, number], b: [number, number]): number => a[0] * b[1] - a[1] * b[0];
  const previous = (k: number): number => {
    if (k > 0 && ringOf[k - 1] === ringOf[k]) return k - 1;
    let last = k;
    while (last + 1 < edges && ringOf[last + 1] === ringOf[k]) last++;
    return last;
  };
  for (const [key, set] of visits) {
    touches.add(key);
    const list = [...set];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i],
          b = list[j],
          u1 = dir(a, previous(a)),
          u2 = dir(a, next[a]),
          w1 = dir(b, previous(b)),
          w2 = dir(b, next[b]);
        // A shared direction is an overlap.
        const same = (x: [number, number], y: [number, number]): boolean => cross(x, y) === 0 && x[0] * y[0] + x[1] * y[1] > 0;
        let crossing = same(u1, w1) || same(u1, w2) || same(u2, w1) || same(u2, w2);
        if (!crossing) {
          const convex = cross(u1, u2) >= 0;
          const inside = (w: [number, number]): boolean => (convex ? cross(u1, w) > 0 && cross(w, u2) > 0 : cross(u1, w) > 0 || cross(w, u2) > 0);
          crossing = inside(w1) !== inside(w2);
        }
        if (!crossing) continue;
        if (ringOf[a] === ringOf[b]) crossed[ringOf[a]] = 2;
        else between = 2;
      }
  }
  return { crossed, between, touches };
}

/** A ring whose box spans more grid cells than this is listed once, with the rings every query checks (nestedFaces). */
const WIDE_RING_CELLS = 16;

/** Exact faces of rings that neither cross nor touch except at shared vertices: they nest, and a ring's parent is the
 * smallest larger ring around one of its vertices no other ring shares. Null when earcut loses area, when the rules asked for disagree, or past the budget.
 * The parent search reads only the rings listed in the vertex's grid cell and the few wide ones, not every larger
 * ring: thousands of rings stay near linear instead of quadratic. */
function nestedFaces(p: Float32Array, ids: number[], next: Uint32Array, ringStart: number[], area: Float64Array, box: Float64Array, rules: number, touches: Set<string>): { data: Float32Array; solid: SolidRule } | null {
  const rings = area.length;
  let work = 0;
  const order = Array.from({ length: rings }, (_, r) => r).sort((a, b) => Math.abs(area[a]) - Math.abs(area[b]));
  const parent = new Int32Array(rings).fill(-1);
  // Grid over the rings' boxes; each list holds ranks in `order`, ascending (rings are added smallest first).
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let r = 0; r < rings; r++) {
    minX = Math.min(minX, box[r * 4]);
    minY = Math.min(minY, box[r * 4 + 1]);
    maxX = Math.max(maxX, box[r * 4 + 2]);
    maxY = Math.max(maxY, box[r * 4 + 3]);
  }
  const side = Math.max(1, Math.min(64, Math.ceil(Math.sqrt(rings)))),
    cellW = (maxX - minX) / side || 1,
    cellH = (maxY - minY) / side || 1;
  const column = (x: number): number => Math.max(0, Math.min(side - 1, Math.floor((x - minX) / cellW))),
    row = (y: number): number => Math.max(0, Math.min(side - 1, Math.floor((y - minY) / cellH)));
  const cells: number[][] = Array.from({ length: side * side }, () => []),
    wide: number[] = [];
  for (let k = 0; k < rings; k++) {
    const o = order[k],
      x0 = column(box[o * 4]),
      x1 = column(box[o * 4 + 2]),
      y0 = row(box[o * 4 + 1]),
      y1 = row(box[o * 4 + 3]);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > WIDE_RING_CELLS) wide.push(k);
    else for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells[y * side + x].push(k);
    work += 1 + (x1 - x0 + 1) * (y1 - y0 + 1);
  }
  /** The lowest rank above `k` and below `limit` of a ring of `list` strictly around (px, py); `limit` when none. */
  const around = (list: number[], k: number, px: number, py: number, limit: number): number => {
    let lo = 0,
      hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid] <= k) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < list.length && list[i] < limit; i++) {
      const o = order[list[i]];
      work++;
      if (px <= box[o * 4] || px >= box[o * 4 + 2] || py <= box[o * 4 + 1] || py >= box[o * 4 + 3]) continue;
      let inside = false;
      for (let e = ringStart[o]; e < ringStart[o + 1]; e++) {
        const a = ids[e] * 2,
          b = ids[next[e]] * 2;
        if (p[a + 1] > py !== p[b + 1] > py && px < p[a] + ((py - p[a + 1]) * (p[b] - p[a])) / (p[b + 1] - p[a + 1])) inside = !inside;
      }
      work += ringStart[o + 1] - ringStart[o];
      if (inside) return list[i];
    }
    return limit;
  };
  for (let k = 0; k < rings; k++) {
    const r = order[k];
    // A vertex no other ring shares lies strictly inside or outside every other ring.
    let v = -1;
    for (let e = ringStart[r]; e < ringStart[r + 1] && v < 0; e++) if (!touches.has(p[ids[e] * 2] + ',' + p[ids[e] * 2 + 1])) v = ids[e] * 2;
    if (v < 0) return null;
    const px = p[v],
      py = p[v + 1];
    const nearest = around(wide, k, px, py, around(cells[row(py) * side + column(px)], k, px, py, rings));
    if (nearest < rings) parent[r] = order[nearest];
    if (work > FILL_WORK) return null;
  }
  // Depth and winding just inside each ring, parents first. Where the two rules disagree, the mesh serves the one asked.
  const depth = new Int32Array(rings),
    winding = new Int32Array(rings),
    filled = new Uint8Array(rings),
    children: number[][] = Array.from({ length: rings }, () => []);
  let agree = true;
  for (let k = rings - 1; k >= 0; k--) {
    const r = order[k],
      up = parent[r];
    depth[r] = (up >= 0 ? depth[up] : 0) + 1;
    winding[r] = (up >= 0 ? winding[up] : 0) + (area[r] > 0 ? 1 : -1);
    const odd = (depth[r] & 1) === 1,
      nonzero = winding[r] !== 0;
    if (odd !== nonzero) agree = false;
    filled[r] = (rules & EVENODD ? odd : nonzero) ? 1 : 0;
    if (up >= 0) children[up].push(r);
  }
  if (!agree && rules === (EVENODD | NONZERO)) return null;
  // Each filled face: its ring with its direct children as holes. The triangles must cover the face's area exactly.
  const out: number[] = [],
    coords: number[] = [],
    holes: number[] = [];
  for (let r = 0; r < rings; r++) {
    if (!filled[r]) continue;
    coords.length = holes.length = 0;
    let expected = Math.abs(area[r]);
    for (const ring of [r, ...children[r]]) {
      if (ring !== r) {
        holes.push(coords.length / 2);
        expected -= Math.abs(area[ring]);
      }
      for (let e = ringStart[ring]; e < ringStart[ring + 1]; e++) {
        coords.push(p[ids[e] * 2], p[ids[e] * 2 + 1]);
      }
    }
    const t = triangulate(coords, holes);
    let sum = 0;
    for (let i = 0; i < t.length; i += 6) {
      sum += Math.abs(orient(t[i], t[i + 1], t[i + 2], t[i + 3], t[i + 4], t[i + 5])) / 2;
      out.push(t[i], t[i + 1], t[i + 2], t[i + 3], t[i + 4], t[i + 5]);
    }
    if (Math.abs(sum - expected) > 1e-6 * Math.abs(area[r])) return null;
  }
  return { data: new Float32Array(out), solid: agree ? 'both' : rules & EVENODD ? 'evenodd' : 'nonzero' };
}

export function strokeSegments(geometry: PathGeometry, options: StrokeOptions, paintTriangles = true): StrokeGeometry {
  const segments = new Floats(),
    discs = new Floats(),
    joins = new Floats(),
    triangles = new Floats();
  const { points: p, starts, closed } = geometry,
    hw = options.width / 2;
  if (!(hw > 0) || !Number.isFinite(hw)) return { segments: segments.done(), discs: discs.done(), joins: joins.done(), triangles: triangles.done() };
  for (let s = 0; s + 1 < starts.length; s++) {
    // Collapse repeated vertices without allocating point objects. Keep one point for cap dots.
    const ids = new Uint32Array(starts[s + 1] - starts[s]);
    let n = 0;
    for (let i = starts[s]; i < starts[s + 1]; i++) {
      if (!n || p[i * 2] !== p[ids[n - 1] * 2] || p[i * 2 + 1] !== p[ids[n - 1] * 2 + 1]) ids[n++] = i;
    }
    const ring = closed[s] !== 0;
    if (ring && n > 1 && p[ids[0] * 2] === p[ids[n - 1] * 2] && p[ids[0] * 2 + 1] === p[ids[n - 1] * 2 + 1]) n--;
    if (!n) continue;
    if (n === 1) {
      if (options.contourLine) continue;
      const x = p[ids[0] * 2],
        y = p[ids[0] * 2 + 1];
      if (options.cap === 'round') discs.push(x, y, 0, STROKE_DOT);
      else if (options.cap === 'square') segments.push(x, y, x, y, 0, STROKE_START | STROKE_END | STROKE_DOT);
      continue;
    }
    if (options.contourLine) {
      // Adjacent quads share the same end edge; their translucent AA fringes meet exactly at bends.
      const normals = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const a = ids[!ring && i === 0 ? i : (i + n - 1) % n] * 2,
          b = ids[i] * 2,
          c = ids[!ring && i === n - 1 ? i : (i + 1) % n] * 2;
        const before = !ring && i === 0 && geometry.neighbours;
        const after = !ring && i === n - 1 && geometry.neighbours;
        const ux = p[b] - (before ? before[s * 4] : p[a]),
          uy = p[b + 1] - (before ? before[s * 4 + 1] : p[a + 1]),
          vx = (after ? after[s * 4 + 2] : p[c]) - p[b],
          vy = (after ? after[s * 4 + 3] : p[c + 1]) - p[b + 1];
        const u = Math.hypot(ux, uy) || 1,
          v = Math.hypot(vx, vy) || 1;
        const nx = -uy / u - vy / v,
          ny = ux / u + vx / v;
        const divisor = Math.max(1 + (ux * vx + uy * vy) / (u * v), Math.hypot(nx, ny) / 2);
        normals[2 * i] = divisor > 1e-6 ? nx / divisor : -vy / v;
        normals[2 * i + 1] = divisor > 1e-6 ? ny / divisor : vx / v;
      }
      for (let i = 0; i < (ring ? n : n - 1); i++) {
        const j = (i + 1) % n,
          a = ids[i] * 2,
          b = ids[j] * 2;
        segments.push(p[a], p[a + 1], p[b], p[b + 1], normals[2 * i], normals[2 * i + 1], normals[2 * j], normals[2 * j + 1]);
      }
      continue;
    }
    const lengths = new Float32Array(n);
    let length = 0;
    for (let i = 0, end = ring ? n : n - 1; i < end; i++) {
      const a = ids[i] * 2,
        b = ids[(i + 1) % n] * 2;
      lengths[i] = length;
      const flags = ring ? STROKE_CLOSED : (i === 0 ? STROKE_START : 0) | (i === end - 1 ? STROKE_END : 0);
      segments.push(p[a], p[a + 1], p[b], p[b + 1], length, flags);
      length += Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]);
    }
    if (!ring) lengths[n - 1] = length;
    for (let i = ring ? 0 : 1, end = ring ? n : n - 1; i < end; i++) {
      const a = ids[(i + n - 1) % n] * 2,
        b = ids[i] * 2,
        c = ids[(i + 1) % n] * 2,
        along = lengths[i];
      if (options.join === 'round') {
        discs.push(p[b], p[b + 1], along, ring ? STROKE_CLOSED : 0);
        continue;
      }
      const l1 = Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]),
        l2 = Math.hypot(p[c] - p[b], p[c + 1] - p[b + 1]);
      const ux = (p[b] - p[a]) / l1,
        uy = (p[b + 1] - p[a + 1]) / l1;
      const vx = (p[c] - p[b]) / l2,
        vy = (p[c + 1] - p[b + 1]) / l2;
      const turn = ux * vy - uy * vx;
      if (Math.abs(turn) < 1e-7) continue;
      // The GPU extrudes joins at the current pixel width. Explicit triangles are only needed by CPU callers.
      joins.push(p[a], p[a + 1], p[b], p[b + 1], p[c], p[c + 1], along, options.join === 'miter' ? 2 : 1);
      if (!paintTriangles) continue;
      const side = turn > 0 ? -1 : 1,
        nx = -uy * side,
        ny = ux * side,
        mx = -vy * side,
        my = vx * side;
      const denom = 1 + nx * mx + ny * my;
      const ox = denom > 1e-12 ? (nx + mx) / denom : 0,
        oy = denom > 1e-12 ? (ny + my) / denom : 0;
      const miter = options.join === 'miter' && denom > 1e-12 && Math.hypot(ox, oy) <= options.miterLimit;
      const x = p[b],
        y = p[b + 1],
        x1 = x + nx * hw,
        y1 = y + ny * hw,
        x2 = x + mx * hw,
        y2 = y + my * hw;
      if (miter) {
        const xx = x + ox * hw,
          yy = y + oy * hw;
        triangles.push(x, y, along, x1, y1, along, xx, yy, along, x, y, along, xx, yy, along, x2, y2, along);
      } else triangles.push(x, y, along, x1, y1, along, x2, y2, along);
    }
  }
  return { segments: segments.done(), discs: discs.done(), joins: joins.done(), triangles: triangles.done() };
}
