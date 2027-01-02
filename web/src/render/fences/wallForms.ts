/** What stands on a yard wall or leans on it, and boundaries of upright stones. The wall itself is yardWalls.ts. */
import type { BuildingVector as V } from '../urbanBuildingGeometry';
import type { YardWall } from '../boundaryWalls';
import { FENCES, ridge, type Paint } from './fenceForms';
import type { FenceMake, WallTop } from './fences';
import { shaded, type Leg } from './leg';

export interface TopWork {
  /** Stands on the top of the wall: z = 0 there. */
  leg: Leg;
  wall: YardWall;
  make: FenceMake;
  paint: Paint;
  /** Height of the coping over the wall top. */
  coping: number;
  /** Every pot, stone and bar; without it what shows from across the street. */
  fine: boolean;
  starts: boolean;
  ends: boolean;
}
const IRON = '#3c3f3b';

/** Flat stones on edge, leaning on each other. */
const cope = ({ leg, wall, paint, fine }: TopWork): void => {
  if (!fine) return;
  const n = Math.max(1, Math.round(leg.len / 0.3)),
    step = leg.len / n;
  for (let k = 0; k < n; k++) {
    const x = (k + 0.5) * step,
      u = leg.roll(x, 3);
    leg.prism(x, 0, 0.44 * step, wall.half * (0.85 + 0.2 * u), -0.03, 0.12 + 0.13 * leg.roll(x, 4), shaded(paint.cap, 0.86 + 0.28 * u), undefined, 0.78);
  }
};
/** Small stepped merlons. */
const merlons = ({ leg, wall, paint, coping, fine }: TopWork): void => {
  const n = Math.max(1, Math.round(leg.len / 0.85)),
    step = leg.len / n,
    r = Math.min(0.24, 0.32 * step);
  for (let k = 0; k < n; k++) {
    const x = (k + 0.5) * step;
    if (!fine) {
      leg.prism(x, 0, 0.8 * r, 0.8 * wall.half, -0.02, coping + 0.3, paint.body, paint.cap);
      continue;
    }
    leg.prism(x, 0, r, 0.8 * wall.half, -0.02, coping + 0.2, paint.body, paint.cap);
    leg.prism(x, 0, 0.55 * r, 0.8 * wall.half, coping + 0.2, coping + 0.36, paint.body, paint.cap);
  }
};
/** Cones of earth drawn up by hand at the ends and along the wall. */
const horns = ({ leg, wall, paint, starts, ends }: TopWork): void => {
  const n = Math.max(1, Math.round(leg.len / 3.2));
  for (let k = starts ? 0 : 1; k < n + (ends ? 1 : 0); k++) {
    const x = Math.min(leg.len - wall.half, Math.max(wall.half, (k * leg.len) / n)),
      hi = 0.42 + 0.16 * leg.roll(x, 3);
    leg.prism(x, 0, 1.05 * wall.half, 1.05 * wall.half, -0.1, 0.45 * hi, paint.body, paint.body, 0.72);
    leg.prism(x, 0, 0.75 * wall.half, 0.75 * wall.half, 0.45 * hi, hi, paint.body, paint.cap, 0.22);
  }
};
const thatch = ({ leg, wall, paint, coping }: TopWork): void => {
  const straw = `city3d:cover:thatch@8f7f58`;
  ridge(leg, 0, leg.len, wall.half + 0.26, coping * 0.3, 0.36, straw, shaded(straw, 0.7));
  const n = Math.max(1, Math.round(leg.len / 0.7));
  for (let k = 0; k < n; k++) leg.prism(((k + 0.5) * leg.len) / n, 0, 0.03, 0.13, coping * 0.3 + 0.27, coping * 0.3 + 0.39, shaded(paint.post, 1.2));
};
/** Upturned pots set in the coping. */
const pots = ({ leg, coping, fine }: TopWork): void => {
  if (!fine) return;
  const n = Math.max(1, Math.round(leg.len / 1.3));
  for (let k = 0; k < n; k++) {
    const x = ((k + 0.5) * leg.len) / n,
      u = leg.roll(x, 3),
      m = shaded('city3d:detail:fired-clay@9a6248', 0.85 + 0.3 * u),
      r = 0.1 + 0.03 * u,
      ring = (z: number, t: number): V[] => Array.from({ length: 6 }, (_, i) => [x + t * r * Math.cos((i * Math.PI) / 3), t * r * Math.sin((i * Math.PI) / 3), z]);
    const levels = [ring(coping - 0.05, 0.6), ring(coping + 0.1, 1), ring(coping + 0.2, 0.72), ring(coping + 0.25, 0.3)];
    for (let j = 1; j < levels.length; j++) for (let i = 0; i < 6; i++) leg.face([levels[j - 1][i], levels[j - 1][(i + 1) % 6], levels[j][(i + 1) % 6], levels[j][i]], m);
    leg.face(levels[3], m);
  }
};
/** Two rows of pierced blocks under a coping. */
const breeze = ({ leg, paint, coping, fine }: TopWork): void => {
  const size = 0.34,
    n = Math.max(1, Math.round(leg.len / size)),
    step = leg.len / n,
    m = shaded(paint.cap, 1.04);
  for (let row = 0; row <= 2; row++) leg.rail(0, leg.len, 0, 0, coping + row * size, coping + row * size, row === 2 ? 0.05 : 0.03, m);
  for (let k = 0; k <= n; k++) leg.prism(Math.min(leg.len - 0.02, Math.max(0.02, k * step)), 0, 0.025, 0.045, coping, coping + 2 * size, m);
  if (fine)
    for (let k = 0; k < n; k++)
      for (let row = 0; row < 2; row++) {
        const x = (k + 0.5) * step,
          z = coping + (row + 0.5) * size;
        for (const [a, b] of [
          [-1, 1],
          [1, 1],
          [-1, -1],
          [1, -1],
        ])
          leg.strip(x + a * 0.5 * step, x, 0, z, z + b * 0.5 * size, 0.022, m);
      }
};
const fenceOn =
  (form: string, height: number, over: Partial<FenceMake>) =>
  ({ leg, make, paint, coping, fine, starts, ends }: TopWork): void => {
    const tone = `city3d:detail:paint@${(make.tone ?? IRON).slice(1)}`;
    FENCES[form]({ leg, make: { ...make, ...over }, height: coping + height, paint: { ...paint, body: tone, cap: shaded(tone, 1.1), post: shaded(tone, 0.85) }, fine, starts, ends });
  };
export const TOPS: Record<WallTop, (w: TopWork) => void> = { cope, merlons, horns, thatch, pots, breeze, railing: fenceOn('railing', 0.8, { head: 'spear', plinth: 0 }), slats: fenceOn('slats', 0.75, { gap: 0.35 }) };

/** Piers engaged in the wall, and the latticed windows cut through it. `leg` stands on the ground, `top` is the wall's height there. */
export function wallDress(leg: Leg, wall: YardWall, make: FenceMake, paint: Paint, top: number): void {
  if (make.piers) {
    const n = Math.max(1, Math.round(leg.len / 3));
    for (let k = 0; k <= n; k++) leg.prism(Math.min(leg.len - 0.2, Math.max(0.2, (k * leg.len) / n)), 0, 0.2, wall.half + 0.07, -0.25, top + 0.1, paint.body, paint.cap, 0.94);
  }
  if (!make.pierced || top < 1.35) return;
  const n = Math.floor(leg.len / 2.6);
  for (let k = 0; k < n; k++) {
    const x = ((k + 0.5) * leg.len) / n,
      kind = Math.floor(4 * leg.roll(x, 3)),
      r = 0.33,
      z = top - 0.52;
    const outline: [number, number][] =
      kind === 0
        ? Array.from({ length: 6 }, (_, i) => [r * Math.cos((i * Math.PI) / 3), r * 0.9 * Math.sin((i * Math.PI) / 3)])
        : kind === 1
          ? [
              [-0.26, -0.24],
              [0, -0.29],
              [0.26, -0.24],
              [0.42, 0.2],
              [0.2, 0.29],
              [-0.2, 0.29],
              [-0.42, 0.2],
            ]
          : kind === 2
            ? [
                [0, -r],
                [r, 0],
                [0, r],
                [-r, 0],
              ]
            : [
                [-0.36, -0.27],
                [0.36, -0.27],
                [0.36, 0.27],
                [-0.36, 0.27],
              ];
    for (const s of [-1, 1]) {
      const y = s * (wall.half + 0.006),
        grow = (t: number, yy: number): V[] => outline.map(([u, v]) => [x + t * u, yy, z + t * v]);
      leg.face(grow(1.16, y), paint.cap);
      leg.face(grow(1, y + 0.004 * s), 'city3d:detail:recess@4a4640');
      for (const t of [-0.5, 0, 0.5]) {
        leg.strip(x - 0.26, x + 0.26, y + 0.01 * s, z + 0.34 * t, z + 0.34 * t, 0.014, shaded(paint.cap, 1.1));
        leg.rod(x + 0.34 * t, y + 0.01 * s, 0.014, z - 0.24, z + 0.24, shaded(paint.cap, 1.1));
      }
    }
  }
}

/** Upright stones side by side, riven and uneven; the great ones stand apart from each other. */
export function slabs(leg: Leg, make: FenceMake, height: number, paint: Paint, fine: boolean): void {
  const wide = make.broad ? 1.15 : 0.55,
    n = Math.max(1, Math.round(leg.len / wide)),
    step = leg.len / n;
  for (let k = 0; k < n; k++) {
    const x = (k + 0.5) * step,
      u = leg.roll(x, 3),
      v = leg.roll(x, 4),
      hi = height * (make.broad ? 0.72 + 0.45 * u : 0.84 + 0.26 * u),
      r = step * (make.broad ? 0.36 + 0.07 * v : 0.47),
      d = make.broad ? 0.24 + 0.1 * v : 0.06,
      lean = 0.12 * (v - 0.5),
      // One riven stone, without courses: the roughcast is the grain that has none.
      m = shaded(paint.body, 0.86 + 0.28 * leg.roll(x, 5), 'city3d:wall:plaster');
    const ring = (y: number): V[] => [
      [x - r, y, -0.25],
      [x + r, y, -0.25],
      [x + r * (0.96 + 0.06 * u), y, 0.55 * hi],
      [x + lean + r * (0.5 + 0.35 * u), 0.8 * y, hi * (0.9 + 0.08 * v)],
      [x + lean - r * (0.1 + 0.3 * v), 0.75 * y, hi],
      [x + lean - r * (0.75 + 0.15 * u), 0.85 * y, hi * (0.86 + 0.08 * u)],
      [x - r * (0.98 - 0.05 * v), y, 0.5 * hi],
    ];
    // Across the street a thin slab is one face, a great stone its four sides and its top.
    if (!fine) {
      if (make.broad) leg.prism(x, 0, r, 0.9 * d, -0.25, 0.95 * hi, m, shaded(m, 1.08), 0.8);
      else
        leg.face(
          [0, 1, 3, 5].map(i => ring(0)[i]),
          m,
        );
      continue;
    }
    const front = ring(-d),
      back = ring(d);
    leg.face(front, m);
    leg.face([...back].reverse(), shaded(m, 0.96));
    for (let i = 1; i < 7; i++) leg.face([front[i], back[i], back[(i + 1) % 7], front[(i + 1) % 7]], shaded(m, i > 1 && i < 6 ? 1.08 : 0.92));
  }
}
