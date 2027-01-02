/**
 * Houses lived in the open under roofs larger than their walls: the posts of Angkor, the woven walls of Bagan, the joglo
 * of Java that leaps over four masts, the kancha of fitted stone, the courts of the Yoruba that drink the rain.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { paced, ribbon } from './hearthHouse';
import { Hall } from './hutLong';
import { draw, pick } from './modernCells';
import { block, type ShapeSink } from './shapeSink';
import { rod } from './shell';
import { turned } from './steepGear';

export type VerandaPeople = 'khmer' | 'bagan' | 'java' | 'inca' | 'yoruba';
export interface VerandaBody {
  role: 'house' | 'hall' | 'kitchen' | 'range' | 'porch' | 'gate' | 'court' | 'kobi';
  at: [number, number];
  half: [number, number];
  /** Its ridge runs along the street. */
  along: boolean;
  lift: number;
  wall: number;
  rise: number;
  roof: 'gable' | 'hip' | 'joglo' | 'court' | 'lean';
  open: boolean;
  /** Side of its door: the street, right, back, left. */
  door: number;
  court: [number, number];
}
export interface VerandaPlan {
  people: VerandaPeople;
  bodies: VerandaBody[];
  walls: { tall: number; path: [number, number][] }[];
  stairs: [number, number, number, number][];
  goods: [string, number, number, number][];
  rank: number;
  seed: number;
}
export interface VerandaLook {
  walls: string[];
  covers: string[];
  /** Ridges and cut eaves, posts, floors, carved boards, doors. */
  trim: string;
  post: string;
  floor: string;
  carved: string;
  door: string;
  dark: string;
  stone: string;
  /** What shuts the ground. */
  fence: string[];
  jar: string;
}
export const VERANDA_DETAIL = { minimal: 0, flat: 1, v2: 2, crafted: 3, ultra: 4 } as const;
type P3 = readonly [number, number, number];

/** The body seen along its ridge: `v` runs with it, `u` across. */
class Body extends Hall<{ at: [number, number]; turn: number; seed: number }> {
  readonly w: number;
  readonly l: number;
  readonly floor: number;
  readonly eave: number;
  constructor(
    sink: ShapeSink,
    readonly b: VerandaBody,
    readonly plan: VerandaPlan,
    readonly look: VerandaLook,
    fine: number,
    readonly key: number,
  ) {
    super(sink, { at: b.at, turn: b.along ? 0 : -Math.PI / 2, seed: plan.seed + key * 17 }, fine);
    [this.w, this.l] = b.along ? [b.half[1], b.half[0]] : b.half;
    this.floor = b.lift;
    this.eave = b.lift + b.wall;
  }
  /** The side of the plan (street, right, back, left) as a wall of this frame: its length, and a point on it. */
  side(s: number): { half: number; on: (t: number, z: number, out?: number) => P3 } {
    const along = this.b.along,
      // Which axis the side closes, and on which hand.
      [ridge, sign] = along
        ? (
            [
              [false, -1],
              [true, 1],
              [false, 1],
              [true, -1],
            ] as const
          )[s]
        : (
            [
              [true, 1],
              [false, 1],
              [true, -1],
              [false, -1],
            ] as const
          )[s];
    return ridge ? { half: this.w, on: (t, z, out = 0) => [t, sign * (this.l + out), z] } : { half: this.l, on: (t, z, out = 0) => [sign * (this.w + out), t, z] };
  }
  piece(s: number, points: readonly (readonly [number, number])[], out: number, material: string): void {
    const on = this.side(s).on;
    this.out(
      points.map(([t, z]) => on(t, z, out)),
      [0, 0, this.floor + 0.5],
      material,
    );
  }
  bar(s: number, t0: number, t1: number, z0: number, z1: number, from: number, to: number, material: string): void {
    const on = this.side(s).on,
      [a, b] = [on(t0, z0, from), on(t1, z1, to)];
    this.box(a[0], a[1], a[2], b[0], b[1], b[2], material);
  }
  /** Gabled end or long wall up to the roof line. */
  walls(material: string, batter = 0): void {
    const { w, l, eave, floor, b } = this,
      k = 1 - batter;
    for (const u of [-1, 1])
      this.out(
        [
          [u * w, -l, floor],
          [u * w, l, floor],
          [u * w * k, l * (1 - (batter * w) / l), eave],
          [u * w * k, -l * (1 - (batter * w) / l), eave],
        ],
        [0, 0, floor],
        material,
      );
    for (const v of [-1, 1]) {
      const e = v * l * (1 - (batter * w) / l),
        top: P3[] =
          b.roof === 'gable'
            ? [
                [w * k, e, eave],
                [0, e, eave + b.rise - 0.05],
                [-w * k, e, eave],
              ]
            : [
                [w * k, e, eave],
                [-w * k, e, eave],
              ];
      this.out([[-w, v * l, floor], [w, v * l, floor], ...top], [0, 0, floor], material);
    }
  }
}

interface Pitch {
  /** Reach past the walls: at the eaves and at the gables. */
  over: [number, number];
  thick: number;
  /** How far the slope hangs, and how high the ridge lifts to its ends. */
  hang: number;
  lift: number;
}
/** A point of the underside of a slope: its side, up it (0 to 1), along the ridge (-1 to 1), and how much higher. */
function slope(h: Body, p: Pitch): (s: number, t: number, e: number, raise?: number) => [number, number, number] {
  const { w, l, eave, b } = h,
    drop = (b.rise / w) * p.over[0];
  return (s, t, e, raise = 0) => [
    s * (w + p.over[0]) * (1 - t),
    e * (l + p.over[1]) * (1 + (p.lift ? 0.05 * t * Math.abs(e) : 0)),
    eave - drop * (1 - p.hang) + (b.rise + drop * (1 - p.hang)) * ((1 - p.hang) * t + p.hang * t * t) + p.lift * Math.abs(e) ** 3 * (0.25 + 0.75 * t) + raise,
  ];
}
function gableRoof(h: Body, p: Pitch): void {
  const { l, eave, look, fine } = h,
    rows = [1, 2, 3, 5, 7][fine],
    n = p.lift ? [2, 4, 6, 8, 10][fine] : fine > 2 ? Math.max(2, Math.round(l / 0.8)) : 2,
    under: P3 = [0, 0, -30],
    at = slope(h, p);
  for (const s of [-1, 1])
    for (let i = 0; i < n; i++) {
      const [e0, e1] = [-1 + (2 * i) / n, -1 + (2 * (i + 1)) / n];
      for (let j = 0; j < rows; j++) {
        const lap = fine > 2 && j + 1 < rows ? 0.035 : 0;
        h.out([at(s, j / rows, e0, p.thick), at(s, j / rows, e1, p.thick), at(s, (j + 1) / rows, e1, p.thick - lap), at(s, (j + 1) / rows, e0, p.thick - lap)], under, pick(look.covers, draw(h.hut.seed, i, j)));
        if (lap) h.out([at(s, (j + 1) / rows, e0, p.thick - lap), at(s, (j + 1) / rows, e1, p.thick - lap), at(s, (j + 1) / rows, e1, p.thick), at(s, (j + 1) / rows, e0, p.thick)], [0, 0, eave], pick(look.covers, draw(h.hut.seed, i, j + 1)));
      }
      h.out([at(s, 0, e0), at(s, 0, e1), at(s, 0, e1, p.thick), at(s, 0, e0, p.thick)], [0, 0, eave], look.trim);
      for (let j = 0, m = p.hang ? rows : 1; j < m; j++) h.out([at(s, j / m, e0), at(s, j / m, e1), at(s, (j + 1) / m, e1), at(s, (j + 1) / m, e0)], [0, 0, 99], look.dark);
      // The ridge, a course of its own.
      if (fine > 0) h.out([at(s, 0.93, e0, p.thick + 0.06), at(s, 0.93, e1, p.thick + 0.06), at(s, 1, e1, p.thick + 0.12), at(s, 1, e0, p.thick + 0.12)], under, look.trim);
    }
  for (const e of [-1, 1])
    for (const s of [-1, 1])
      for (let j = 0; j < rows; j++) {
        const [a, c] = [at(s, j / rows, e), at(s, (j + 1) / rows, e)];
        h.out([a, c, [c[0], c[1], c[2] + p.thick], [a[0], a[1], a[2] + p.thick]], [0, 0, eave], look.trim);
      }
  if (fine < 2) return;
  for (const e of [-1, 1]) {
    // Gable boards, and what they do where they meet.
    for (const s of [-1, 1])
      rod(
        h.sink,
        Array.from({ length: 6 }, (_, j) => at(s, j / 5, e, p.thick * 0.5)).map(([u, v, z]) => h.at(u, v + e * 0.03, z)),
        0.07,
        0.07,
        4,
        look.carved,
      );
    const tip = at(1, 1, e, p.thick);
    if (h.plan.people === 'khmer') rod(h.sink, [h.at(0, tip[1], tip[2] - 0.1), h.at(0, tip[1] + e * 0.16, tip[2] + 0.35), h.at(0, tip[1] + e * 0.05, tip[2] + 0.75)], 0.07, 0.02, 5, look.carved);
    if (h.plan.people === 'bagan') for (const s of [-1, 1]) h.pole([0, tip[1], tip[2] - 0.05], [s * 0.34, tip[1], tip[2] + 0.5], 0.045, look.carved, 0.03);
  }
}
/** A roof of four slopes given by its rings, from the eaves to the ridge. */
function ringRoof(h: Body, rings: [u: number, v: number, z: number][], thick: number): void {
  const { look, fine } = h,
    under: P3 = [0, 0, -40],
    corner = ([u, v, z]: [number, number, number], k: number, raise = 0): P3 => [(k === 1 || k === 2 ? 1 : -1) * u, (k > 1 ? 1 : -1) * v, z + raise];
  for (let i = 0; i + 1 < rings.length; i++) {
    const rows = Math.max(1, Math.round([1, 1, 2, 3, 4][fine] * (rings.length > 2 ? 0.7 : 1.4)));
    for (let j = 0; j < rows; j++) {
      const mix = (t: number): [number, number, number] => [0, 1, 2].map(q => rings[i][q] + (rings[i + 1][q] - rings[i][q]) * t) as [number, number, number],
        [a, b] = [mix(j / rows), mix((j + 1) / rows)],
        lap = fine > 2 && j + 1 < rows ? 0.035 : 0;
      for (let k = 0; k < 4; k++) {
        const q = (k + 1) % 4,
          face = [corner(a, k, thick), corner(a, q, thick), corner(b, q, thick - lap), corner(b, k, thick - lap)];
        h.out(b[0] < 1e-3 && k % 2 === 0 ? face.slice(0, 3) : face, under, pick(look.covers, draw(h.hut.seed, k + i * 4, j)));
        if (lap) h.out([corner(b, k, thick - lap), corner(b, q, thick - lap), corner(b, q, thick), corner(b, k, thick)], [0, 0, rings[0][2]], pick(look.covers, draw(h.hut.seed, k + i * 4, j + 1)));
      }
    }
  }
  const first = rings[0],
    last = rings[rings.length - 1];
  for (let k = 0; k < 4; k++) h.out([corner(first, k), corner(first, (k + 1) % 4), corner(first, (k + 1) % 4, thick), corner(first, k, thick)], [0, 0, first[2]], look.trim);
  h.out(
    [0, 1, 2, 3].map(k => corner([first[0], first[1], first[2] + 0.02], k)),
    [0, 0, 99],
    look.dark,
  );
  if (fine < 1) return;
  // Ridge and hips under their own row of tiles or straw.
  rod(h.sink, [h.at(0, -last[1] - 0.1, last[2] + thick + 0.04), h.at(0, last[1] + 0.1, last[2] + thick + 0.04)], 0.11, 0.11, 5, look.trim);
  if (fine > 1)
    for (let k = 0; k < 4; k++)
      rod(
        h.sink,
        rings.map(r => h.at(...corner(r, k, thick))),
        0.08,
        0.08,
        4,
        look.trim,
      );
  if (h.plan.people === 'java' && fine > 1) for (const e of [-1, 1]) rod(h.sink, [h.at(0, e * last[1], last[2] + thick), h.at(0, e * (last[1] + 0.22), last[2] + thick + 0.3), h.at(0, e * (last[1] + 0.12), last[2] + thick + 0.55)], 0.07, 0.03, 4, look.carved);
}

/** An opening laid on a wall with its frame; wider at its foot by `trap`. */
function opening(h: Body, s: number, t: number, half: number, z0: number, z1: number, back: string, frame: string, size: number, trap = 0): void {
  const on = h.side(s).on;
  const end = (at: number): Vertex3 => h.at(on(at, 0)[0], on(at, 0)[1], z0);
  h.sink.opening?.(z0 - h.floor < 0.3 ? 'door' : 'window', end(t - half), end(t + half), z1);
  h.piece(
    s,
    [
      [t - half - trap, z0],
      [t + half + trap, z0],
      [t + half, z1],
      [t - half, z1],
    ],
    0.02,
    back,
  );
  if (h.fine < 2) return;
  if (!trap) for (const q of [-1, 1]) h.bar(s, t + q * half, t + q * (half + size), z0, z1, -0.03, 0.07, frame);
  h.bar(s, t - half - size, t + half + size, z1, z1 + size * 1.3, -0.03, 0.09, frame);
}
function shutters(h: Body, s: number, t: number, half: number, z0: number, z1: number): void {
  const { look, fine } = h;
  opening(h, s, t, half, z0, z1, look.dark, look.post, 0.07);
  if (fine < 3) return;
  // Slats turned on their pins.
  const n = fine > 3 ? 7 : 4;
  for (let i = 0; i < n; i++) h.bar(s, t - half, t + half, z0 + ((z1 - z0) * (i + 0.3)) / n, z0 + ((z1 - z0) * (i + 0.65)) / n, 0.02, 0.05, look.carved);
}

function raised(h: Body): void {
  const { w, l, floor, eave, b, look, fine, plan } = h,
    khmer = plan.people === 'khmer',
    porch = b.role === 'porch',
    nu = Math.max(1, Math.round((2 * w) / 2.1)),
    nv = Math.max(1, Math.round((2 * l) / 2.3));
  if (floor > 0.3)
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        if (fine < 1 && i % nu && j % nv) continue;
        const [u, v] = [-w + 0.12 + ((2 * w - 0.24) * i) / nu, -l + 0.12 + ((2 * l - 0.24) * j) / nv];
        h.pole([u, v, 0], [u, v, porch && (i % nu === 0 || j % nv === 0) ? eave : floor], khmer ? 0.11 : 0.085, look.post, khmer ? 0.1 : 0.08);
      }
  if (floor > 0.05) h.box(-w - 0.08, -l - 0.08, floor - 0.16, w + 0.08, l + 0.08, floor, look.floor);
  if (porch) {
    // One slope from the house down to its own posts.
    const from = -1,
      high = eave + b.rise,
      low = eave - 0.15,
      o = 0.45,
      rim = ([u, z]: [number, number], v: number, raise: number): P3 => [u, v, z + raise],
      [p, q]: [[number, number], [number, number]] = [
        [from * (w + o), low],
        [w + 0.25, high],
      ];
    h.out([rim(p, -l - o, 0.1), rim(p, l + o, 0.1), rim(q, l + o, 0.1), rim(q, -l - o, 0.1)], [0, 0, -30], look.covers[0]);
    h.out([rim(p, -l - o, 0), rim(p, l + o, 0), rim(q, l + o, 0), rim(q, -l - o, 0)], [0, 0, 99], look.dark);
    h.out([rim(p, -l - o, 0), rim(p, l + o, 0), rim(p, l + o, 0.1), rim(p, -l - o, 0.1)], [0, 0, low], look.trim);
    for (const v of [-l - o, l + o]) h.out([rim(p, v, 0), rim(q, v, 0), rim(q, v, 0.1), rim(p, v, 0.1)], [0, 0, low], look.trim);
    if (fine > 1)
      // A rail but for the head of the stair.
      for (const s of [1, 3]) {
        h.bar(s, -w, w, floor + 0.75, floor + 0.83, -0.08, 0, look.post);
        for (let t = -w + 0.3; t < w; t += fine > 2 ? 0.3 : 0.6) h.bar(s, t, t + 0.05, floor, floor + 0.75, -0.06, -0.02, look.carved);
      }
    return;
  }
  h.walls(pick(look.walls, draw(h.hut.seed, 2)));
  gableRoof(h, khmer ? { over: [0.55, 0.5], thick: 0.14, hang: 0.16, lift: 0.3 } : { over: [0.6, 0.45], thick: 0.16, hang: 0.06, lift: 0.12 });
  if (fine < 1) return;
  const z = floor + 0.02;
  for (let s = 0; s < 4; s++) {
    const { half } = h.side(s),
      n = Math.max(1, Math.round((2 * half) / 1.75));
    for (let i = 0; i < n; i++) {
      const t = -half + (2 * half * (i + 0.5)) / n;
      if (s === b.door && i === n >> 1) opening(h, s, t, 0.45, z, z + 1.85, look.dark, look.post, 0.09);
      else if (fine > 1 && (s !== 2 || i % 2)) shutters(h, s, t, 0.36, z + 0.75, z + 1.65);
    }
    if (fine < 3) continue;
    // Boards or mats between the posts of the frame.
    for (let i = 0; i <= n; i++) h.bar(s, -half + (2 * half * i) / n - 0.05, -half + (2 * half * i) / n + 0.05, z, eave - 0.05, 0, 0.05, look.post);
    h.bar(s, -half, half, z + 0.55, z + 0.62, 0, 0.04, look.post);
  }
  if (khmer && fine > 1) {
    // Rays of boards in the gable.
    for (const s of h.b.along ? [1, 3] : [0, 2]) for (let i = -2; i <= 2; i++) h.bar(s, i * w * 0.3 - 0.03, i * w * 0.3 + 0.03, eave, eave + b.rise * (1 - Math.abs(i) * 0.33) - 0.15, 0, 0.05, look.carved);
  }
  if (plan.rank > 0.6 && fine > 2)
    // A carved board hangs from the long eaves.
    for (const u of [-1, 1]) for (let v = -l - 0.3; v < l + 0.2; v += 0.34) h.box(u * (w + 0.56), v, eave - 0.62, u * (w + 0.6), v + 0.3, eave - 0.36 - 0.06 * (Math.round(v * 3) % 2), look.carved);
}

function javanese(h: Body): void {
  const { w, l, floor, eave, b, look, fine } = h,
    o = b.roof === 'joglo' ? 0.95 : 0.8;
  if (floor > 0.05) h.box(-w - 0.45, -l - 0.45, 0, w + 0.45, l + 0.45, floor, look.stone);
  if (b.roof === 'gable') {
    if (!b.open) h.walls(look.walls[0]);
    gableRoof(h, { over: [b.role === 'gate' ? 0.45 : 0.6, 0.4], thick: 0.12, hang: 0, lift: 0 });
    if (b.role === 'gate') for (const v of [-1, 1]) h.box(-w, v * l, 0, w, v * (l - 0.35), eave, look.stone);
  } else {
    const low = eave - 0.28;
    if (b.roof === 'hip')
      ringRoof(
        h,
        [
          [w + o, l + o, low],
          [w * 0.62, l - w * 0.38 + 0.2, eave + b.rise * 0.34],
          [0, Math.max(0.5, l - w * 0.9), eave + b.rise],
        ],
        0.12,
      );
    // The low skirt, a second, then the leap over the masts.
    else
      ringRoof(
        h,
        [
          [w + o, l + o, low],
          [w * 0.66, l * 0.68, eave + 0.17 * b.rise],
          [w * 0.4, l * 0.45, eave + 0.4 * b.rise],
          [0, l * 0.24, eave + b.rise],
        ],
        0.12,
      );
  }
  if (fine < 1) return;
  const masts = [-1, 1].flatMap(u => [-1, 1].map(v => [u * w * 0.36, v * l * 0.36]));
  if (b.open && b.role !== 'gate') {
    for (const [u, v] of masts) {
      h.box(u - 0.2, v - 0.2, floor, u + 0.2, v + 0.2, floor + 0.3, look.stone);
      h.box(u - 0.12, v - 0.12, floor + 0.3, u + 0.12, v + 0.12, eave + 0.3 * b.rise, look.carved);
    }
    if (fine > 1)
      // Beams in tiers, each a little wider than the one below.
      for (let k = 0; k < 3; k++) {
        const z = eave + 0.1 + k * 0.17,
          e = 0.1 + k * 0.12;
        for (const u of [-1, 1]) h.box(u * (w * 0.36 + e), -l * 0.36 - e, z, u * (w * 0.36 + e - 0.14), l * 0.36 + e, z + 0.14, look.carved);
        for (const v of [-1, 1]) h.box(-w * 0.36 - e, v * (l * 0.36 + e), z, w * 0.36 + e, v * (l * 0.36 + e - 0.14), z + 0.14, look.carved);
      }
    const ring = [
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
      [1, 0.33],
      [1, -0.33],
      [-1, 0.33],
      [-1, -0.33],
      [0.36, 1],
      [-0.36, 1],
      [0.36, -1],
      [-0.36, -1],
    ];
    for (const [u, v] of ring) {
      h.box(u * w - 0.16, v * l - 0.16, floor, u * w + 0.16, v * l + 0.16, floor + 0.22, look.stone);
      h.box(u * w - 0.08, v * l - 0.08, floor + 0.2, u * w + 0.08, v * l + 0.08, eave, look.post);
    }
    return;
  }
  if (b.open) return;
  if (b.roof !== 'gable') h.walls(look.walls[0]);
  const s0 = b.door;
  for (let s = 0; s < 4; s++) {
    const { half } = h.side(s),
      n = Math.max(1, Math.round((2 * half) / (s === s0 ? 1.45 : 2.4)));
    for (let i = 0; i < n; i++) {
      const t = -half + (2 * half * (i + 0.5)) / n,
        mid = i === n >> 1;
      if (s === s0) {
        // The carved partition: three doors, panels between them.
        if (mid || (n > 4 && (i === 1 || i === n - 2))) opening(h, s, t, mid ? 0.55 : 0.42, floor, floor + (mid ? 2.05 : 1.85), mid ? look.door : look.dark, look.carved, 0.1);
        else if (fine > 1) {
          h.bar(s, t - 0.5, t + 0.5, floor + 0.15, floor + 1.95, 0, 0.04, look.door);
          if (fine > 2)
            for (const [z0, z1] of [
              [0.3, 0.85],
              [1, 1.8],
            ])
              h.bar(s, t - 0.36, t + 0.36, floor + z0, floor + z1, 0.03, 0.06, look.carved);
        }
      } else if (fine > 1 && s !== 2) shutters(h, s, t, 0.36, floor + 0.85, floor + 1.75);
    }
    if (fine > 1) for (let i = 0; i <= n; i++) h.bar(s, -half + (2 * half * i) / n - 0.06, -half + (2 * half * i) / n + 0.06, floor, eave - 0.1, 0, 0.06, look.post);
  }
}

function incan(h: Body): void {
  const { w, eave, l, b, look, fine } = h,
    lean = 0.05,
    stones = pick(look.walls, draw(h.hut.seed, 2));
  h.walls(stones, lean);
  const pitch: Pitch = { over: [0.4, -0.02], thick: 0.34, hang: -0.06, lift: 0 };
  gableRoof(h, pitch);
  if (fine < 1) return;
  const { half } = h.side(b.door),
    n = half > 3 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const t = -half + (2 * half * (i + 0.5)) / n;
    opening(h, b.door, t, 0.48, 0, 1.95, look.dark, look.stone, 0.16, 0.1);
    // The second jamb, for those the city honours.
    if (h.plan.rank > 0.6 && fine > 2)
      for (const q of [-1, 1])
        h.piece(
          b.door,
          [
            [t + q * 0.62, 0],
            [t + q * 0.82, 0],
            [t + q * 0.72, 1.95],
            [t + q * 0.54, 1.95],
          ],
          0.03,
          look.stone,
        );
  }
  if (fine < 2) return;
  for (let s = 0; s < 4; s++) {
    const side = h.side(s);
    if (s === b.door)
      for (let t = -side.half + 0.8; t < side.half - 0.5; t += 1.25)
        if (Array.from({ length: n }, (_, i) => -half + (2 * half * (i + 0.5)) / n).every(d => Math.abs(d - t) > 0.95))
          h.piece(
            s,
            [
              [t - 0.22, 1.2],
              [t + 0.22, 1.2],
              [t + 0.17, 1.75],
              [t - 0.17, 1.75],
            ],
            -0.045,
            look.dark,
          );
    // Courses of fitted stone, no two joints over one another.
    if (fine > 2)
      for (let j = 0; j < 5; j++)
        for (let i = 0, c = Math.round((2 * side.half) / 1.1); i < c; i++) {
          const k = draw(h.hut.seed, i + s * 31, j);
          if (k < 0.55) continue;
          const t = -side.half + (2 * side.half * (i + 0.5 * (j % 2) * 0.6)) / c + 0.1,
            z = (eave / 5) * j;
          if (s === b.door && z < 2.1 && t > -half) continue;
          h.piece(
            s,
            [
              [t, z + 0.03],
              [Math.min(t + 0.8, side.half - 0.15), z + 0.03],
              [Math.min(t + 0.78, side.half - 0.17), z + eave / 5 - 0.03],
              [t + 0.02, z + eave / 5 - 0.03],
            ],
            0.012 - lean * w * (z / eave),
            pick(look.walls, draw(h.hut.seed, i, j + 9)),
          );
        }
  }
  // Pegs of stone in the gables hold the ropes of the roof.
  for (const v of [-1, 1]) {
    for (const u of [-1, 1]) for (const k of [0.25, 0.6]) h.pole([u * w * (1 - k) * 0.86, v * (l - 0.1), eave + b.rise * k - 0.05], [u * w * (1 - k) * 0.86, v * (l + 0.32), eave + b.rise * k - 0.05], 0.09, look.stone, 0.08);
    h.piece(
      b.along ? (v > 0 ? 1 : 3) : v > 0 ? 0 : 2,
      [
        [-0.26, eave + 0.3 * b.rise],
        [0.26, eave + 0.3 * b.rise],
        [0.2, eave + 0.3 * b.rise + 0.7],
        [-0.2, eave + 0.3 * b.rise + 0.7],
      ],
      -lean * w + 0.03,
      look.dark,
    );
  }
  const roof = slope(h, pitch);
  if (fine > 2) for (const k of [0.25, 0.6]) for (const u of [-1, 1]) h.pole(roof(u, k, -1, 0.35), roof(u, k, 1, 0.35), 0.03, look.trim, 0.03);
}

/** A post of a Yoruba walk: a figure the carver of the lineage left, as the eye reads it from the court. */
function carvedPost(h: Body, u: number, v: number, z0: number, z1: number, rank: number): void {
  const tall = z1 - z0;
  if (h.fine < 3 || rank < 0.3) return h.pole([u, v, z0], [u, v, z1], 0.09, h.look.post, 0.08);
  const p = h.at(u, v, 0);
  turned(
    h.sink,
    { x: p.x, y: p.y, z: 0 },
    [
      [0.14, z0],
      [0.14, z0 + 0.12 * tall],
      [0.09, z0 + 0.16 * tall],
      [0.15, z0 + 0.32 * tall],
      [0.1, z0 + 0.47 * tall],
      [0.13, z0 + 0.56 * tall],
      [0.09, z0 + 0.64 * tall],
      [0.15, z0 + 0.74 * tall],
      [0.08, z0 + 0.84 * tall],
      [0.13, z1],
    ],
    h.fine > 3 ? 8 : 6,
    h.look.carved,
  );
}
function yoruban(h: Body): void {
  const { w, l, floor, eave, b, look, fine, plan } = h,
    wall = look.walls[0];
  h.box(-w - 0.3, -l - 0.3, 0, w + 0.3, l + 0.3, b.roof === 'court' ? 0.02 : floor, look.floor);
  if (b.roof === 'gable') {
    gableRoof(h, { over: [0.5, 0.35], thick: 0.26, hang: 0.04, lift: 0 });
    for (const u of [-1, 1]) for (const v of fine > 1 ? [-1, 1] : [1]) carvedPost(h, u * (w - 0.15), v * (l - 0.15), floor, eave, 1);
    return;
  }
  if (b.roof === 'hip') {
    h.walls(wall);
    ringRoof(
      h,
      [
        [w + 0.75, l + 0.75, eave - 0.45],
        [0, Math.max(0.3, l - w), eave + b.rise],
      ],
      0.26,
    );
  } else {
    // (u across, v along): the ranges round the court, each with its walk towards it.
    const [cv, cu] = b.court,
      ridge = [(w + cu) / 2, (l + cv) / 2],
      ring = (u: number, v: number, z: number): P3[] => [
        [-u, -v, z],
        [u, -v, z],
        [u, v, z],
        [-u, v, z],
      ],
      o = 0.7,
      inner = 1.15,
      rings = [ring(w + o, l + o, eave - 0.42), ring(ridge[0], ridge[1], eave + b.rise), ring(cu - inner * 0.55, cv - inner * 0.55, eave - 0.55)],
      rows = [1, 1, 2, 4, 5][fine],
      up = (q: P3, z: number): P3 => [q[0], q[1], q[2] + z],
      // Where the straw lies over a wall or a post of side k, `at` metres from the middle of the court.
      under = (k: number, at: number): number => {
        const axis = k % 2 ? 0 : 1,
          [from, to] = [rings[1][2], at > ridge[axis] ? rings[0][2] : rings[2][2]];
        return from[2] + ((to[2] - from[2]) * (at - ridge[axis])) / (to[axis] - ridge[axis]);
      };
    for (let i = 0; i < 2; i++)
      for (let k = 0; k < 4; k++)
        for (let j = 0; j < rows; j++) {
          const q = (k + 1) % 4,
            mix = (c: number, t: number, z: number): P3 => [0, 1, 2].map(x => rings[i][c][x] + (rings[i + 1][c][x] - rings[i][c][x]) * t + (x > 1 ? z : 0)) as unknown as P3;
          h.out([mix(k, j / rows, 0.25), mix(q, j / rows, 0.25), mix(q, (j + 1) / rows, 0.25 - (fine > 2 ? 0.035 : 0)), mix(k, (j + 1) / rows, 0.25 - (fine > 2 ? 0.035 : 0))], [0, 0, -60], pick(look.covers, draw(h.hut.seed, k + 4 * i, j)));
          if (fine > 2 && j + 1 < rows)
            h.out(
              [mix(k, (j + 1) / rows, 0.215), mix(q, (j + 1) / rows, 0.215), mix(q, (j + 1) / rows, 0.25), mix(k, (j + 1) / rows, 0.25)],
              i ? [0, 0, eave] : ([rings[1][k][0] + rings[1][q][0], rings[1][k][1] + rings[1][q][1], eave].map((v, x) => (x < 2 ? v * 0.25 : v)) as unknown as P3),
              pick(look.covers, draw(h.hut.seed, k + 4 * i, j + 1)),
            );
        }
    for (let k = 0; k < 4; k++) {
      const q = (k + 1) % 4,
        mid = (r: P3[]): P3 => [(r[k][0] + r[q][0]) / 2, (r[k][1] + r[q][1]) / 2, r[k][2]];
      h.out([rings[0][k], rings[0][q], up(rings[0][q], 0.25), up(rings[0][k], 0.25)], [0, 0, eave], look.trim);
      h.out([rings[2][k], rings[2][q], up(rings[2][q], 0.25), up(rings[2][k], 0.25)], mid(rings[1]), look.trim);
      h.out([rings[0][k], rings[0][q], rings[1][q], rings[1][k]], [0, 0, 99], look.dark);
      h.out([rings[2][k], rings[2][q], rings[1][q], rings[1][k]], [0, 0, 99], look.dark);
      if (fine > 0) rod(h.sink, [h.at(...up(rings[1][k], 0.3)), h.at(...up(rings[1][q], 0.3))], 0.13, 0.13, 5, look.trim);
      // Walls: outside blind, towards the walk pierced by the doors of the rooms.
      const [a, c] = [ring(w, l, 0), ring(cu + inner, cv + inner, 0)];
      h.out([a[k], a[q], up(a[q], under(k, k % 2 ? w : l)), up(a[k], under(k, k % 2 ? w : l))], [0, 0, 1], wall);
      const m = mid(a);
      h.out([c[k], c[q], up(c[q], under(k, (k % 2 ? cu : cv) + inner)), up(c[k], under(k, (k % 2 ? cu : cv) + inner))], [m[0], m[1], 1], wall);
      const long = Math.hypot(c[q][0] - c[k][0], c[q][1] - c[k][1]),
        n = Math.max(1, Math.round(long / 2.6)),
        on = (r: P3[], t: number, z: number, pull = 0): P3 => {
          const p = [r[k][0] + (r[q][0] - r[k][0]) * t, r[k][1] + (r[q][1] - r[k][1]) * t],
            d = Math.hypot(...mid(r).slice(0, 2)) || 1;
          return [p[0] - (mid(r)[0] / d) * pull, p[1] - (mid(r)[1] / d) * pull, z];
        };
      if (fine > 0)
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n,
            g = 0.42 / long;
          const jamb = (u: number): Vertex3 => h.at(on(c, u, 0.1)[0], on(c, u, 0.1)[1], 0.1);
          h.sink.opening?.('door', jamb(t - g), jamb(t + g), 1.75);
          h.out([on(c, t - g, 0.1, 0.02), on(c, t + g, 0.1, 0.02), on(c, t + g, 1.75, 0.02), on(c, t - g, 1.75, 0.02)], [m[0], m[1], 1], i % 2 ? look.door : look.dark);
        }
      // The posts of the walk stand at the edge of the court, on its kerb.
      const e = ring(cu, cv, 0),
        edge = Math.hypot(e[q][0] - e[k][0], e[q][1] - e[k][1]),
        posts = Math.max(1, Math.round(edge / 1.9));
      if (fine > 0) for (let i = 0; i < posts; i++) carvedPost(h, e[k][0] + ((e[q][0] - e[k][0]) * i) / posts, e[k][1] + ((e[q][1] - e[k][1]) * i) / posts, 0.15, under(k, k % 2 ? cu : cv), plan.rank);
      h.out([up(c[k], 0.15), up(c[q], 0.15), up(e[q], 0.15), up(e[k], 0.15)], [0, 0, -9], look.floor);
      h.out([e[k], e[q], up(e[q], 0.15), up(e[k], 0.15)], m, look.floor);
    }
    // Jars under the eaves, where the rain falls.
    if (fine > 1)
      for (const [u, v] of [
        [-1, -1],
        [1, 1],
        [-1, 1],
      ])
        jar(h.sink, h.at(u * (cu - 0.45), v * (cv - 0.45), 0), 0.34, look.jar, fine);
  }
  if (fine < 1) return;
  opening(h, b.door, 0, 0.6, floor, floor + 1.95, look.door, look.carved, 0.14);
  if (fine > 2) {
    // A band of red earth, polished each year, at the foot of the walls.
    for (let s = 0; s < 4; s++) {
      const { half } = h.side(s);
      for (const [a, c] of s === b.door
        ? [
            [-half, -0.76],
            [0.76, half],
          ]
        : [[-half, half]])
        h.bar(s, a, c, 0.02, 0.62, -0.02, 0.025, look.walls[1]);
    }
  }
}

function jar(sink: ShapeSink, at: { x: number; y: number; z: number }, r: number, material: string, fine: number): void {
  turned(
    sink,
    at,
    [
      [r * 0.5, 0],
      [r, r * 0.95],
      [r * 0.9, r * 1.6],
      [r * 0.5, r * 2.05],
      [r * 0.62, r * 2.25],
    ],
    fine > 2 ? 10 : 6,
    material,
  );
}

export function verandaHouse(sink: ShapeSink, plan: VerandaPlan, look: VerandaLook, detail: keyof typeof VERANDA_DETAIL): void {
  const fine = VERANDA_DETAIL[detail],
    { people } = plan,
    build = { khmer: raised, bagan: raised, java: javanese, inca: incan, yoruba: yoruban }[people];
  plan.bodies.forEach((b, i) => {
    const h = new Body(sink, b, plan, look, fine, i);
    if (sink.room && !b.open && b.role !== 'porch' && b.role !== 'gate') {
      const ring = (u: number, v: number): Vertex3[] => h.box4(u, -v, v).map(([p, q]) => h.at(p, q, 0));
      // The rooms of a court end at its walk.
      sink.room(ring(h.w, h.l), h.floor, h.eave, b.roof === 'court' ? { court: ring(b.court[1] + 1.15, b.court[0] + 1.15) } : undefined);
    }
    build(h);
  });
  for (const { tall, path } of plan.walls) {
    if (people === 'bagan') {
      if (fine < 1) continue;
      for (const p of paced(path, fine > 2 ? 0.42 : 0.9))
        rod(
          sink,
          [
            { x: p.x, y: p.y, z: 0 },
            { x: p.x, y: p.y, z: tall },
          ],
          0.03,
          0.025,
          3,
          look.fence[0],
        );
      for (const z of [0.35, 0.95])
        for (let i = 0; i + 1 < path.length; i++)
          rod(
            sink,
            [
              { x: path[i][0], y: path[i][1], z },
              { x: path[i + 1][0], y: path[i + 1][1], z },
            ],
            0.03,
            0.03,
            3,
            look.fence[0],
          );
      continue;
    }
    const inca = people === 'inca';
    ribbon(sink, path, inca ? 0.75 : 0.4, inca ? 0.55 : 0.36, tall, (i, j) => pick(look.fence, draw(plan.seed, i, j)), look.stone, fine > 2 && inca ? 4 : 1);
    if (fine > 1 && people === 'java') ribbon(sink, path, 0.62, 0.3, tall + 0.14, () => look.covers[0], look.trim);
    if (fine < 1 || !inca) continue;
    // The one door of the kancha: jambs that lean together under a long stone.
    const [a, b] = [path[0], path[path.length - 1]],
      m = [(a[0] + b[0]) / 2, a[1]];
    for (const s of [-1, 1])
      sink.face(
        [
          [0.66, 0],
          [0.66, 2.1],
          [0.5, 2.1],
        ]
          .map(([u, z]) => ({ x: m[0] + s * u, y: m[1] - 0.33, z }))
          .sort((p, q) => s * (q.x - p.x)),
        look.stone,
      );
    block(sink, m[0], m[1], 2.1, 2.2, 0.72, 0.42, 0, look.stone);
  }
  for (const [x, y, lift] of plan.stairs) {
    if (fine < 1) continue;
    const n = Math.max(3, Math.round(lift / 0.24)),
      far = lift * 0.62;
    for (const s of [-1, 1])
      rod(
        sink,
        [
          { x: x + s * 0.5, y: y - far, z: 0 },
          { x: x + s * 0.5, y, z: lift },
        ],
        0.06,
        0.06,
        4,
        look.post,
      );
    for (let i = 1; i < n; i++) block(sink, x, y - far * (1 - i / n), (lift * i) / n - 0.05, 1, 0.24, 0.05, 0, look.floor);
  }
  if (fine < 2) return;
  for (const [kind, x, y] of plan.goods)
    if (kind === 'jars') for (let i = 0; i < 3; i++) jar(sink, { x: x + 0.62 * (i - 1), y: y + 0.2 * (i % 2), z: 0 }, 0.24 + 0.1 * draw(plan.seed, i, 70), look.jar, fine);
    else if (kind === 'bed') {
      block(sink, x, y, 0.42, 1.9, 1.3, 0.07, 0, look.floor);
      for (const u of [-0.85, 0.85]) for (const v of [-0.55, 0.55]) block(sink, x + u, y + v, 0, 0.09, 0.09, 0.42, 0, look.post);
    }
}
