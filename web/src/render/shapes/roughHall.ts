/**
 * An orcish hall: boulders under a steep roof of shakes, turf and hides that comes down almost to the ground; heavy
 * frames cross over the ridge, and the gable on the street is of split logs, with one door between two trunks.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { rod } from './shell';
import { loft, type ShapeSink } from './shapeSink';

export interface RoughLook {
  /** Roof pieces: shakes of several winters, and hides over the leaks. */
  shakes: string[];
  hides: string[];
  /** Split logs of the gable. */
  logs: string[];
  beam: string;
  /** Where the axe has cut. */
  cut: string;
  stones: string[];
  door: string;
  iron: string;
  bone: string;
  dark: string;
}
export interface RoughPlan {
  halls: { at: [number, number]; half: [number, number]; turn: number; eave: number; rise: number; door: boolean }[];
  stakes: number;
  trophy: boolean;
  body: number;
  seed: number;
}
export const ROUGH_DETAIL = { minimal: 0, flat: 1, v2: 2, crafted: 3, ultra: 4 } as const;

const draw = (seed: number, i: number, j = 0): number => {
  const x = Math.sin(seed * 12.9898 + i * 78.233 + j * 37.719) * 43758.5453;
  return x - Math.floor(x);
};
const pick = <T>(list: readonly T[], k: number): T => list[Math.min(list.length - 1, Math.floor(k * list.length))];

/** A boulder: a squat stone with six uneven sides, its top drawn in. */
function boulder(sink: ShapeSink, x: number, y: number, z: number, along: number, deep: number, tall: number, turn: number, seed: number, material: string): void {
  const ring = (h: number, k: number): Vertex3[] =>
      Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * 2 * Math.PI + 0.3,
          r = k * (0.86 + 0.24 * draw(seed, i)),
          [u, v] = [(Math.cos(a) * along * r) / 2, (Math.sin(a) * deep * r) / 2];
        return { x: x + u * Math.cos(turn) - v * Math.sin(turn), y: y + u * Math.sin(turn) + v * Math.cos(turn), z: z + h * (0.9 + 0.2 * draw(seed, i, 2)) };
      }),
    [low, mid, high] = [ring(0, 1.02), ring(tall * 0.6, 1.12), ring(tall, 0.72)];
  loft(sink, low, mid, material);
  loft(sink, mid, high, material);
  sink.face(high, material);
}

function hall(sink: ShapeSink, h: RoughPlan['halls'][number], index: number, plan: RoughPlan, look: RoughLook, fine: number): void {
  const b = plan.body,
    seed = plan.seed + index * 17,
    [hx, hy] = h.half,
    a = (h.turn * Math.PI) / 2,
    [c, s] = [Math.round(Math.cos(a)), Math.round(Math.sin(a))],
    at = (x: number, y: number, z: number): Vertex3 => ({ x: h.at[0] + x * c - y * s, y: h.at[1] + x * s + y * c, z }),
    slope = h.rise / hx,
    eaves = 0.5 * b,
    front = -hy - 0.85 * b,
    back = hy + 0.5 * b,
    top = h.eave + h.rise,
    // The ridge sags a little between its ends.
    sag = (y: number): number => 0.22 * b * Math.cos(((y - (front + back) / 2) / (back - front)) * Math.PI),
    roofZ = (x: number, y: number): number => top - Math.abs(x) * slope - sag(y) * (1 - Math.abs(x) / (hx + eaves));
  sink.room?.([at(-hx, -hy, 0), at(hx, -hy, 0), at(hx, hy, 0), at(-hx, hy, 0)], 0, top, { single: true });
  // The roof.
  if (fine < 2) {
    for (const k of [1, -1]) {
      const q = [at(k * (hx + eaves), front, roofZ(hx + eaves, front)), at(k * (hx + eaves), back, roofZ(hx + eaves, back)), at(0, back, roofZ(0, back)), at(0, front, roofZ(0, front))];
      sink.face(k > 0 ? q : q.reverse(), look.shakes[0]);
    }
  } else {
    const courses = fine > 3 ? 7 : fine > 2 ? 6 : 4,
      wide = (fine > 3 ? 0.55 : fine > 2 ? 0.8 : 1.5) * b,
      n = Math.max(4, Math.round((back - front) / wide));
    for (const k of [1, -1])
      for (let i = 0; i < courses; i++)
        for (let j = 0; j < n; j++) {
          const id = i * 97 + j + (k > 0 ? 0 : 5000),
            step = (hx + eaves) / courses,
            edge = (q: number): number => front + ((back - front) * (q + (q > 0 && q < n ? 0.35 * (draw(seed, q, i * 2 + (k > 0 ? 0 : 1)) - 0.5) : 0))) / n,
            [y0, y1] = [edge(j), edge(j + 1)],
            x0 = hx + eaves - step * i + (0.14 * draw(seed, id, 1) + (i ? 0.1 : 0)) * b,
            x1 = Math.max(0, hx + eaves - step * (i + 1) - 0.05),
            lift = (0.07 + 0.06 * draw(seed, id, 2)) * b,
            q = [at(k * x0, y0, roofZ(x0, y0) + lift), at(k * x0, y1, roofZ(x0, y1) + lift * (0.7 + 0.6 * draw(seed, id, 3))), at(k * x1, y1, roofZ(x1, y1) + 0.01), at(k * x1, y0, roofZ(x1, y0) + 0.01)],
            skin = pick(look.shakes, draw(seed, id, 4));
          sink.face(k > 0 ? q : [...q].reverse(), skin);
          // The butt of each piece, in shadow.
          const butt = [at(k * x0, y0, roofZ(x0, y0) - 0.05), at(k * x0, y1, roofZ(x0, y1) - 0.05), q[1], q[0]];
          sink.face(k > 0 ? butt : butt.reverse(), look.beam);
        }
    for (const k of [1, -1]) {
      const under = [at(k * (hx + eaves), front, roofZ(hx + eaves, front) - 0.06), at(0, front, roofZ(0, front) - 0.06), at(0, back, roofZ(0, back) - 0.06), at(k * (hx + eaves), back, roofZ(hx + eaves, back) - 0.06)];
      sink.face(k > 0 ? under : under.reverse(), look.beam);
    }
    // Hides laced over the ridge, and wherever it leaked.
    const laps = Math.max(3, Math.round((back - front) / (1.5 * b)));
    for (let j = 0; j < laps; j++) {
      const y0 = front + ((back - front) * j) / laps - 0.06,
        y1 = front + ((back - front) * (j + 1)) / laps + 0.1;
      for (const k of [1, -1]) {
        const fall = (0.7 + 0.8 * draw(seed, j, k + 30)) * b,
          [d0, d1] = [fall, fall * (0.7 + 0.5 * draw(seed, j, k + 33))],
          q = [at(k * d0, y0, roofZ(d0, y0) + 0.16 * b), at(k * d1, y1, roofZ(d1, y1) + 0.17 * b), at(0, y1, roofZ(0, y1) + 0.17 * b), at(0, y0, roofZ(0, y0) + 0.16 * b)];
        sink.face(k > 0 ? q : q.reverse(), pick(look.hides, draw(seed, j, k + 36)));
      }
    }
  }
  const sides = fine > 3 ? 7 : fine > 2 ? 6 : 4;
  // Frames cross over the ridge, the one of the front the heaviest.
  if (fine > 0) {
    const frames = Math.max(2, Math.round((back - front) / ((fine > 2 ? 2.3 : 3.6) * b)));
    for (let j = 0; j <= frames; j++) {
      const end = j === 0 || j === frames,
        y = front + 0.12 * b + ((back - front - 0.24 * b) * j) / frames,
        over = (j === 0 ? 1.15 : end ? 0.8 : 0.42 + 0.2 * draw(seed, j, 50)) * b,
        r = (j === 0 ? 0.15 : 0.11) * b,
        foot = end ? hx + eaves + 0.15 * b : 0.5 * b,
        z = (x: number): number => top - sag(y) - x * slope + (end ? -0.02 : 0.14) * b;
      for (const k of [1, -1]) {
        const shift = k * r * 0.9;
        rod(sink, [at(k * foot, y + shift, z(foot)), at(-k * over * 0.72, y + shift, z(0) + over * 0.72 * slope)], r, r * 0.75, sides, look.beam);
      }
    }
  }
  // Long walls: boulders, and a log under the eaves.
  for (const k of [1, -1]) {
    const q = [at(k * hx, k > 0 ? -hy : hy, 0), at(k * hx, k > 0 ? hy : -hy, 0), at(k * hx, k > 0 ? hy : -hy, h.eave), at(k * hx, k > 0 ? -hy : hy, h.eave)];
    sink.face(q, look.logs[0]);
    if (fine < 2) continue;
    const n = Math.round((2 * hy) / (0.85 * b));
    for (let j = 0; j < n; j++) {
      const p = at(k * (hx + 0.06), -hy + ((j + 0.5) / n) * 2 * hy, -0.1);
      boulder(sink, p.x, p.y, p.z, 1.0 * b, 0.6 * b, (0.5 + 0.35 * draw(seed, j, k + 60)) * b, a + Math.PI / 2, seed + j, pick(look.stones, draw(seed, j, k + 63)));
    }
  }
  gable(sink, h, at, seed, a, plan, look, fine, (x, y) => roofZ(x, y));
}

/** The gable of split logs, its door between two trunks, and the back one without. */
function gable(sink: ShapeSink, h: RoughPlan['halls'][number], at: (x: number, y: number, z: number) => Vertex3, seed: number, turn: number, plan: RoughPlan, look: RoughLook, fine: number, roofZ: (x: number, y: number) => number): void {
  const b = plan.body,
    [hx, hy] = h.half,
    door = { half: 0.72 * b, tall: 2.3 * b };
  for (const end of [-1, 1]) {
    const y = end * hy,
      n = fine > 3 ? Math.round((2 * hx) / (0.36 * b)) : fine > 1 ? Math.round((2 * hx) / (0.6 * b)) : 2,
      open = end < 0 && h.door;
    for (let j = 0; j < n; j++) {
      const [x0, x1] = [-hx + (2 * hx * j) / n, -hx + (2 * hx * (j + 1)) / n],
        out = fine > 1 ? 0.1 * b * draw(seed, j, end + 70) : 0,
        m = pick(look.logs, draw(seed, j, end + 73)),
        foot = open && x1 > -door.half && x0 < door.half && fine > 1 ? door.tall : 0,
        mid = (x0 + x1) / 2,
        half = (x1 - x0) / 2,
        // Split logs are round on the outside: two faces for each.
        bulge = fine > 2 ? 0.09 * b : 0;
      for (const [p, q, o0, o1] of bulge
        ? [
            [x0, mid, 0, bulge],
            [mid, x1, bulge, 0],
          ]
        : [[x0, x1, 0, 0]]) {
        const ring = [at(p, y + end * (out + o0), foot), at(q, y + end * (out + o1), foot), at(q, y + end * (out + o1), roofZ(q, y)), at(p, y + end * (out + o0), roofZ(p, y))];
        sink.face(end < 0 ? ring : ring.reverse(), m);
      }
      if (half <= 0) break;
    }
    if (fine > 2) {
      // A tie beam across the gable, its ends past the wall.
      const z = Math.max(h.eave + 0.25 * b, door.tall + 0.2 * b),
        reach = Math.min(hx + 0.2 * b, (h.eave + h.rise - z) / (h.rise / hx) + 0.35 * b);
      rod(sink, [at(-reach, y + end * 0.24 * b, z), at(reach, y + end * 0.24 * b, z + 0.05)], 0.15 * b, 0.13 * b, 6, look.beam);
    }
    if (fine > 1) {
      const m = Math.round((2 * hx) / (0.9 * b));
      for (let j = 0; j < m; j++) {
        const x = -hx + ((j + 0.5) / m) * 2 * hx;
        if (open && Math.abs(x) < door.half + 0.45 * b) continue;
        const p = at(x, y + end * 0.22 * b, -0.1);
        boulder(sink, p.x, p.y, p.z, 1.0 * b, 0.6 * b, (0.45 + 0.4 * draw(seed, j, end + 80)) * b, turn, seed + j + 200, pick(look.stones, draw(seed, j, end + 83)));
      }
    }
    if (!open) continue;
    sink.opening?.('door', at(-door.half, y, 0), at(door.half, y, 0), door.tall);
    const q = (x0: number, x1: number, z0: number, z1: number, out: number, m: string): void => sink.face([at(x0, y - out, z0), at(x1, y - out, z0), at(x1, y - out, z1), at(x0, y - out, z1)], m);
    q(-door.half - 0.2 * b, door.half + 0.2 * b, 0, door.tall + 0.1 * b, fine > 1 ? -0.5 * b : 0.16 * b, look.dark);
    if (fine < 2) continue;
    // The leaf stands half open.
    const leaf = [at(-door.half, y - 0.1 * b, 0.03), at(-door.half + 0.95 * b, y + 0.35 * b, 0.03), at(-door.half + 0.95 * b, y + 0.35 * b, door.tall), at(-door.half, y - 0.1 * b, door.tall)];
    sink.face(leaf, look.door);
    if (fine > 2)
      for (const z of [0.5, 1.75]) {
        const [o, l] = [(u: number, t: number): Vertex3 => at(-door.half + 0.95 * b * u, y - 0.1 * b + 0.45 * b * u - 0.02, t), z * b];
        sink.face([o(0, l), o(1, l), o(1, l + 0.12 * b), o(0, l + 0.12 * b)], look.iron);
      }
    // Two trunks and the log they carry, under the point of the roof.
    for (const k of [1, -1]) rod(sink, [at(k * (door.half + 0.2 * b), y - 0.3 * b, 0), at(k * (door.half + 0.12 * b), y - 0.3 * b, door.tall + 0.1 * b)], 0.21 * b, 0.17 * b, fine > 2 ? 8 : 5, look.beam);
    rod(sink, [at(-door.half - 0.75 * b, y - 0.32 * b, door.tall + 0.22 * b), at(door.half + 0.75 * b, y - 0.32 * b, door.tall + 0.3 * b)], 0.2 * b, 0.17 * b, fine > 2 ? 8 : 5, look.beam);
    const sill = at(0, y - 0.55 * b, -0.05);
    boulder(sink, sill.x, sill.y, sill.z, 2.1 * b, 0.9 * b, 0.2 * b, turn, seed + 900, look.stones[0]);
    if (plan.trophy && fine > 2) {
      // One pair of horns over the door.
      const z = door.tall + 0.75 * b;
      for (const k of [1, -1]) rod(sink, [at(k * 0.1 * b, y - 0.34 * b, z), at(k * 0.5 * b, y - 0.42 * b, z + 0.06 * b), at(k * 0.85 * b, y - 0.5 * b, z + 0.3 * b), at(k * 0.9 * b, y - 0.52 * b, z + 0.66 * b)], 0.09 * b, 0.02, 6, look.bone);
    }
  }
}

export function roughHall(sink: ShapeSink, plan: RoughPlan, look: RoughLook, detail: keyof typeof ROUGH_DETAIL): void {
  const fine = ROUGH_DETAIL[detail],
    b = plan.body;
  plan.halls.forEach((h, i) => hall(sink, h, i, plan, look, fine));
  if (fine < 2) return;
  // Sharpened stakes lean out before the front corners.
  const [main] = plan.halls;
  for (let i = 0; i < plan.stakes * 2; i++) {
    const k = i % 2 ? 1 : -1,
      x = main.at[0] + k * (main.half[0] + 0.1 * b - 0.42 * b * (i >> 1)),
      y = main.at[1] - main.half[1] - (1.25 + 0.25 * draw(plan.seed, i, 90)) * b,
      tall = (1.5 + 0.5 * draw(plan.seed, i, 91)) * b,
      tip = { x: x + k * 0.25 * b, y: y - 0.5 * b, z: tall };
    if (Math.abs(x - main.at[0]) < 1.3 * b) continue;
    rod(
      sink,
      [
        { x, y, z: -0.1 },
        { x: x + k * 0.2 * b, y: y - 0.4 * b, z: tall * 0.8 },
      ],
      0.1 * b,
      0.09 * b,
      6,
      look.beam,
    );
    rod(sink, [{ x: x + k * 0.2 * b, y: y - 0.4 * b, z: tall * 0.8 }, tip], 0.09 * b, 0.01, 6, look.cut);
  }
}
