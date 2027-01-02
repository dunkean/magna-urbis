/**
 * Round homes, each cell a skin turned about its middle: stone corbelled into a hive, straw on a
 * ring of wattle standing in the marsh, turf and scrap over a pit, or the body of a great mushroom. Nothing is a perfect
 * circle; the matter of each people does the rest.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { rod } from './shell';
import { block, loft, type ShapeSink } from './shapeSink';

export type RoundMatter = 'corbel' | 'straw' | 'scrap' | 'cap';
export interface RoundCell {
  at: [x: number, y: number];
  radius: number;
  /** Height where the roof starts, and what it rises over it. */
  wall: number;
  rise: number;
  /** Direction its door looks to, none for a cell one enters from another. */
  door?: number;
  seed: number;
}
export interface RoundPlan {
  matter: RoundMatter;
  cells: RoundCell[];
  /** Height of the platform over the ground, and its reach past the walls; 0 on the ground. */
  deck: number;
  reach: number;
  /** Size of the people, for doors and ribs. */
  body: number;
  /** Great houses wear more of their people's work. */
  rich: boolean;
}
export interface RoundLook {
  /** Skins of the roof, mixed from one piece to the next. */
  skins: readonly string[];
  wall: string;
  /** Lower part of a wall the water reaches. */
  wet: string;
  frame: string;
  door: string;
  dark: string;
  deck: string;
  post: string;
  under: string;
  stone: string;
}
export const ROUND_DETAIL = { minimal: { fine: 0 }, flat: { fine: 1 }, v2: { fine: 2 }, crafted: { fine: 3 }, ultra: { fine: 4 } } as const;
/** A straight pole. */
const pole = (sink: ShapeSink, a: Vertex3, b: Vertex3, r: number, material: string, sides: number): void => rod(sink, [a, b], r, r * 0.9, sides, material);
const SIDES = [9, 14, 18, 24, 32] as const;

/** A steady number between 0 and 1 for a piece of a house. */
const draw = (seed: number, i: number): number => {
  const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return v - Math.floor(v);
};
/** How far a hand-built wall strays from its circle. */
const stray = (seed: number, a: number, much: number): number => 1 + much * (Math.sin(2 * a + seed) * 0.5 + Math.sin(3 * a + 1.7 * seed) * 0.3 + Math.sin(5 * a + 2.3 * seed) * 0.2);

type Profile = readonly (readonly [radius: number, height: number])[];
function rings(c: RoundCell, profile: Profile, n: number, much: number, lean: [number, number] = [0, 0]): Vertex3[][] {
  const top = profile[profile.length - 1][1];
  return profile.map(([r, z]) =>
    Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 2 * Math.PI,
        k = r * stray(c.seed, a, much),
        t = Math.max(0, z / top) ** 2;
      return { x: c.at[0] + Math.cos(a) * k + lean[0] * t, y: c.at[1] + Math.sin(a) * k + lean[1] * t, z };
    }),
  );
}
function skin(sink: ShapeSink, all: Vertex3[][], material: (side: number, level: number) => string, closed = true): void {
  for (let j = 0; j + 1 < all.length; j++) loft(sink, all[j], all[j + 1], side => material(side, j));
  if (closed) sink.face(all[all.length - 1], material(0, all.length - 1));
}
/** Two jambs, a lintel and the dark between them, standing out of a wall. */
export function doorway(sink: ShapeSink, c: Pick<RoundCell, 'at'>, a: number, out: number, z0: number, wide: number, tall: number, look: { frame: string; dark: string; door?: string }, fine: number, batter = 0): void {
  const [ca, sa] = [Math.cos(a), Math.sin(a)],
    at = (u: number, o: number, z: number): Vertex3 => ({ x: c.at[0] + ca * (out + o) - sa * u, y: c.at[1] + sa * (out + o) + ca * u, z }),
    h = wide / 2,
    face = (p: Vertex3[], m: string): void => sink.face(p, m);
  sink.opening?.(tall > 1.2 * wide && wide > 0.45 ? 'door' : 'window', at(-h, 0, z0), at(h, 0, z0), z0 + tall);
  face([at(-h, 0.02, z0), at(h, 0.02, z0), at(h - batter, 0.02, z0 + tall), at(-h + batter, 0.02, z0 + tall)], look.dark);
  if (fine < 1) return;
  const b = Math.max(0.14, 0.2 * h),
    beam = (p: [number, number][], from: number, to: number): void => {
      const f = p.map(([u, z]) => at(u, to, z)),
        g = p.map(([u, z]) => at(u, from, z));
      face(f, look.frame);
      for (let i = 0; i < 4; i++) face([f[(i + 1) % 4], f[i], g[i], g[(i + 1) % 4]], look.frame);
    };
  for (const s of [-1, 1]) {
    const p: [number, number][] = [
      [s * h, z0],
      [s * (h + b), z0],
      [s * (h + b - batter), z0 + tall],
      [s * (h - batter), z0 + tall],
    ];
    beam(s > 0 ? p : p.reverse(), -0.5, 0.14);
  }
  beam(
    [
      [-h - b * 1.3, z0 + tall],
      [h + b * 1.3, z0 + tall],
      [h + b * 1.2, z0 + tall + b * 1.2],
      [-h - b * 1.2, z0 + tall + b * 1.2],
    ],
    -0.6,
    0.2,
  );
  if (look.door && fine > 1) {
    // A leaf of planks or hide, standing half open.
    const p = [at(-h, 0.1, z0 + 0.05), at(-h * 0.1, 0.34, z0 + 0.05), at(-h * 0.1, 0.34, z0 + tall - 0.05), at(-h, 0.1, z0 + tall - 0.05)];
    face(p, look.door);
    face([...p].reverse(), look.door);
  }
}

/** Dry stone laid in rings, each a little inside the one below, up to one slab. */
function corbel(sink: ShapeSink, c: RoundCell, plan: RoundPlan, look: RoundLook, fine: number): void {
  const top = c.wall + c.rise,
    courses = fine < 2 ? 4 : Math.max(8, Math.round(top / (fine > 2 ? 0.27 : 0.45))),
    at = (t: number): number => c.radius * (1 - 0.97 * t ** 1.95) ** 0.88,
    profile: [number, number][] = [[c.radius * 1.03, -0.3]];
  for (let j = 0; j < courses; j++) {
    const [z0, z1] = [(top * j) / courses, (top * (j + 1)) / courses],
      r = at(j / courses) * (1 + (fine > 1 ? 0.012 * (draw(c.seed, j) - 0.5) : 0));
    // A course: its upright face, then the little ledge the next one leaves.
    profile.push([r, z0], [fine > 1 ? r * 0.994 : at((j + 1) / courses), z1]);
  }
  const all = rings(c, profile, SIDES[fine], 0.03),
    tide = 1.1;
  skin(sink, all, (side, level) => (all[level][0].z < tide - 0.55 * draw(c.seed, side >> 1) ? look.wet : look.skins[Math.floor(draw(c.seed, level * 31 + (side >> 1)) * look.skins.length)]));
  const last = all[all.length - 1];
  if (fine > 1) {
    const slab = last.map(p => ({ x: c.at[0] + (p.x - c.at[0]) * 1.2, y: c.at[1] + (p.y - c.at[1]) * 1.2, z: top }));
    loft(
      sink,
      slab,
      slab.map(p => ({ ...p, z: top + 0.14 })),
      look.stone,
    );
    sink.face([...slab].reverse(), look.stone);
    sink.face(
      slab.map(p => ({ ...p, z: top + 0.14 })),
      look.stone,
    );
  }
  if (c.door === undefined) return;
  doorway(sink, c, c.door, c.radius * 0.985, 0, 0.95 * plan.body, Math.min(1.75 * plan.body, 0.5 * top), { frame: look.stone, dark: look.dark }, fine, 0.08);
  if (fine > 1 && plan.rich) {
    // A small square light over the door, and one more at the side.
    const z = Math.min(1.75 * plan.body, 0.5 * top) + 0.6;
    for (const a of [c.door, c.door + 1.5]) doorway(sink, c, a, at(z / top) * 0.97, z, 0.34, 0.4, { frame: look.stone, dark: look.dark }, 1);
  }
}

/** A tall cone of straw on a ring of wattle. */
function straw(sink: ShapeSink, c: RoundCell, plan: RoundPlan, look: RoundLook, fine: number, z0: number): void {
  const eave = c.radius + 0.55 * plan.body,
    n = SIDES[fine],
    wallTop = z0 + c.wall;
  skin(
    sink,
    rings(
      c,
      [
        [c.radius, z0],
        [c.radius, wallTop],
      ],
      n,
      0.02,
    ),
    () => look.wall,
    false,
  );
  if (fine > 1)
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * 2 * Math.PI,
        k = c.radius * stray(c.seed, a, 0.02) + 0.03,
        p = { x: c.at[0] + Math.cos(a) * k, y: c.at[1] + Math.sin(a) * k };
      pole(sink, { ...p, z: z0 }, { ...p, z: wallTop }, 0.075, look.frame, 5);
    }
  const layers = fine > 2 ? 5 : 1,
    drop = 0.3,
    apex = wallTop + c.rise,
    at = (t: number): [number, number] => [eave * (1 - t) ** 1.06 + 0.1, wallTop - drop + (apex - wallTop + drop) * t],
    lean: [number, number] = [0.1 * (draw(c.seed, 1) - 0.5) * c.radius, 0.1 * (draw(c.seed, 2) - 0.5) * c.radius],
    thick = fine ? 0.24 : 0;
  // The underside and the thick cut edge, then coats laid one on the other.
  const base = rings(
    c,
    [
      [c.radius * 0.98, wallTop + 0.05],
      [eave - 0.08, wallTop - drop - thick],
    ],
    n,
    0.02,
  );
  loft(
    sink,
    base[1],
    base[0].map(p => ({ ...p })),
    look.under,
  );
  for (let j = 0; j < layers; j++) {
    const [t0, t1] = [j / layers, (j + 1) / layers],
      [r0, h0] = at(t0),
      [r1, h1] = at(t1),
      lift = j ? 0.07 : 0,
      coat = rings(
        c,
        [
          [r0 + lift, h0 - (j ? 0.03 : thick)],
          [r0 + lift, h0 + lift],
          [(r0 + r1) / 2 - 0.05, (h0 + h1) / 2 + lift * 0.6],
          [r1, h1],
        ],
        n,
        0.025,
        lean,
      );
    skin(sink, coat, side => look.skins[Math.floor(draw(c.seed, j * 17 + (side >> 2)) * look.skins.length)], j === layers - 1);
  }
  if (fine > 1) {
    // A cap of old straw tied round the crossing of the poles.
    const cap = rings(
      c,
      [
        [0.5, apex - 0.55],
        [0.34, apex - 0.05],
        [0.12, apex + 0.28],
      ],
      8,
      0.05,
      lean,
    );
    skin(sink, cap, () => look.under);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + c.seed;
      pole(sink, { x: c.at[0] + lean[0], y: c.at[1] + lean[1], z: apex - 0.1 }, { x: c.at[0] + lean[0] + Math.cos(a) * 0.35, y: c.at[1] + lean[1] + Math.sin(a) * 0.35, z: apex + 0.75 }, 0.04, look.frame, 4);
    }
  }
  if (c.door !== undefined) doorway(sink, c, c.door, c.radius, z0, 1.1 * plan.body, Math.min(c.wall - 0.1, 1.85 * plan.body), { frame: look.frame, dark: look.dark, door: look.door }, fine);
}

/** Turf and whatever came to hand over a pit: low, patched, with a propped doorway one goes down into. */
function scrap(sink: ShapeSink, c: RoundCell, plan: RoundPlan, look: RoundLook, fine: number): void {
  const top = c.wall + c.rise,
    levels = fine > 2 ? 6 : fine > 1 ? 4 : 2,
    n = SIDES[fine],
    all = rings(
      c,
      Array.from({ length: levels + 1 }, (_, i) => {
        const t = i / levels;
        return [c.radius * (1.08 - 0.9 * t ** 1.5) * (1 + 0.03 * (draw(c.seed, i) - 0.5)), i ? top * (1 - (1 - t) ** 1.55) : -0.15] as [number, number];
      }),
      n,
      0.11,
      [0.25 * (draw(c.seed, 3) - 0.5) * c.radius, 0.25 * (draw(c.seed, 4) - 0.5) * c.radius],
    );
  skin(sink, all, (side, level) => look.skins[level ? Math.floor(draw(c.seed, level * 13 + (side >> 1)) ** 1.6 * look.skins.length) : 0]);
  if (fine > 2)
    // Boards and hides held down by poles.
    for (let k = 0; k < 7; k++) {
      const i = Math.floor(draw(c.seed, k + 90) * n),
        j = 1 + Math.floor(draw(c.seed, k + 120) * (levels - 2)),
        [p, q, r, s] = [all[j][i], all[j][(i + 1) % n], all[j + 1][(i + 1) % n], all[j + 1][i]],
        up = (v: Vertex3, d: number): Vertex3 => ({ x: c.at[0] + (v.x - c.at[0]) * (1 + d / c.radius), y: c.at[1] + (v.y - c.at[1]) * (1 + d / c.radius), z: v.z + d });
      sink.face(
        [p, q, r, s].map(v => up(v, 0.06)),
        k % 3 ? look.deck : look.door,
      );
      pole(sink, up(p, 0.1), up(r, 0.12), 0.035, look.frame, 4);
    }
  if (fine > 1) {
    // Smoke hole under a tilted board.
    const t = all[levels][0].z,
      [x, y] = [all[levels].reduce((a, p) => a + p.x / n, 0), all[levels].reduce((a, p) => a + p.y / n, 0)];
    for (const s of [-1, 1]) pole(sink, { x: x + s * 0.28, y, z: t - 0.2 }, { x: x + s * 0.28, y, z: t + 0.45 + 0.12 * s }, 0.04, look.frame, 4);
    const w = 0.5,
      p = [
        { x: x - w, y: y - w, z: t + 0.33 },
        { x: x + w, y: y - w, z: t + 0.57 },
        { x: x + w, y: y + w, z: t + 0.57 },
        { x: x - w, y: y + w, z: t + 0.33 },
      ];
    sink.face(p, look.deck);
    sink.face(p.map(v => ({ ...v, z: v.z - 0.05 })).reverse(), look.deck);
  }
  if (c.door === undefined) return;
  const a = c.door,
    b = plan.body,
    [ca, sa] = [Math.cos(a), Math.sin(a)],
    at = (u: number, o: number, z: number): Vertex3 => ({ x: c.at[0] + ca * o - sa * u, y: c.at[1] + sa * o + ca * u, z }),
    out = c.radius * 1.12 + 0.35,
    back = c.radius * 0.55,
    [w, h] = [0.72 * b, 1.55 * b],
    ridge = h + 0.75 * b;
  sink.opening?.('door', at(-w, c.radius, 0), at(w, c.radius, 0), h);
  // Its little gable: props, a lintel, two slopes of turf and the dark behind.
  sink.face([at(-w, out - 0.5, -0.1), at(w, out - 0.5, -0.1), at(w, out - 0.5, h), at(-w, out - 0.5, h)], look.dark);
  sink.face([at(-w - 0.15, out - 0.45, h), at(w + 0.15, out - 0.45, h), at(0.08, out - 0.45, ridge)], look.door);
  for (const s of [-1, 1]) {
    const roof = [at(s * (w + 0.4), out, h - 0.25), at(s * (w + 0.4), back, h - 0.1), at(0, back, ridge + 0.1), at(0.06, out, ridge)];
    sink.face(s > 0 ? roof : [...roof].reverse(), look.skins[0]);
    sink.face(
      (s > 0 ? [...roof].reverse() : roof).map(p => ({ ...p, z: p.z - 0.12 })),
      look.under,
    );
    const wall = [at(s * w, out - 0.5, -0.1), at(s * w, back, -0.1), at(s * w, back, h), at(s * w, out - 0.5, h)];
    sink.face(s > 0 ? wall : wall.reverse(), look.wall);
    if (fine < 2) continue;
    pole(sink, at(s * (w + 0.05), out - 0.1, -0.1), at(s * (w - 0.04), out - 0.12, h + 0.1), 0.085 * b, look.frame, 5);
    pole(sink, at(s * (w + 0.5), out + 0.04, h - 0.4), at(-s * 0.3, out + 0.02, ridge + 0.4), 0.06 * b, look.frame, 5);
  }
  if (fine > 1) pole(sink, at(-w - 0.25, out - 0.12, h), at(w + 0.25, out - 0.1, h + 0.04), 0.08 * b, look.frame, 5);
}

/** The body of a great mushroom: a swollen stem, a broad cap with a curled rim, its gills under it. */
function cap(sink: ShapeSink, c: RoundCell, plan: RoundPlan, look: RoundLook, fine: number): void {
  const n = SIDES[fine] + (fine > 1 ? 6 : 0),
    stem = c.radius,
    wide = c.radius * 1.5,
    rim = c.wall,
    top = c.wall + c.rise,
    lean: [number, number] = [0.5 * (draw(c.seed, 5) - 0.5) * stem, 0.5 * (draw(c.seed, 6) - 0.5) * stem],
    foot = rings(
      c,
      [
        [stem * 1.2, -0.2],
        [stem * 1.08, rim * 0.14],
        [stem * 0.97, rim * 0.4],
        [stem * 0.88, rim * 0.72],
        [stem * 0.92, rim * 1.02],
      ],
      n,
      0.035,
      lean,
    );
  skin(sink, foot, () => look.wall, false);
  const dome: [number, number][] = [
      [wide * 0.93, rim - 0.16],
      [wide * 1.0, rim - 0.1],
      [wide * 1.02, rim + 0.12],
    ],
    rows = fine > 2 ? 8 : fine > 1 ? 6 : 3;
  for (let i = 1; i <= rows; i++) {
    const t = i / rows;
    dome.push([wide * 1.02 * Math.cos((t * Math.PI) / 2) ** 0.78 + 0.02, rim + 0.12 + (top - rim - 0.12) * Math.sin((t * Math.PI) / 2) ** 0.9]);
  }
  const wave = (a: number): number => 0.11 * c.rise * (Math.sin(2 * a + c.seed) + 0.6 * Math.sin(5 * a + 2.1 * c.seed)),
    all = rings(c, dome, n, 0.13, lean).map((ring, level) => ring.map((p, k) => ({ ...p, z: p.z + wave((k / n) * 2 * Math.PI) * Math.max(0, 1 - level / (rows + 1)) })));
  // The skin darkens towards the middle, in streaks from the rim.
  skin(sink, all, (side, level) => look.skins[Math.max(0, Math.min(look.skins.length - 1, Math.round((1 - level / (rows + 2)) * (look.skins.length - 1) + 0.9 * (draw(c.seed, side >> 1) - 0.5))))]);
  if (fine > 1)
    // Shelves of bracket fungus climb the stem.
    for (let k = 0; k < (fine > 2 ? 7 : 4); k++) {
      const a = (c.door ?? 0) + 1.1 + k * 0.62 + 0.3 * draw(c.seed, k + 40),
        z = rim * (0.16 + 0.1 * k),
        size = stem * (0.3 + 0.16 * draw(c.seed, k + 50)),
        t = (z / (rim * 1.02)) ** 2,
        [x, y] = [c.at[0] + lean[0] * t + Math.cos(a) * stem * 0.9, c.at[1] + lean[1] * t + Math.sin(a) * stem * 0.9],
        half = Array.from({ length: 9 }, (_, i) => {
          const q = a - 1.7 + (3.4 * i) / 8;
          return { x: x + Math.cos(q) * size, y: y + Math.sin(q) * size * 0.9, z: z + 0.05 };
        });
      sink.face([{ x, y, z: z + 0.16 }, ...half], look.skins[1]);
      sink.face([...half.map(p => ({ ...p, z: p.z - 0.09 })), { x, y, z: z - 0.2 }].reverse(), look.under);
      for (let i = 0; i < 8; i++) sink.face([{ ...half[i], z: half[i].z - 0.09 }, { ...half[i + 1], z: half[i + 1].z - 0.09 }, half[i + 1], half[i]], look.skins[3]);
    }
  // Under the cap: a pale cone, and the gills that hang from it.
  const inner = foot[4],
    outer = all[0];
  for (let i = 0; i < n; i++) sink.face([outer[(i + 1) % n], outer[i], { ...inner[i], z: inner[i].z + 0.25 }, { ...inner[(i + 1) % n], z: inner[(i + 1) % n].z + 0.25 }], look.under);
  if (fine > 2)
    for (let i = 0; i < n * 2; i++) {
      const k = i / 2,
        mix = (ring: Vertex3[]): Vertex3 => {
          const [p, q] = [ring[Math.floor(k) % n], ring[Math.ceil(k) % n]];
          return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, z: (p.z + q.z) / 2 };
        },
        [o, q] = [mix(outer), mix(inner)],
        gill = [
          { ...o, z: o.z - 0.02 },
          { ...q, z: q.z - 0.02 },
          { ...q, z: q.z + 0.24 },
          { ...o, z: o.z + 0.02 },
        ];
      sink.face(gill, look.door);
      sink.face([...gill].reverse(), look.door);
    }
  if (c.door === undefined) return;
  const b = plan.body,
    wideDoor = 0.95 * b,
    tall = Math.min(1.9 * b, 0.7 * rim),
    [ca, sa] = [Math.cos(c.door), Math.sin(c.door)],
    hole = (a: number, z: number, w: number, h: number, out: number): void => {
      const [cc, ss] = a === c.door ? [ca, sa] : [Math.cos(a), Math.sin(a)],
        m = 6,
        half: [number, number][] = [[w / 2, 0], ...Array.from({ length: m + 1 }, (_, i) => [(w / 2) * Math.cos((i / m) * Math.PI), h - w / 2 + (w / 2) * Math.sin((i / m) * Math.PI)] as [number, number]), [-w / 2, 0]],
        p = (k: number, o: number): Vertex3[] =>
          half.map(([u, v]) => ({ x: c.at[0] + lean[0] * ((z + h / 2) / (rim * 1.02)) ** 2 + cc * (out + o) - ss * u * k, y: c.at[1] + lean[1] * ((z + h / 2) / (rim * 1.02)) ** 2 + ss * (out + o) + cc * u * k, z: z + v * (k > 1 ? 1 + (k - 1) * 0.5 : 1) }));
      const [inside, lip, edge] = [p(1, 0.03), p(1.02, 0.2), p(1.34, 0.02)];
      sink.opening?.(z ? 'window' : 'door', inside[inside.length - 1], inside[0], z + h);
      sink.face(inside, look.dark);
      // A swollen lip round the opening.
      for (let i = 0; i + 1 < half.length; i++) {
        sink.face([lip[i], edge[i], edge[i + 1], lip[i + 1]], look.wall);
        sink.face([inside[i], lip[i], lip[i + 1], inside[i + 1]], look.under);
      }
    };
  hole(c.door, 0, wideDoor, tall, stem * 1.05);
  if (fine > 1) for (const a of [c.door + 0.95, c.door - 0.9, c.door + 2.4]) hole(a, rim * 0.52, 0.3, 0.5, stem * 0.93 * stray(c.seed, a, 0.035));
}

/** A round floor on posts, with the way up to it. */
function deck(sink: ShapeSink, plan: RoundPlan, look: RoundLook, fine: number): void {
  const z = plan.deck;
  for (const c of plan.cells) {
    const r = c.radius + plan.reach,
      n = SIDES[fine],
      ring = (k: number, h: number): Vertex3[] => Array.from({ length: n }, (_, i) => ({ x: c.at[0] + Math.cos((i / n) * 2 * Math.PI) * r * k, y: c.at[1] + Math.sin((i / n) * 2 * Math.PI) * r * k, z: h }));
    loft(sink, ring(1, z - 0.22), ring(1, z), look.deck);
    sink.face(ring(1, z), look.deck);
    sink.face(ring(1, z - 0.22).reverse(), look.post);
    if (fine < 1) continue;
    for (const [count, k] of [
      [Math.round(r * 2.2), 0.94],
      [Math.round(r * 1.1), 0.5],
    ])
      for (let i = 0; i < count; i++) {
        const a = ((i + 0.3 * draw(c.seed, i)) / count) * 2 * Math.PI,
          p = { x: c.at[0] + Math.cos(a) * r * k, y: c.at[1] + Math.sin(a) * r * k };
        pole(sink, { ...p, z: -1.4 }, { ...p, z: z - 0.1 + (k > 0.9 && i % 3 === 0 ? 0.55 : 0) }, 0.11, look.post, fine > 2 ? 6 : 4);
      }
  }
  const main = plan.cells[0];
  if (main.door === undefined || fine < 1) return;
  const from = main.radius + plan.reach - 0.1,
    long = z * 1.9,
    [ca, sa] = [Math.cos(main.door), Math.sin(main.door)],
    at = (u: number, o: number, h: number): Vertex3 => ({ x: main.at[0] + ca * o - sa * u, y: main.at[1] + sa * o + ca * u, z: h }),
    w = 0.65;
  sink.face([at(-w, from + long, 0.05), at(w, from + long, 0.05), at(w, from, z), at(-w, from, z)], look.deck);
  sink.face([at(w, from + long, -0.05), at(-w, from + long, -0.05), at(-w, from, z - 0.1), at(w, from, z - 0.1)], look.deck);
  if (fine > 1)
    for (let i = 1; i < 9; i++) {
      const t = i / 9;
      pole(sink, at(-w, from + long * t, z * (1 - t) + 0.07), at(w, from + long * t, z * (1 - t) + 0.07), 0.035, look.post, 4);
    }
}

export function roundHouse(sink: ShapeSink, plan: RoundPlan, look: RoundLook, detail: keyof typeof ROUND_DETAIL): void {
  const { fine } = ROUND_DETAIL[detail];
  if (plan.deck) deck(sink, plan, look, fine);
  for (const c of plan.cells)
    sink.room?.(
      Array.from({ length: 20 }, (_, i) => ({ x: c.at[0] + Math.cos((i / 20) * 2 * Math.PI) * c.radius, y: c.at[1] + Math.sin((i / 20) * 2 * Math.PI) * c.radius })),
      plan.deck,
      plan.deck + c.wall + c.rise,
      { single: true },
    );
  for (const cell of plan.cells)
    if (plan.matter === 'straw') straw(sink, cell, plan, look, fine, plan.deck);
    else ({ corbel, scrap, cap })[plan.matter](sink, cell, plan, look, fine);
}
