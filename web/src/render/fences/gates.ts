/** What closes the gap of a yard: leaves that follow the fence beside them, and the gates a people builds over its entrance. */
import type { BuildingVector as V } from '../urbanBuildingGeometry';
import { FENCES, ridge, type Paint } from './fenceForms';
import { makeOf, type FenceMake, type GateForm } from './fences';
import { legOf, lightLeg, shaded, type Leg, type LegEnd, type PutFace } from './leg';

export interface GateWork {
  /** The two jambs, and the ground under each. */
  a: LegEnd;
  b: LegEnd;
  make: FenceMake;
  /** Height of the boundary beside it. */
  height: number;
  paint: Paint;
  /** What a masonry gate is built of; its roof. */
  wall: string;
  cover: string;
  put: PutFace;
  roll: number;
  fine: boolean;
  /** Wall piers already stand at the jambs. */
  piers: boolean;
}
/** The leaf of each gate: the form of a fence, and how high it stands against the boundary. */
const LEAVES: Partial<Record<GateForm, { as: string; high: number; over?: Partial<FenceMake> }>> = {
  ledged: { as: 'pales', high: 1, over: { head: 'dog', gap: 0.06, sweep: 0 } },
  round: { as: 'picket-round', high: 1, over: { sweep: -0.22 } },
  slats: { as: 'slats', high: 1 },
  field: { as: 'hurdles', high: 1 },
  hurdle: { as: 'wattle', high: 0.95 },
  sheet: { as: 'sheets', high: 1 },
  iron: { as: 'railing', high: 1, over: { plinth: 0 } },
  poles: { as: 'pole-rail', high: 0.9 },
  door: { as: 'boards', high: 0.95 },
  arch: { as: 'boards', high: 1 },
  roofed: { as: 'boards', high: 1 },
  torana: { as: 'boards', high: 0.6 },
  bower: { as: 'picket-round', high: 0.7 },
};
/** Lintels leave room for a person (m). */
const CLEAR = 2.15;

function leaves(w: GateWork, high: number, from: number, to: number, leg: Leg): void {
  const kind = LEAVES[w.make.gate];
  if (!kind) return;
  const make = { ...makeOf(kind.as)!, ...kind.over },
    wide = to - from,
    two = wide > 1.9 && make.form !== 'rails';
  // Most gates are shut; a few stand ajar, one leaf further than the other.
  for (const [i, hinge] of (two ? [from, to] : [from]).entries()) {
    const reach = (two ? wide / 2 : wide) - 0.04,
      u = w.roll * (i ? 7.3 : 3.7),
      open = make.form === 'rails' || u - Math.floor(u) < 0.6 ? 0 : 0.35 + 0.9 * (u - Math.floor(u)),
      way = i ? -1 : 1,
      at = (d: number): LegEnd => {
        const x = hinge + way * d * Math.cos(open),
          y = d * Math.sin(open),
          t = Math.min(1, Math.max(0, x / leg.len)),
          ux = (w.b.x - w.a.x) / leg.len,
          uy = (w.b.y - w.a.y) / leg.len;
        return { x: w.a.x + ux * x - uy * y, y: w.a.y + uy * x + ux * y, g: w.a.g + (w.b.g - w.a.g) * t };
      },
      side = legOf(at(0.03), at(reach), w.put);
    if (side) FENCES[make.form]({ leg: w.fine ? side : lightLeg(side), make, height: high, paint: w.paint, fine: w.fine, starts: true, ends: true });
  }
}
const post = (leg: Leg, x: number, r: number, hi: number, m: string, head = m): void => leg.prism(x, 0, r, r, -0.2, hi, m, head, 0.95);

/** A wall across the gap with a round or arched opening: both faces and the reveal between them. */
function pierced(leg: Leg, half: number, top: number, opening: [number, number][], m: string, reveal: string): void {
  // The opening runs from its left foot over its crown to its right foot; the wall around it is cut in upright strips.
  for (const y of [-half, half]) {
    const first = opening[0],
      last = opening[opening.length - 1];
    leg.face(
      [
        [0, y, -0.2],
        [first[0], y, -0.2],
        [first[0], y, top],
        [0, y, top],
      ],
      m,
    );
    leg.face(
      [
        [last[0], y, -0.2],
        [leg.len, y, -0.2],
        [leg.len, y, top],
        [last[0], y, top],
      ],
      m,
    );
    for (let i = 1; i < opening.length; i++) {
      const [x0, z0] = opening[i - 1],
        [x1, z1] = opening[i];
      if (x1 - x0 < 1e-3) continue;
      leg.face(
        [
          [x0, y, z0],
          [x1, y, z1],
          [x1, y, top],
          [x0, y, top],
        ],
        m,
      );
    }
  }
  for (let i = 1; i < opening.length; i++) {
    const [x0, z0] = opening[i - 1],
      [x1, z1] = opening[i];
    leg.face(
      [
        [x0, -half, z0],
        [x0, half, z0],
        [x1, half, z1],
        [x1, -half, z1],
      ],
      reveal,
    );
  }
  leg.face(
    [
      [0, -half - 0.05, top],
      [leg.len, -half - 0.05, top],
      [leg.len, half + 0.05, top],
      [0, half + 0.05, top],
    ],
    reveal,
  );
}

/** Builds the gate between its jambs. False where nothing but the jambs is wanted. */
export function buildGate(w: GateWork): void {
  const leg = legOf(w.a, w.b, w.put);
  if (!leg) return;
  const { paint, height: H, wall, cover } = w,
    L = leg.len,
    wood = paint.post,
    r = 0.07;
  switch (w.make.gate) {
    case 'arch': {
      // A taller bay of the wall over the passage, its arch round.
      const spring = Math.max(1.55, 0.75 * H),
        side = Math.min(0.22, L * 0.14),
        half = L / 2 - side,
        rise = Math.min(half, 0.95),
        n = 8;
      const opening: [number, number][] = [[side, -0.2], ...Array.from({ length: n + 1 }, (_, i): [number, number] => [L / 2 - half * Math.cos((i * Math.PI) / n), spring + rise * Math.sin((i * Math.PI) / n)]), [L - side, -0.2]];
      const top = spring + rise + 0.32;
      pierced(leg, 0.24, top, opening, wall, shaded(wall, 0.9));
      if (cover !== wall) ridge(leg, -0.08, L + 0.08, 0.36, top + 0.05, 0.2, cover, shaded(wall, 0.8));
      leaves(w, spring, side, L - side, leg);
      return;
    }
    case 'moon': {
      const radius = Math.min(0.46 * L, 1.15),
        z = radius * 0.86,
        n = 14,
        start = Math.asin(Math.min(1, z / radius));
      const opening = Array.from({ length: n + 1 }, (_, i): [number, number] => {
        const a = -start + ((Math.PI + 2 * start) * i) / n;
        return [L / 2 - radius * Math.cos(a), z + radius * Math.sin(a)];
      });
      // Below the widest line the circle comes back in: the strips above it only need the upper half.
      const upper: [number, number][] = [[L / 2 - radius, 0], ...opening.filter(([, v]) => v > z), [L / 2 + radius, 0]];
      const top = z + radius + 0.35;
      pierced(leg, 0.2, top, upper, wall, shaded(paint.cap, 0.95));
      for (const s of [-1, 1])
        for (const y of [-0.2, 0.2])
          leg.face(
            [
              [L / 2 + s * radius, y, -0.05],
              [L / 2 + s * radius * Math.cos(start), y, -0.05],
              [L / 2 + s * radius * 0.86, y, z * 0.42],
              [L / 2 + s * radius, y, z],
            ],
            wall,
          );
      ridge(leg, -0.1, L + 0.1, 0.34, top + 0.05, 0.18, cover, shaded(wall, 0.75));
      return;
    }
    case 'roofed': {
      const top = Math.max(CLEAR, H + 0.25),
        over = 0.34;
      for (const x of [r, L - r]) post(leg, x, 1.25 * r, top, wood);
      leg.rail(-over, L + over, 0, 0, top, top, 0.07, wood);
      leg.rail(-0.06, L + 0.06, 0, 0, top - 0.24, top - 0.24, 0.045, wood);
      for (const x of [0.1, L / 2, L - 0.1]) leg.prism(x, 0, 0.035, 0.42, top + 0.06, top + 0.12, wood);
      ridge(leg, -over - 0.1, L + over + 0.1, 0.62, top + 0.14, 0.36, cover, wood);
      leg.rail(-over - 0.12, L + over + 0.12, 0, 0, top + 0.53, top + 0.53, 0.06, shaded(cover, 0.8));
      leaves(w, Math.min(top - 0.3, 1.9), 2.3 * r, L - 2.3 * r, leg);
      return;
    }
    case 'torana': {
      const top = Math.max(CLEAR + 0.2, H + 0.7),
        bend = (x: number): number => 0.12 * Math.cos((Math.PI * (x - L / 2)) / (L + 0.9));
      for (const x of [0.1, L - 0.1]) {
        leg.prism(x, 0, 0.13, 0.13, -0.2, 0.3, wall);
        leg.prism(x, 0, 0.095, 0.095, 0.3, top + 0.62, shaded(wall, 1.05));
      }
      for (const [z, out] of [
        [top, 0.42],
        [top + 0.42, 0.3],
      ])
        for (let i = 0; i < 6; i++) {
          const at = (k: number): number => -out + ((L + 2 * out) * k) / 6;
          leg.rail(at(i), at(i + 1), 0, 0, z + bend(at(i)), z + bend(at(i + 1)), 0.075, paint.cap);
        }
      for (const x of [L * 0.33, L * 0.67]) leg.prism(x, 0, 0.05, 0.05, top + 0.1, top + 0.44, paint.cap);
      leaves(w, Math.min(1.2, H), 0.24, L - 0.24, leg);
      return;
    }
    case 'split':
      // Two halves of one tower, cut by the passage: sheer inside, in steps outside.
      for (const s of [-1, 1]) {
        const x0 = s < 0 ? 0 : L,
          tall = Math.max(2.6, 1.7 * H);
        for (let i = 0; i < 5; i++) {
          const lo = (tall * i) / 5,
            hi = (tall * (i + 1)) / 5,
            wide = 0.85 - 0.15 * i,
            deep = 0.36 - 0.045 * i;
          leg.prism(x0 + s * 0.5 * wide, 0, 0.5 * wide, deep, lo - (i ? 0 : 0.2), hi - 0.07, wall);
          leg.prism(x0 + s * 0.5 * (wide + 0.05), 0, 0.5 * wide + 0.03, deep + 0.05, hi - 0.07, hi, paint.cap);
        }
      }
      return;
    case 'trilithon': {
      const top = Math.max(2.6, 1.35 * H);
      for (const x of [0.05, L - 0.05]) leg.prism(x, 0, 0.3, 0.32, -0.3, top, shaded(wall, 0.94 + 0.1 * (x > 1 ? 1 : 0)), undefined, 0.84);
      leg.prism(L / 2, 0, L / 2 + 0.5, 0.36, top, top + 0.42, shaded(wall, 1.05), undefined, 0.92);
      return;
    }
    case 'bower': {
      const top = CLEAR + 0.25,
        n = 10;
      for (const y of [-0.22, 0.22])
        for (let i = 0; i < n; i++) {
          const at = (k: number): V => {
              const a = (Math.PI * k) / n;
              return [L / 2 - (L / 2) * Math.cos(a), y, top * Math.pow(Math.sin(a), 0.55)];
            },
            p = at(i),
            q = at(i + 1);
          leg.rail(p[0], q[0], y, y, p[2], q[2], 0.028, shaded(wood, 1.2));
          for (let j = 0; j < 3; j++) {
            const t = leg.roll(p[0] + 0.1 * j, 5),
              s = 0.12 + 0.1 * leg.roll(p[0], 6 + j),
              x = p[0] + (q[0] - p[0]) * t,
              z = p[2] + (q[2] - p[2]) * t;
            leg.face(
              [
                [x - s, y, z],
                [x, y * (1 + 2 * s), z - 0.4 * s],
                [x + s, y * 1.1, z + 0.2 * s],
                [x, y * 0.6, z + 0.8 * s],
              ],
              shaded(paint.body, 0.85 + 0.35 * t),
            );
          }
        }
      leaves(w, 0.7 * H, 0.1, L - 0.1, leg);
      return;
    }
    case 'posts':
      for (const x of [0, L]) post(leg, x, 1.5 * r, 1.25 * H, wood, paint.cap);
      if (L < 2.4) leg.rail(-0.15, L + 0.15, 0, 0, Math.max(CLEAR, 1.25 * H), Math.max(CLEAR, 1.25 * H), 0.06, wood);
      return;
    default: {
      const door = w.make.gate === 'door';
      if (!w.piers) for (const x of [0, L]) post(leg, x, r, H + 0.16, wood, paint.cap);
      if (door && H > 1.3) {
        const top = Math.max(CLEAR, H);
        for (const x of [0.05, L - 0.05]) leg.prism(x, 0, 0.06, 0.09, -0.1, top, wood);
        leg.prism(L / 2, 0, L / 2 + 0.14, 0.16, top, top + 0.14, wood, paint.cap);
      }
      leaves(w, H, 0.08, L - 0.08, leg);
    }
  }
}
