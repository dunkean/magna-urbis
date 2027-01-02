/** The finished faces of one building as flat arrays, its pieces (faces that touch) and its horizontal cuts. Metres, z up, the ground at 0. */
import type { BuildingTriangle } from '../../src/render/urbanBuildingGeometry';

export type V3 = [number, number, number];
export interface Solid {
  n: number;
  /** Nine numbers per face, then its unit normal, its box, its material. */
  p: Float64Array;
  normal: Float64Array;
  box: Float64Array;
  material: string[];
  entrance: boolean[];
  /** Piece of each face. */
  piece: Int32Array;
}
/** Two faces this close (m) hold each other. */
export const TOUCH = 0.05;
export const GROUND = 0.06;

export function solidOf(faces: readonly BuildingTriangle[]): Solid {
  const kept = faces.filter(f => f.surface !== 'yard'),
    n = kept.length,
    p = new Float64Array(n * 9),
    normal = new Float64Array(n * 3),
    box = new Float64Array(n * 6),
    material: string[] = [],
    entrance: boolean[] = [];
  kept.forEach((f, i) => {
    f.points.forEach((q, k) => p.set(q, i * 9 + k * 3));
    const size = Math.hypot(...f.normal) || 1;
    for (let a = 0; a < 3; a++) {
      normal[i * 3 + a] = f.normal[a] / size;
      box[i * 6 + a] = Math.min(p[i * 9 + a], p[i * 9 + 3 + a], p[i * 9 + 6 + a]);
      box[i * 6 + 3 + a] = Math.max(p[i * 9 + a], p[i * 9 + 3 + a], p[i * 9 + 6 + a]);
    }
    material.push(f.material ?? (f.surface === 'roof' ? f.materials.cladding : f.materials.coating));
    entrance.push(!!f.entrance);
  });
  const solid: Solid = { n, p, normal, box, material, entrance, piece: new Int32Array(n) };
  pieces(solid);
  return solid;
}

const at = (p: Float64Array, face: number, corner: number): V3 => [p[face * 9 + corner * 3], p[face * 9 + corner * 3 + 1], p[face * 9 + corner * 3 + 2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const clamp = (v: number): number => Math.max(0, Math.min(1, v));

function segments(p1: V3, q1: V3, p2: V3, q2: V3): number {
  const d1 = sub(q1, p1),
    d2 = sub(q2, p2),
    r = sub(p1, p2),
    a = dot(d1, d1),
    e = dot(d2, d2),
    f = dot(d2, r);
  let s = 0,
    t = 0;
  if (a > 1e-12 || e > 1e-12) {
    if (a <= 1e-12) t = clamp(f / e);
    else {
      const c = dot(d1, r);
      if (e <= 1e-12) s = clamp(-c / a);
      else {
        const b = dot(d1, d2),
          den = a * e - b * b;
        s = den > 1e-12 ? clamp((b * f - c * e) / den) : 0;
        t = (b * s + f) / e;
        if (t < 0) {
          t = 0;
          s = clamp(-c / a);
        } else if (t > 1) {
          t = 1;
          s = clamp((b - c) / a);
        }
      }
    }
  }
  return Math.hypot(r[0] + d1[0] * s - d2[0] * t, r[1] + d1[1] * s - d2[1] * t, r[2] + d1[2] * s - d2[2] * t);
}
/** Whether the foot of `q` on the plane of a face falls in it, and how far it is. */
function pointFace(q: V3, a: V3, b: V3, c: V3, n: V3): number {
  const away = dot(sub(q, a), n),
    side = (u: V3, v: V3): number => {
      const e = sub(v, u),
        w = sub(q, u);
      return (e[1] * w[2] - e[2] * w[1]) * n[0] + (e[2] * w[0] - e[0] * w[2]) * n[1] + (e[0] * w[1] - e[1] * w[0]) * n[2];
    },
    s1 = side(a, b),
    s2 = side(b, c),
    s3 = side(c, a);
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0) ? Math.abs(away) : Infinity;
}
/** Distance along a segment to a face, as a share of the segment; undefined when it misses. */
export function crosses(o: V3, d: V3, p: Float64Array, face: number): number | undefined {
  const a = at(p, face, 0),
    u = sub(at(p, face, 1), a),
    v = sub(at(p, face, 2), a),
    h: V3 = [d[1] * v[2] - d[2] * v[1], d[2] * v[0] - d[0] * v[2], d[0] * v[1] - d[1] * v[0]],
    k = dot(u, h);
  if (Math.abs(k) < 1e-12) return undefined;
  const s = sub(o, a),
    f = dot(s, h) / k;
  if (f < 0 || f > 1) return undefined;
  const q: V3 = [s[1] * u[2] - s[2] * u[1], s[2] * u[0] - s[0] * u[2], s[0] * u[1] - s[1] * u[0]],
    g = dot(d, q) / k;
  return g < 0 || f + g > 1 ? undefined : dot(v, q) / k;
}
/** Whether two faces are closer than `reach`. */
export function touch(s: Solid, i: number, j: number, reach = TOUCH): boolean {
  const A = [at(s.p, i, 0), at(s.p, i, 1), at(s.p, i, 2)],
    B = [at(s.p, j, 0), at(s.p, j, 1), at(s.p, j, 2)],
    ni: V3 = [s.normal[i * 3], s.normal[i * 3 + 1], s.normal[i * 3 + 2]],
    nj: V3 = [s.normal[j * 3], s.normal[j * 3 + 1], s.normal[j * 3 + 2]];
  for (let k = 0; k < 3; k++) if (pointFace(A[k], B[0], B[1], B[2], nj) < reach || pointFace(B[k], A[0], A[1], A[2], ni) < reach) return true;
  for (let k = 0; k < 3; k++) for (let m = 0; m < 3; m++) if (segments(A[k], A[(k + 1) % 3], B[m], B[(m + 1) % 3]) < reach) return true;
  for (let k = 0; k < 3; k++) {
    const t = crosses(A[k], sub(A[(k + 1) % 3], A[k]), s.p, j),
      u = crosses(B[k], sub(B[(k + 1) % 3], B[k]), s.p, i);
    if ((t !== undefined && t >= 0 && t <= 1) || (u !== undefined && u >= 0 && u <= 1)) return true;
  }
  return false;
}
function pieces(s: Solid): void {
  const root = s.piece.map((_, i) => i),
    find = (i: number): number => {
      while (root[i] !== i) i = root[i] = root[root[i]];
      return i;
    },
    join = (i: number, j: number): void => {
      const a = find(i),
        b = find(j);
      if (a !== b) root[Math.max(a, b)] = Math.min(a, b);
    };
  const corner = new Map<string, number>();
  for (let i = 0; i < s.n; i++)
    for (let k = 0; k < 3; k++) {
      const key = `${Math.round(s.p[i * 9 + k * 3] * 200)},${Math.round(s.p[i * 9 + k * 3 + 1] * 200)},${Math.round(s.p[i * 9 + k * 3 + 2] * 200)}`,
        seen = corner.get(key);
      if (seen === undefined) corner.set(key, i);
      else join(i, seen);
    }
  // Cells of half a metre, and the pairs of pieces that share one.
  const cells = new Map<number, number[]>(),
    low = (v: number): number => Math.floor((v - TOUCH) * 2),
    high = (v: number): number => Math.floor((v + TOUCH) * 2);
  for (let i = 0; i < s.n; i++) {
    const b = s.box.subarray(i * 6, i * 6 + 6);
    for (let x = low(b[0]); x <= high(b[3]); x++)
      for (let y = low(b[1]); y <= high(b[4]); y++)
        for (let z = low(b[2]); z <= high(b[5]); z++) {
          const key = (x + 2048) * 16777216 + (y + 2048) * 4096 + (z + 1024),
            cell = cells.get(key);
          if (!cell) cells.set(key, [i]);
          else cell.push(i);
        }
  }
  for (const cell of cells.values())
    for (let a = 1; a < cell.length; a++)
      for (let b = 0; b < a; b++) {
        const i = cell[a],
          j = cell[b];
        if (find(i) === find(j)) continue;
        let apart = false;
        for (let k = 0; k < 3; k++) if (s.box[i * 6 + k] > s.box[j * 6 + 3 + k] + TOUCH || s.box[j * 6 + k] > s.box[i * 6 + 3 + k] + TOUCH) apart = true;
        if (!apart && touch(s, i, j)) join(i, j);
      }
  for (let i = 0; i < s.n; i++) s.piece[i] = find(i);
}

/** The lines a level cut draws in the faces `wanted`, four numbers each. */
export function cut(s: Solid, z: number, wanted: (face: number) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.n; i++) {
    if (s.box[i * 6 + 2] > z || s.box[i * 6 + 5] < z || !wanted(i)) continue;
    const line: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = at(s.p, i, k),
        b = at(s.p, i, (k + 1) % 3);
      if (a[2] > z !== b[2] > z) {
        const t = (z - a[2]) / (b[2] - a[2]);
        line.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      }
    }
    if (line.length === 4) out.push(...line);
  }
  return out;
}
/** How far a point is outside the hull of the lines less than `reach` from it. */
export function beyond(x: number, y: number, lines: readonly number[], reach: number): number {
  const near: [number, number][] = [];
  for (let i = 0; i < lines.length; i += 4) {
    const [ax, ay, bx, by] = [lines[i], lines[i + 1], lines[i + 2], lines[i + 3]],
      dx = bx - ax,
      dy = by - ay,
      l2 = dx * dx + dy * dy,
      t = l2 ? clamp(((x - ax) * dx + (y - ay) * dy) / l2) : 0;
    if (Math.hypot(ax + dx * t - x, ay + dy * t - y) > reach) continue;
    // The part of the line within reach.
    const half = Math.sqrt(Math.max(0, reach * reach - (ax + dx * t - x) ** 2 - (ay + dy * t - y) ** 2)) / (Math.sqrt(l2) || 1);
    for (const u of [Math.max(0, t - half), t, Math.min(1, t + half)]) near.push([ax + dx * u - x, ay + dy * u - y]);
  }
  if (!near.length) return Infinity;
  near.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: number[], a: number[], b: number[]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
    half = (points: [number, number][]): [number, number][] => {
      const hull: [number, number][] = [];
      for (const q of points) {
        while (hull.length > 1 && turn(hull[hull.length - 2], hull[hull.length - 1], q) <= 0) hull.pop();
        hull.push(q);
      }
      return hull.slice(0, -1);
    },
    hull = [...half(near), ...half(near.reverse())];
  let inside = hull.length > 2,
    best = Infinity;
  for (let i = 0; i < Math.max(1, hull.length); i++) {
    const a = hull[i] ?? near[0],
      b = hull[(i + 1) % hull.length] ?? a,
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      l2 = dx * dx + dy * dy,
      t = l2 ? clamp(-(a[0] * dx + a[1] * dy) / l2) : 0;
    best = Math.min(best, Math.hypot(a[0] + dx * t, a[1] + dy * t));
    if (dx * -a[1] - dy * -a[0] < 0) inside = false;
  }
  return inside ? 0 : best;
}
