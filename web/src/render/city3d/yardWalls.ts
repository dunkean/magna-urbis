/**
 * The near mesh of a yard wall: level steps or a smoothed line over the ground, its coping, closed ends and gate piers.
 * Called by yards.ts. Every face carries its place on the wall in metres of the house drawings (boundaryWalls.ts).
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import type { YardStation } from '../urbanBuildingGeometry';
import type { YardWall } from '../boundaryWalls';

/** One face: its corners in order round its outer side, the ground under each, its material and two chart values per corner. */
export type ChartedFace = (points: Vertex3[], ground: number[], material: string, chart: number[]) => void;
export interface WallPaint {
  body: string;
  coping: string;
}
/** The foot goes this far into the ground (m); stations closer than `FLAT` to the line of their neighbours are left out. */
const FOOT = 0.3,
  FLAT = 0.08;
/** Fall of the ground inside one level stretch, and how far a top that follows the ground may leave it (m): est., two to
 * four courses of masonry. */
const STEP = 0.3,
  SMOOTH = 0.15;
/** Rise of the top over the wall, by profile: offsets from the axis in halves of the wall plus the overhang, left to right. */
type Profile = readonly (readonly [number, number])[];

function profile(wall: YardWall): Profile {
  const h = wall.half;
  const gable = (over: number, lip: number, pitch: number): Profile => {
    const o = h + over;
    return [
      [h, 0],
      [o, 0],
      [o, lip],
      [0, lip + o * pitch],
      [-o, lip],
      [-o, 0],
      [-h, 0],
    ];
  };
  switch (wall.coping) {
    case 'tile':
      return gable(0.07, 0.035, 0.5);
    case 'saddle':
      return gable(0.03, 0.05, 0.55);
    case 'slab':
      return [
        [h, 0],
        [h + 0.04, 0],
        [h + 0.04, 0.08],
        [-h - 0.04, 0.08],
        [-h - 0.04, 0],
        [-h, 0],
      ];
    case 'round':
      return [
        [h, 0],
        [0.72 * h, 0.62 * h],
        [0, 0.85 * h],
        [-0.72 * h, 0.62 * h],
        [-h, 0],
      ];
    default:
      return [
        [h, 0],
        [-h, 0],
      ];
  }
}
/** Height of the coping above the wall top. */
export const copingRise = (wall: YardWall): number => Math.max(...profile(wall).map(p => p[1]));

export interface Stretch {
  line: YardStation[];
  /** Height of the wall top over each station. */
  top: number[];
}
const between = (a: YardStation, b: YardStation, t: number): YardStation => {
  const at = (u: number, v: number): number => u + (v - u) * t;
  return { x: at(a.x, b.x), y: at(a.y, b.y), mx: at(a.mx, b.mx), my: at(a.my, b.my), s: at(a.s, b.s), g: at(a.g, b.g) };
};
/** Stations kept so that the ground, and the plan line, stay within `tolerance` of straight lines between them. */
function simplified(line: readonly YardStation[], tolerance: number): YardStation[] {
  const keep = new Set([0, line.length - 1]);
  const split = (from: number, to: number): void => {
    const a = line[from],
      b = line[to];
    let worst = -1,
      far = 1;
    for (let i = from + 1; i < to; i++) {
      const p = line[i],
        on = between(a, b, (p.s - a.s) / (b.s - a.s || 1)),
        off = Math.max(Math.abs(p.g - on.g) / tolerance, Math.hypot(p.x - on.x, p.y - on.y) / 0.02);
      if (off > far) {
        far = off;
        worst = i;
      }
    }
    if (worst < 0) return;
    keep.add(worst);
    split(from, worst);
    split(worst, to);
  };
  split(0, line.length - 1);
  return line.filter((_, i) => keep.has(i));
}

/** Level stretches: a new one begins where the ground has fallen or risen by `STEP`. Their tops lie on whole courses, so
 * the beds run on from one to the next. */
function stepped(line: readonly YardStation[], height: number, course: number | undefined): Stretch[] {
  const out: Stretch[] = [];
  let run = [line[0]],
    lo = line[0].g,
    hi = lo;
  const close = (): void => {
    const level = (lo + hi) / 2 + height,
      top = course ? Math.round(level / course) * course : level;
    const kept = simplified(run, FLAT);
    out.push({ line: kept, top: kept.map(() => top) });
  };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      parts = Math.max(1, Math.ceil(Math.abs(b.g - a.g) / STEP));
    for (let k = 1; k <= parts; k++) {
      const q = k === parts ? b : between(a, b, k / parts);
      if (Math.max(hi, q.g) - Math.min(lo, q.g) > STEP + 1e-6) {
        const from = run[run.length - 1];
        // The end of a stretch may lie between two stations, where the ground reaches the step.
        const reach = q.g > from.g ? lo + STEP : hi - STEP,
          t = Math.min(1, Math.max(0, (reach - from.g) / (q.g - from.g || 1)));
        const cut = t > 0.05 && t < 0.95 ? between(from, q, t) : from;
        if (cut !== from) {
          run.push(cut);
          lo = Math.min(lo, cut.g);
          hi = Math.max(hi, cut.g);
        }
        if (run.length > 1) close();
        run = [cut];
        lo = hi = cut.g;
      }
      run.push(q);
      lo = Math.min(lo, q.g);
      hi = Math.max(hi, q.g);
    }
  }
  if (run.length > 1) close();
  return out;
}
/** One top over the ground, its beds parallel to it: the small humps of the terrain do not show in it. */
function following(line: readonly YardStation[], height: number): Stretch[] {
  const kept = simplified(line, SMOOTH);
  return [{ line: kept, top: kept.map(st => st.g + height) }];
}

const spot = (st: YardStation, o: number, z: number): Vertex3 => ({ x: st.x + st.mx * o, y: st.y + st.my * o, z });

/** A run of wall at `height` over its ground. `chart`: drawing metres per metre, along and down. Returns the stretches of its top. */
export function yardWallRun(line: readonly YardStation[], closed: boolean, height: number, wall: YardWall, chart: readonly [number, number], paint: WallPaint, face: ChartedFace): Stretch[] {
  const [ku, kv] = chart,
    h = wall.half,
    cap = profile(wall),
    // The coping of tiles and slabs has its own units; one of the wall's own matter keeps its courses.
    own = wall.coping !== 'tile',
    cu = own ? ku : 1,
    cv = own ? kv : 1;
  const along: number[] = [0];
  for (let i = 1; i < cap.length; i++) along.push(along[i - 1] + Math.hypot(cap[i][0] - cap[i - 1][0], cap[i][1] - cap[i - 1][1]));
  const ridge = along[cap.reduce((best, p, i) => (p[1] > cap[best][1] ? i : best), 0)];
  const stretches = wall.slope === 'steps' ? stepped(line, height, wall.course) : following(line, height);
  for (const [n, { line: S, top }] of stretches.entries()) {
    for (let j = 1; j < S.length; j++) {
      const p = S[j - 1],
        q = S[j],
        a = top[j - 1],
        b = top[j];
      for (const o of [-h, h]) {
        const [s, t, zs, zt] = o < 0 ? [p, q, a, b] : [q, p, b, a];
        face([spot(s, o, s.g - FOOT), spot(t, o, t.g - FOOT), spot(t, o, zt), spot(s, o, zs)], [s.g, t.g, t.g, s.g], paint.body, [s.s * ku, (zs - s.g + FOOT) * kv, t.s * ku, (zt - t.g + FOOT) * kv, t.s * ku, 0, s.s * ku, 0]);
      }
      for (let i = 1; i < cap.length; i++) {
        const [o0, z0] = cap[i - 1],
          [o1, z1] = cap[i],
          v0 = Math.abs(along[i - 1] - ridge) * cv,
          v1 = Math.abs(along[i] - ridge) * cv;
        face([spot(q, o0, b + z0), spot(p, o0, a + z0), spot(p, o1, a + z1), spot(q, o1, b + z1)], [q.g, p.g, p.g, q.g], paint.coping, [q.s * cu, v0, p.s * cu, v0, p.s * cu, v1, q.s * cu, v1]);
      }
    }
    // Both ends are finished: the head of the wall and the profile of its coping.
    for (const end of [0, S.length - 1]) {
      if (closed && stretches.length === 1) break;
      const st = S[end],
        z = top[end],
        sign = end ? 1 : -1;
      // A joint inside the run shows only above the lower neighbour; the free ends show whole.
      const beside = stretches[end ? n + 1 : n - 1],
        low = beside ? Math.min(z, beside.top[end ? 0 : beside.top.length - 1]) - 0.1 : st.g - FOOT;
      const ring =
        sign > 0
          ? [
              [-h, low],
              [h, low],
              [h, z],
              [-h, z],
            ]
          : [
              [h, low],
              [-h, low],
              [-h, z],
              [h, z],
            ];
      face(
        ring.map(([o, y]) => spot(st, o, y)),
        ring.map(() => st.g),
        paint.body,
        ring.flatMap(([o, y]) => [(st.s + o) * ku, (z - y) * kv]),
      );
      if (cap.length < 3) continue;
      const head = sign > 0 ? cap : [...cap].reverse();
      face(
        head.map(([o, y]) => spot(st, o, z + y)),
        head.map(() => st.g),
        own ? paint.coping : paint.body,
        head.flatMap(([o, y]) => [(st.s + o) * ku, (0.5 - y) * kv]),
      );
    }
  }
  return stretches;
}

/** A square pier with its cap. `st.mx, my` is the unit vector across the gate. */
export function yardPier(st: YardStation, height: number, wall: YardWall, chart: readonly [number, number], paint: WallPaint, face: ChartedFace): number {
  const half = Math.max(0.2, wall.half + 0.05),
    over = half + (wall.coping === 'round' || wall.coping === 'flat' || wall.coping === 'none' ? 0 : 0.05),
    lip = over > half ? 0.06 : 0,
    rise = wall.coping === 'slab' || wall.coping === 'flat' || wall.coping === 'none' ? 0 : 0.45 * over,
    top = st.g + height,
    [ku, kv] = chart,
    tiles = wall.coping === 'tile';
  const at = (i: number, r: number, z: number): Vertex3 => {
    const u = i === 0 || i === 3 ? -r : r,
      v = i < 2 ? -r : r;
    return { x: st.x + st.mx * u - st.my * v, y: st.y + st.my * u + st.mx * v, z };
  };
  const g = [st.g, st.g, st.g, st.g],
    low = st.g - FOOT;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4,
      u = 2 * half * i * ku,
      w = 2 * half * (i + 1) * ku;
    face([at(i, half, low), at(j, half, low), at(j, half, top), at(i, half, top)], g, paint.body, [u, (top - low) * kv, w, (top - low) * kv, w, 0, u, 0]);
    if (!lip) continue;
    face([at(i, over, top), at(j, over, top), at(j, over, top + lip), at(i, over, top + lip)], g, paint.coping, [u, lip, w, lip, w, 0, u, 0]);
  }
  if (lip) face([at(3, over, top), at(2, over, top), at(1, over, top), at(0, over, top)], g, paint.coping, [0, 0, 2 * over, 0, 2 * over, 2 * over, 0, 2 * over]);
  const eave = top + lip;
  if (!rise) face([at(0, over, eave), at(1, over, eave), at(2, over, eave), at(3, over, eave)], g, paint.coping, [0, 0, 2 * over * ku, 0, 2 * over * ku, 2 * over * kv, 0, 2 * over * kv]);
  else {
    const slant = Math.hypot(over, rise),
      cu = tiles ? 1 : ku,
      cv = tiles ? 1 : kv;
    for (let i = 0; i < 4; i++) face([at(i, over, eave), at((i + 1) % 4, over, eave), { x: st.x, y: st.y, z: eave + rise }], g.slice(0, 3), paint.coping, [0, slant * cv, 2 * over * cu, slant * cv, over * cu, 0]);
  }
  return half;
}
