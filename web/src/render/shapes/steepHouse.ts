/**
 * Tall steep houses. A gnome's is a brick canal house at a gnome's scale, and its machine belongs to it: a crane in the
 * gable, sails on the ridge, a dial, a glazed workshop. A wizard's is a stone land with a stepped gable, and out of its
 * front grows a round stair that carries one room too many over the roofs.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { draw, pick, Wall } from './modernCells';
import { block, loft, type ShapeSink } from './shapeSink';
import { rod } from './shell';
import { finial, rings, ropeAndCrate, sails, treadwheel, turned } from './steepGear';

export interface SteepPlan {
  people: 'gnome' | 'mage';
  parts: { at: [number, number, number, number]; z: number; floors: number; storey: [number, number]; rise: number; ridge: 'x' | 'y'; gable: 'step' | 'neck' | 'bell' | 'crow' | 'plain'; matter: 'brick' | 'stone' | 'boards'; door: 'none' | 'street' | 'stoop' | 'barn' }[];
  tower?: { at: [number, number]; shaft: number; room: number; from: number; floor: number; top: number; cap: 'cone' | 'dome' | 'lantern' };
  gear: string[];
  body: number;
  rank: number;
  seed: number;
}
export interface SteepLook {
  walls: string[];
  trim: string;
  base: string;
  boards: string[];
  roof: string[];
  ridge: string;
  frame: string;
  doors: string[];
  shutters: string[];
  glass: string;
  lit: string;
  dark: string;
  copper: string;
  iron: string;
  timber: string;
  cloth: string;
}
export const STEEP_DETAIL = { minimal: 0, flat: 1, v2: 2, crafted: 3, ultra: 4 } as const;
type Part = SteepPlan['parts'][number];

interface Opening {
  /** Share of the bay it takes, sill and head as shares of the storey, depth. */
  wide: number;
  sill: number;
  head: number;
  deep: number;
}
const OPENINGS: Record<SteepPlan['people'], Opening> = { gnome: { wide: 0.6, sill: 0.27, head: 0.13, deep: 0.1 }, mage: { wide: 0.4, sill: 0.32, head: 0.17, deep: 0.28 } };

/** A window in its hole: frame, cross and bars, a lintel over it, a sill under it. */
function casement(wall: Wall, u0: number, u1: number, z0: number, z1: number, deep: number, skin: string, lit: boolean, tall: boolean, plan: SteepPlan, look: SteepLook, fine: number): void {
  const pane = lit ? look.lit : look.glass,
    b = plan.body,
    gnome = plan.people === 'gnome';
  wall.sink.opening?.('window', wall.at(u0, z0), wall.at(u1, z0), z1);
  if (fine < 2) return wall.quad(u0, u1, z0, z1, 0.01, pane);
  wall.reveal(u0, u1, z0, z1, deep, skin, pane);
  const bar = (gnome ? 0.075 : 0.07) * b,
    back = -deep + 0.03 * b,
    mid = (u0 + u1) / 2,
    cross = z0 + (z1 - z0) * (gnome ? 0.58 : 0.5);
  if (fine > 2) {
    wall.quad(u0, u0 + bar, z0, z1, back, look.frame);
    wall.quad(u1 - bar, u1, z0, z1, back, look.frame);
    wall.quad(u0, u1, z1 - bar, z1, back, look.frame);
    wall.quad(u0, u1, z0, z0 + bar, back, look.frame);
  }
  wall.quad(mid - bar / 2, mid + bar / 2, z0, z1, back + 0.004, look.frame);
  if (tall) wall.quad(u0, u1, cross - bar / 2, cross + bar / 2, back + 0.008, look.frame);
  if (fine > 3)
    for (const [a, c] of [
      [u0, mid],
      [mid, u1],
    ]) {
      wall.quad((a + c) / 2 - 0.012, (a + c) / 2 + 0.012, z0, z1, back + 0.002, look.frame);
      for (let k = 1; k < 5; k++) wall.quad(a, c, z0 + ((z1 - z0) * k) / 5 - 0.01, z0 + ((z1 - z0) * k) / 5 + 0.01, back + 0.002, look.frame);
    }
  const edge = 0.11 * b;
  wall.box(u0 - edge, u1 + edge, z1, z1 + 0.16 * b, -0.02, 0.035, look.trim);
  wall.box(u0 - edge, u1 + edge, z0 - 0.09 * b, z0, -0.02, 0.08 * b, look.trim);
  // Dressed stones up the sides of a wizard's window.
  if (!gnome && fine > 2)
    for (const u of [u0, u1])
      for (let k = 0; k < 4; k++) {
        const [a, c] = [z0 + ((z1 - z0) * k) / 4, z0 + ((z1 - z0) * (k + 1)) / 4 - 0.02],
          out = k % 2 ? 0.14 : 0.24;
        wall.quad(u === u0 ? u - out : u, u === u0 ? u : u + out, a, c, 0.02, look.trim);
      }
}

/** A shutter folded back against the wall, its ledges across. */
function shutter(wall: Wall, u0: number, u1: number, z0: number, z1: number, look: SteepLook, material: string, fine: number): void {
  wall.box(u0, u1, z0, z1, 0.01, 0.045, material);
  if (fine > 3) for (const k of [0.16, 0.84]) wall.box(u0 + 0.02, u1 - 0.02, z0 + (z1 - z0) * k - 0.03, z0 + (z1 - z0) * k + 0.03, 0.045, 0.06, look.timber);
}

/** The way in: a leaf under a light, at the foot of the wall or up a stoop with its iron rail. */
function entrance(wall: Wall, c: number, z: number, part: Part, skin: string, plan: SteepPlan, look: SteepLook, fine: number): void {
  const b = plan.body,
    half = 0.52 * b,
    top = z + 2.12 * b,
    light = top + 0.42 * b,
    leaf = pick(look.doors, draw(plan.seed, 5));
  wall.sink.opening?.('door', wall.at(c - half, z), wall.at(c + half, z), light);
  wall.reveal(c - half, c + half, z, light, 0.2 * b, skin, leaf);
  wall.quad(c - half, c + half, top, light, -0.18 * b, look.lit);
  wall.quad(c - half, c + half, top - 0.05 * b, top + 0.05 * b, -0.17 * b, look.frame);
  if (fine > 2) {
    for (const s of [-1, 1]) wall.box(c + s * (half + 0.09 * b) - 0.09 * b, c + s * (half + 0.09 * b) + 0.09 * b, z, light, -0.02, 0.06, look.trim);
    wall.box(c - half - 0.28 * b, c + half + 0.28 * b, light, light + 0.17 * b, -0.02, 0.17 * b, look.trim);
    for (const [a, e] of [
      [0.1, 0.45],
      [0.53, 0.92],
    ])
      wall.quad(c - half * 0.72, c + half * 0.72, z + 2.12 * b * a, z + 2.12 * b * e, -0.185 * b, look.timber);
    wall.box(c + half * 0.6, c + half * 0.6 + 0.07 * b, z + 1 * b, z + 1.07 * b, -0.18 * b, -0.1 * b, look.copper);
  }
  if (z < 0.05) return;
  // The stoop comes down along the front, so that the street keeps its width.
  const steps = Math.max(2, Math.round(z / (0.2 * b))),
    out = 0.82 * b,
    way = c > wall.length / 2 ? -1 : 1,
    run = 0.27 * b;
  wall.box(c - half - 0.12 * b, c + half + 0.12 * b, 0, z, 0, out, look.base);
  for (let k = 1; k < steps; k++) {
    const u = c + way * (half + 0.12 * b + run * (k - 0.5));
    wall.box(u - run / 2, u + run / 2, 0, z * (1 - k / steps), 0, out, look.trim);
  }
  if (fine < 3) return;
  const end = c + way * (half + 0.12 * b + run * (steps - 1)),
    near = c - way * (half + 0.08 * b),
    rail = (u: number, h: number): Vertex3 => wall.at(u, h, out - 0.05);
  rod(sinkOf(wall), [rail(near, z + 0.85 * b), rail(c + way * (half + 0.1 * b), z + 0.85 * b), rail(end, 0.95 * b)], 0.022, 0.022, 4, look.iron);
  for (const [u, h] of [
    [near, z],
    [c + way * (half + 0.1 * b), z],
    [end, 0.05],
  ])
    rod(sinkOf(wall), [rail(u, h), rail(u, h + 0.87 * b)], 0.02, 0.02, 4, look.iron);
}
const SINKS = new WeakMap<Wall, ShapeSink>();
const sinkOf = (wall: Wall): ShapeSink => SINKS.get(wall)!;
const wallOf = (sink: ShapeSink, a: readonly [number, number], b: readonly [number, number]): Wall => {
  const wall = new Wall(sink, a, b);
  SINKS.set(wall, sink);
  return wall;
};

/** One storey of a wall: bays of wall and window, the door in one of them. */
function storey(wall: Wall, z: number, h: number, floor: number, bays: number, door: number | null, part: Part, skin: string, plan: SteepPlan, look: SteepLook, fine: number): void {
  const o = OPENINGS[plan.people],
    b = plan.body,
    boards = part.matter === 'boards',
    w = wall.length / bays,
    wide = Math.min(w * (boards ? 0.66 : o.wide), 1.5 * b),
    [low, high] = [z + h * (boards ? 0.36 : o.sill), z + h * (1 - o.head)],
    shut = plan.people === 'gnome' && floor < 3 && fine > 2;
  if (fine < 1) return wall.quad(0, wall.length, z, z + h, 0, skin);
  for (let j = 0; j < bays; j++) {
    const c = w * (j + 0.5),
      [l, r] = [w * j, w * (j + 1)];
    if (j === door) {
      const half = 0.52 * b,
        up = part.door === 'stoop' ? 0.2 * b * 4 : 0,
        light = up + 2.54 * b;
      wall.quad(l, c - half, z, z + h, 0, skin);
      wall.quad(c + half, r, z, z + h, 0, skin);
      wall.quad(c - half, c + half, z + light, z + h, 0, skin);
      if (up) wall.quad(c - half, c + half, z, z + up, 0, skin);
      entrance(wall, c, z + up, part, skin, plan, look, fine);
      continue;
    }
    const [u0, u1] = [c - wide / 2, c + wide / 2];
    wall.quad(l, u0, z, z + h, 0, skin);
    wall.quad(u1, r, z, z + h, 0, skin);
    wall.quad(u0, u1, z, low, 0, skin);
    wall.quad(u0, u1, high, z + h, 0, skin);
    casement(wall, u0, u1, low, high, boards ? 0.08 : o.deep * (plan.people === 'gnome' ? 1 : b), skin, draw(plan.seed, floor * 7 + j, 11) > 0.86, true, plan, look, fine);
    if (shut && (w - wide) / 2 > wide * 0.3) for (const s of [-1, 1]) shutter(wall, s < 0 ? u0 - wide * 0.46 : u1 + 0.03, s < 0 ? u0 - 0.03 : u1 + wide * 0.46, low, high, look, pick(look.shutters, draw(plan.seed, 8)), fine);
    // A kitchen half under the street gets its light from a low hatch.
    if (floor === 0 && part.door === 'stoop' && fine > 2) wall.quad(u0, u1, z + 0.08, z + 0.4 * b, 0.012, look.dark);
  }
  // A course of stone marks every floor.
  if (!boards && floor > 0 && fine > 1) wall.box(0, wall.length, z - 0.05 * b, z + 0.06 * b, -0.02, 0.05, look.trim);
  if (boards && fine > 2)
    for (let j = 0; j <= bays * 2; j++) {
      const u = (wall.length * j) / (bays * 2);
      if (j % 2 === 0) wall.box(Math.max(0, u - 0.07 * b), Math.min(wall.length, u + 0.07 * b), z, z + h, 0, 0.04, look.timber);
    }
}

/** Half width of a gable at a height, both as shares; the top ends over the ridge. */
function outline(kind: Part['gable']): [width: number, from: number, to: number, next: number][] {
  if (kind === 'step' || kind === 'crow') {
    const n = kind === 'step' ? 6 : 9;
    return Array.from({ length: n }, (_, i) => [i === n - 1 ? 0.17 : 1 - i / n, i / n, (i + 1) / n + (i === n - 1 ? 0.1 : 0.035), i === n - 1 ? 0.17 : 1 - i / n]);
  }
  const at = kind === 'neck' ? (t: number): number => (t < 0.42 ? 1 - 0.6 * Math.sin((t / 0.42) * Math.PI * 0.5) : 0.4) : (t: number): number => 1 - 0.62 * (t * t * (3 - 2 * t)),
    n = kind === 'neck' ? 9 : 10;
  return Array.from({ length: n }, (_, i) => [at(i / n), (i / n) * 1.04, ((i + 1) / n) * 1.04, at((i + 1) / n)]);
}

/** The gable standing free of the roof behind it, coped with stone. */
function gable(sink: ShapeSink, wall: Wall, z: number, part: Part, skin: string, plan: SteepPlan, look: SteepLook, fine: number): void {
  const half = wall.length / 2,
    b = plan.body,
    thick = 0.3 * b,
    steps = part.gable === 'step' || part.gable === 'crow',
    rows = part.gable === 'plain' ? [] : outline(part.gable);
  if (!rows.length) return void sink.face([wall.at(0, z), wall.at(wall.length, z), wall.at(half, z + part.rise)], skin);
  for (const [w0, t0, t1, w1] of rows) {
    const [a, c, z0, z1] = [half * w0, half * w1, z + part.rise * t0, z + part.rise * t1];
    sink.face([wall.at(half - a, z0), wall.at(half + a, z0), wall.at(half + c, z1), wall.at(half - c, z1)], skin);
    sink.face([wall.at(half + a, z0, -thick), wall.at(half - a, z0, -thick), wall.at(half - c, z1, -thick), wall.at(half + c, z1, -thick)], skin);
    const edge = steps ? skin : look.trim;
    sink.face([wall.at(half + a, z0), wall.at(half + a, z0, -thick), wall.at(half + c, z1, -thick), wall.at(half + c, z1)], edge);
    sink.face([wall.at(half - a, z0, -thick), wall.at(half - a, z0), wall.at(half - c, z1), wall.at(half - c, z1, -thick)], edge);
    if (steps) {
      // Each step carries its slab.
      const next = half * Math.max(0, w0 - 1 / rows.length) - 0.02;
      if (fine > 1 && w0 > 0.2) for (const s of [-1, 1]) wall.box(half + Math.min(s * a, s * next) - 0.03, half + Math.max(s * a, s * next) + 0.03, z1 - 0.02, z1 + 0.07 * b, -thick - 0.05, 0.06, look.trim);
    }
  }
  const [w, , t] = rows[rows.length - 1],
    crest = z + part.rise * t;
  wall.box(half - half * w - 0.05, half + half * w + 0.05, crest, crest + 0.09 * b, -thick - 0.05, 0.07, look.trim);
  if (fine < 2 || steps) return;
  if (part.gable === 'neck') sink.face([wall.at(half * (1 - w) - 0.06, crest + 0.09 * b, 0.05), wall.at(half * (1 + w) + 0.06, crest + 0.09 * b, 0.05), wall.at(half, crest + 0.5 * b, 0.05)], look.trim);
  else
    turned(
      sink,
      wall.at(half, 0, -thick / 2),
      [
        [0.03, crest + 0.08 * b],
        [0.13 * b, crest + 0.3 * b],
        [0.04, crest + 0.55 * b],
      ],
      6,
      look.trim,
    );
}

/** What the attic shows in its gable: hatches one over the other, a window, a dial. */
function attic(wall: Wall, z: number, part: Part, plan: SteepPlan, look: SteepLook, fine: number): void {
  const c = wall.length / 2,
    b = plan.body,
    clock = plan.gear.includes('clock'),
    gnome = plan.people === 'gnome';
  if (fine < 2) return;
  if (!gnome) {
    for (const [at, k] of part.rise > 5
      ? [
          [0.14, 1.1],
          [0.46, 0.8],
        ]
      : [[0.24, 0.9]]) {
      const half = 0.42 * b * k,
        z0 = z + part.rise * at;
      wall.box(c - half - 0.13, c + half + 0.13, z0 - 0.12, z0 + 1.55 * b * k + 0.15, 0, 0.03, look.trim);
      wall.quad(c - half, c + half, z0, z0 + 1.55 * b * k, 0.035, draw(plan.seed, at * 10) > 0.6 ? look.lit : look.glass);
      if (fine > 2) wall.quad(c - 0.03, c + 0.03, z0, z0 + 1.55 * b * k, 0.04, look.frame);
    }
    return;
  }
  // Two hatches of boards, for what the beam lifts.
  for (const [at, half] of part.rise > 3
    ? [
        [0.06, 0.5],
        [0.42, 0.36],
      ]
    : [[0.1, 0.42]]) {
    if (clock && at > 0.3) continue;
    const z0 = z + part.rise * at + 0.05,
      tall = Math.min(1.7 * b, part.rise * 0.3),
      open = draw(plan.seed, 21, at * 10) < 0.35;
    wall.box(c - (half + 0.1) * b, c + (half + 0.1) * b, z0 - 0.06, z0 + tall + 0.1, 0, 0.03, look.trim);
    wall.quad(c - half * b, c + half * b, z0, z0 + tall, 0.035, open ? look.dark : look.shutters[0]);
    if (fine > 2 && !open) wall.quad(c - 0.015, c + 0.015, z0, z0 + tall, 0.04, look.dark);
    if (fine > 3 && !open) for (const k of [0.2, 0.8]) wall.box(c - half * b, c + half * b, z0 + tall * k - 0.03, z0 + tall * k + 0.03, 0.035, 0.05, look.iron);
  }
  if (clock) dial(wall, c, z + part.rise * 0.52, Math.min(0.62 * b, part.rise * 0.16), plan, look, fine);
}

/** A dial with its hands and the twelve marks. */
function dial(wall: Wall, u: number, z: number, r: number, plan: SteepPlan, look: SteepLook, fine: number): void {
  const sink = sinkOf(wall),
    n = fine > 3 ? 28 : 16,
    ring = (k: number, out: number): Vertex3[] => Array.from({ length: n }, (_, i) => wall.at(u + Math.cos((i / n) * 2 * Math.PI) * k, z + Math.sin((i / n) * 2 * Math.PI) * k, out));
  loft(sink, ring(r * 1.16, 0), ring(r * 1.16, 0.1), look.copper);
  loft(sink, ring(r * 1.16, 0.1), ring(r, 0.1), look.copper);
  sink.face(ring(r, 0.07), look.frame);
  if (fine < 3) return;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * 2 * Math.PI;
    wall.strip(u + Math.cos(a) * r * 0.74, z + Math.sin(a) * r * 0.74, u + Math.cos(a) * r * 0.9 + 0.02, z + Math.sin(a) * r * 0.9, 0.05 * plan.body, 0.075, look.iron);
  }
  const hand = (a: number, l: number, size: number): void => {
    const [p, q] = [Math.cos(a), Math.sin(a)];
    sink.face([wall.at(u + q * size, z - p * size, 0.085), wall.at(u + p * l, z + q * l, 0.085), wall.at(u - q * size, z + p * size, 0.085)], look.iron);
  };
  hand(draw(plan.seed, 31) * 6.28, r * 0.82, 0.03 * plan.body);
  hand(draw(plan.seed, 32) * 6.28, r * 0.55, 0.045 * plan.body);
}

/** Two slopes, course over course, and the tiles of the ridge. */
function roof(sink: ShapeSink, part: Part, z: number, plan: SteepPlan, look: SteepLook, fine: number): void {
  const [x0, y0, x1, y1] = part.at,
    y = part.ridge === 'y',
    half = (y ? x1 - x0 : y1 - y0) / 2,
    long = y ? y1 - y0 : x1 - x0,
    [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2],
    at = (s: number, t: number, h: number): Vertex3 => (y ? { x: cx + s, y: cy + t, z: h } : { x: cx - t, y: cy + s, z: h }),
    b = plan.body,
    skin = pick(look.roof, draw(plan.seed, 3)),
    parapet = part.gable !== 'plain',
    hidden = part.gable === 'neck' || part.gable === 'bell',
    [from, to] = [-long / 2 + (parapet ? 0.1 : -0.22 * b), long / 2 + (parapet && !y ? -0.1 : 0.12 * b)],
    eave = parapet && y ? 0.06 : 0.28 * b,
    slope = part.rise / half,
    // Behind a neck the roof slopes back from the street too.
    hip = hidden ? half * 0.95 : 0,
    courses = fine > 3 ? 7 : fine > 2 ? 4 : 1;
  for (const k of [1, -1])
    for (let i = 0; i < courses; i++) {
      const [s0, s1] = [half + eave - ((half + eave) * i) / courses, half + eave - ((half + eave) * (i + 1)) / courses],
        h = (s: number): number => z + part.rise - s * slope,
        lift = courses > 1 ? 0.05 * b : 0,
        cut = (s: number): number => from + hip * (1 - Math.min(1, s / half)),
        q = [at(k * s0, cut(s0), h(s0) + lift), at(k * s0, to, h(s0) + lift), at(k * s1, to, h(s1)), at(k * s1, cut(s1), h(s1))];
      sink.face(k > 0 ? q : q.reverse(), skin);
      if (!lift) continue;
      const butt = [at(k * s0, cut(s0), h(s0) - 0.05), at(k * s0, to, h(s0) - 0.05), at(k * s0, to, h(s0) + lift), at(k * s0, cut(s0), h(s0) + lift)];
      sink.face(k > 0 ? butt : butt.reverse(), skin);
    }
  if (hip) sink.face([at(-half, from, z), at(half, from, z), at(0, from + hip, z + part.rise)], skin);
  if (fine < 2) return;
  const top = at(0, (from + hip + to) / 2, 0);
  block(sink, top.x, top.y, z + part.rise - 0.06, y ? 0.24 * b : to - from - hip, y ? to - from - hip : 0.24 * b, 0.16 * b, 0, look.ridge);
}

/** A stack on the party wall, its pots, and its tall flues of copper. */
function chimney(sink: ShapeSink, x: number, y: number, z: number, tall: number, pots: number, along: 'x' | 'y', plan: SteepPlan, look: SteepLook, skin: string, fine: number): void {
  const b = plan.body,
    long = (0.35 + 0.38 * pots) * b,
    deep = 0.62 * b;
  sink.stack?.({ x, y });
  block(sink, x, y, z, along === 'x' ? long : deep, along === 'x' ? deep : long, tall, 0, skin);
  if (fine < 2) return;
  block(sink, x, y, z + tall, (along === 'x' ? long : deep) + 0.14 * b, (along === 'x' ? deep : long) + 0.14 * b, 0.12 * b, 0, look.trim);
  for (let k = 0; k < pots; k++) {
    const o = (k - (pots - 1) / 2) * 0.38 * b;
    turned(
      sink,
      { x: x + (along === 'x' ? o : 0), y: y + (along === 'y' ? o : 0), z: 0 },
      [
        [0.13 * b, z + tall + 0.1 * b],
        [0.1 * b, z + tall + (0.5 + 0.15 * (k % 2)) * b],
      ],
      fine > 3 ? 8 : 6,
      look.ridge,
    );
  }
}

function house(sink: ShapeSink, part: Part, index: number, plan: SteepPlan, look: SteepLook, fine: number): void {
  const [x0, y0, x1, y1] = part.at,
    b = plan.body,
    boards = part.matter === 'boards',
    ground = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
    skin = boards ? pick(look.boards, draw(plan.seed, index, 2)) : pick(look.walls, draw(plan.seed, index, 1)),
    eave = part.z + (part.floors ? part.storey[0] + part.storey[1] * (part.floors - 1) : 0),
    front = wallOf(sink, [x0, y0], [x1, y0]),
    back = wallOf(sink, [x1, y1], [x0, y1]),
    sides = [wallOf(sink, [x1, y0], [x1, y1]), wallOf(sink, [x0, y1], [x0, y0])],
    bays = Math.max(1, Math.round(front.length / ((plan.people === 'gnome' ? 2.35 : 2.7) * b))),
    door = part.door === 'none' || part.door === 'barn' ? null : plan.tower && index === 0 ? (plan.tower.at[0] > (x0 + x1) / 2 ? 0 : bays - 1) : bays > 2 && draw(plan.seed, 4) < 0.5 ? bays >> 1 : bays - 1;
  // A roof that springs from the ground covers one room.
  if (!part.floors) sink.room?.(ground, part.z, part.z + part.rise);
  for (let i = 0; i < part.floors; i++) {
    const h = part.storey[i ? 1 : 0],
      z = part.z + (i ? part.storey[0] + part.storey[1] * (i - 1) : 0);
    sink.room?.(ground, z, z + h);
    if (part.door === 'barn') {
      front.quad(0, front.length, z, z + h, 0, skin);
      const half = Math.min(1.1 * b, front.length * 0.34),
        c = front.length / 2;
      sink.opening?.('door', front.at(c - half, z), front.at(c + half, z), h * 0.8);
      front.box(c - half - 0.1, c + half + 0.1, 0, h * 0.8 + 0.1, 0, 0.05, look.timber);
      front.quad(c - half, c + half, 0, h * 0.8, 0.055, look.doors[0]);
      if (fine > 2) for (let k = 1; k < 6; k++) front.quad(c - half + (half * k) / 3 - 0.012, c - half + (half * k) / 3 + 0.012, 0, h * 0.8, 0.06, look.dark);
    } else storey(front, z, h, i, bays, i ? null : door, part, skin, plan, look, fine);
    if (!boards) storey(back, z, h, i + 20, Math.max(1, bays - 1), null, { ...part, door: 'none' }, skin, plan, look, Math.min(fine, 3));
    else back.quad(0, back.length, z, z + h, 0, skin);
    for (const wall of sides) wall.quad(0, wall.length, z, z + h, 0, skin);
  }
  if (!boards && part.z === 0 && fine > 1 && part.door !== 'stoop') front.box(0, front.length, 0, 0.32 * b, 0, 0.07, look.base);
  if (!part.rise) {
    // Boards hung before the front end under a pent roof, and stand on brackets.
    sink.face([front.at(-0.1, eave, 0.2 * b), front.at(front.length + 0.1, eave, 0.2 * b), front.at(front.length + 0.1, eave + 0.75 * b, y0 - y1), front.at(-0.1, eave + 0.75 * b, y0 - y1)], pick(look.roof, draw(plan.seed, 3)));
    sink.face([front.at(0, part.z), front.at(0, part.z, y0 - y1), front.at(front.length, part.z, y0 - y1), front.at(front.length, part.z)], look.timber);
    if (fine > 2) for (let k = 0; k <= bays; k++) rod(sink, [front.at((front.length * k) / bays, part.z - 0.7 * b, y0 - y1 + 0.02), front.at((front.length * k) / bays, part.z - 0.03, -0.08)], 0.07 * b, 0.07 * b, 4, look.timber);
    return;
  }
  roof(sink, part, eave, plan, look, fine);
  const ends = part.ridge === 'y' ? [front, back] : sides;
  ends.forEach((wall, k) => gable(sink, wall, eave, k && part.ridge === 'y' ? { ...part, gable: 'plain' } : part, skin, plan, look, fine));
  if (part.ridge === 'y' && index === 0) attic(front, eave, part, plan, look, fine);
  if (part.ridge === 'x' && index === 0 && !boards) wallhead(sink, front, eave, part, skin, plan, look, fine);
  if (boards || fine < 1) return;
  const pots = index ? 1 : 2 + Math.round(plan.rank * 2),
    tall = part.rise * 0.34 + 1.1 * b;
  if (part.ridge === 'y') chimney(sink, x0 + 0.34 * b, y1 - (y1 - y0) * 0.3, eave + part.rise * 0.1, part.rise * 0.72 + tall * 0.6, pots, 'y', plan, look, skin, fine);
  else chimney(sink, x0 + 0.33 * b, (y0 + y1) / 2, eave + part.rise * 0.8, tall, pots, 'y', plan, look, skin, fine);
}

/** Small gables that rise from the front into the roof. */
function wallhead(sink: ShapeSink, front: Wall, eave: number, part: Part, skin: string, plan: SteepPlan, look: SteepLook, fine: number): void {
  const n = front.length > 11 ? 2 : 1,
    half = Math.min(1.35 * plan.body, front.length / (n * 2.6)),
    deep = (part.at[3] - part.at[1]) / 2;
  for (let k = 0; k < n; k++) {
    const c = front.length * (plan.tower ? (plan.tower.at[0] > (part.at[0] + part.at[2]) / 2 ? 0.3 : 0.7) : (k + 0.5) / n),
      rise = half * 1.35,
      sill = eave + 1.5 * plan.body,
      a = front.at(c - half, 0),
      b = front.at(c + half, 0),
      wall = wallOf(sink, [a.x, a.y], [b.x, b.y]),
      reach = (h: number): number => -Math.min(deep, ((h - eave) * deep) / part.rise);
    storey(wall, eave, sill - eave, 9, 1, null, part, skin, plan, look, fine);
    gable(sink, wall, sill, { ...part, rise, ridge: 'y' }, skin, plan, look, fine);
    for (const s of [-1, 1]) {
      const cheek = [front.at(c + s * half, eave), front.at(c + s * half, sill, reach(sill)), front.at(c + s * half, sill)],
        slope = [front.at(c + s * half, sill, -0.05), front.at(c + s * half, sill, reach(sill)), front.at(c, sill + rise, reach(sill + rise)), front.at(c, sill + rise, -0.05)];
      sink.face(s > 0 ? cheek : cheek.reverse(), skin);
      sink.face(s > 0 ? slope : slope.reverse(), pick(look.roof, draw(plan.seed, 3)));
    }
    if (plan.tower) return;
  }
}

/** The stair that leaves the front on its corbels, and the wide room it carries. */
function tower(sink: ShapeSink, plan: SteepPlan, look: SteepLook, fine: number): void {
  const t = plan.tower!,
    b = plan.body,
    n = fine > 3 ? 20 : fine > 2 ? 16 : fine > 1 ? 12 : 8,
    o = { x: t.at[0], y: t.at[1], z: 0 },
    skin = pick(look.walls, draw(plan.seed, 0, 1)),
    shaft: [number, number][] = [];
  if (t.from > 0) {
    // Rings of corbels, each a hand wider than the one below.
    const rows = fine > 2 ? 5 : 3;
    for (let k = 0; k < rows; k++) shaft.push([t.shaft * (0.2 + (0.8 * k) / rows), t.from + 0.3 * b * k], [t.shaft * (0.2 + (0.8 * (k + 1)) / rows), t.from + 0.3 * b * (k + 0.55)]);
  } else shaft.push([t.shaft * 1.06, 0]);
  shaft.push([t.shaft, t.floor - 0.95 * b]);
  // The stair goes up beside the house, from the ground.
  if (sink.room && !t.from) {
    const [main] = plan.parts,
      round = Array.from({ length: 16 }, (_, i) => ({ x: o.x + Math.cos((i / 8) * Math.PI) * t.shaft, y: o.y + Math.sin((i / 8) * Math.PI) * t.shaft }));
    for (let f = 0, z = 0; f < main.floors && z < t.floor - 1; z += main.storey[f ? 1 : 0], f++) sink.room(round, z, z + main.storey[f ? 1 : 0], { single: true, apart: true });
  }
  turned(sink, o, shaft, n, skin);
  const rows = fine > 2 ? 4 : 2,
    flare: [number, number][] = [];
  for (let k = 0; k < rows; k++) flare.push([t.shaft + ((t.room * 1.04 - t.shaft) * k) / rows, t.floor - 0.95 * b + (0.95 * b * k) / rows], [t.shaft + ((t.room * 1.04 - t.shaft) * (k + 1)) / rows, t.floor - 0.95 * b + (0.95 * b * (k + 0.55)) / rows]);
  turned(sink, o, [...flare, [t.room * 1.04, t.floor + 0.14 * b]], n, fine > 1 ? look.trim : skin);
  // Slits follow the turn of the stair.
  if (fine > 1)
    for (let k = 0, z = Math.max(t.from + 1.8 * b, 2.4 * b); z < t.floor - 2 * b; k++, z += 1.55 * b) {
      const a = -Math.PI / 2 + 0.75 * Math.sin(k * 1.7 + plan.seed),
        r = t.shaft * 1.004,
        slit = wallOf(sink, [o.x + Math.cos(a - 0.14) * r, o.y + Math.sin(a - 0.14) * r], [o.x + Math.cos(a + 0.14) * r, o.y + Math.sin(a + 0.14) * r]);
      sink.opening?.('window', slit.at(slit.length * 0.22, z), slit.at(slit.length * 0.78, z), z + 0.88 * b);
      slit.box(-0.1, slit.length + 0.1, z - 0.1, z + 1 * b, -0.1, 0.05, look.trim);
      slit.quad(slit.length * 0.22, slit.length * 0.78, z, z + 0.88 * b, 0.055, draw(plan.seed, k, 41) > 0.6 ? look.lit : look.glass);
    }
  // The room: eight sides, a tall window in each that sees the sky.
  const room = t.cap === 'lantern' ? 10 : 8,
    corner = (i: number, r = t.room): [number, number] => [o.x + Math.cos((i / room) * 2 * Math.PI + 0.2) * r, o.y + Math.sin((i / room) * 2 * Math.PI + 0.2) * r],
    h = t.top - t.floor - 0.14 * b;
  for (let i = 0; i < room; i++) {
    const wall = wallOf(sink, corner(i), corner(i + 1)),
      z = t.floor + 0.14 * b,
      m = wall.length * (t.cap === 'lantern' ? 0.06 : 0.25),
      [low, high] = [z + h * (t.cap === 'lantern' ? 0.16 : 0.26), z + h * 0.86];
    wall.quad(0, m, z, z + h, 0, skin);
    wall.quad(wall.length - m, wall.length, z, z + h, 0, skin);
    wall.quad(m, wall.length - m, z, low, 0, skin);
    wall.quad(m, wall.length - m, high, z + h, 0, skin);
    casement(wall, m, wall.length - m, low, high, t.cap === 'lantern' ? 0.06 : 0.2, skin, t.cap === 'lantern' || draw(plan.seed, i, 43) > 0.55, true, plan, look, fine);
  }
  turned(
    sink,
    o,
    [
      [t.room * 1.01, t.top - 0.02],
      [t.room * 1.13, t.top + 0.1 * b],
      [t.room * 1.13, t.top + 0.2 * b],
    ],
    fine > 1 ? n : 8,
    look.trim,
  );
  const z = t.top + 0.18 * b;
  let crest: number;
  if (t.cap === 'cone') {
    crest = z + 2.5 * t.room;
    turned(
      sink,
      o,
      [
        [t.room * 1.16, z],
        [t.room * 0.92, z + 0.26 * t.room],
        [t.room * 0.42, z + 1.35 * t.room],
        [0.05, crest],
      ],
      n,
      pick(look.roof, draw(plan.seed, 3)),
    );
  } else {
    const k = t.cap === 'dome' ? 1 : 0.62;
    crest = z + t.room * k + 0.05;
    turned(
      sink,
      o,
      Array.from({ length: fine > 2 ? 8 : 5 }, (_, i, all = fine > 2 ? 7 : 4) => [Math.max(0.06, t.room * 1.04 * Math.cos((i / all) * Math.PI * 0.49)), z + t.room * k * Math.sin((i / all) * Math.PI * 0.5)] as [number, number]),
      n,
      look.copper,
    );
    if (t.cap === 'dome' && fine > 1) {
      // The slit of the observer, and what looks through it.
      const a = -1.1 - 0.9 * draw(plan.seed, 44),
        dir = { x: Math.cos(a), y: Math.sin(a) };
      rod(
        sink,
        [
          { x: o.x + dir.x * t.room * 0.4, y: o.y + dir.y * t.room * 0.4, z: z + 0.45 * t.room },
          { x: o.x + dir.x * t.room * 1.35, y: o.y + dir.y * t.room * 1.35, z: z + 1.35 * t.room },
        ],
        0.17 * b,
        0.23 * b,
        8,
        look.iron,
      );
    }
  }
  if (fine < 2) return;
  if (plan.gear.includes('rings') && t.cap !== 'cone') rings(sink, { x: o.x, y: o.y, z: crest + 0.62 * b }, 0.52 * b, fine > 3 ? 20 : 12, look.copper);
  else finial(sink, { x: o.x, y: o.y, z: crest - 0.1 }, 1.1 * b, plan.seed, look.copper, fine);
}

export function steepHouse(sink: ShapeSink, plan: SteepPlan, look: SteepLook, detail: keyof typeof STEEP_DETAIL): void {
  const fine = STEEP_DETAIL[detail],
    b = plan.body;
  plan.parts.forEach((part, i) => house(sink, part, i, plan, look, fine));
  if (plan.tower) tower(sink, plan, look, fine);
  const main = plan.parts[0];
  if (plan.people !== 'gnome' || fine < 1) return;
  const [x0, y0, x1, y1] = main.at,
    cx = (x0 + x1) / 2,
    eave = main.storey[0] + main.storey[1] * (main.floors - 1),
    top = eave + main.rise,
    has = (g: string): boolean => plan.gear.includes(g);
  // A treadwheel hangs over the street door; under a low eave it would stand before it.
  const low = eave < 3.4 * b;
  if (has('crane') && !low) treadwheel(sink, { x: cx, y: y0, z: eave + 0.02 }, Math.min(0.42 * (x1 - x0), 1.5 * b), b, plan.seed, look, fine);
  else if (fine > 1) ropeAndCrate(sink, { x: cx, y: y0, z: eave + main.rise * 0.8 }, b, low ? main.storey[0] + 0.15 * b : eave * (0.45 + 0.35 * draw(plan.seed, 51)), look, fine);
  if (has('sails')) sails(sink, { x: cx, y: y0 + (y1 - y0) * 0.42, z: top - 0.25 * b }, Math.min(2.1 * b, 0.62 * (x1 - x0)), b, plan.seed, look, fine);
  if (has('workshop')) {
    // A glazed room astride the ridge, where the light is.
    const [w, l] = [(x1 - x0) * 0.46, (y1 - y0) * 0.34],
      cy = y0 + (y1 - y0) * 0.5,
      z = top - main.rise * 0.5,
      h = main.rise * 0.5 + 0.75 * b,
      ring: [number, number][] = [
        [cx - w / 2, cy - l / 2],
        [cx + w / 2, cy - l / 2],
        [cx + w / 2, cy + l / 2],
        [cx - w / 2, cy + l / 2],
      ];
    ring.forEach((p, i) => {
      const wall = wallOf(sink, p, ring[(i + 1) % 4]),
        n = Math.max(2, Math.round(wall.length / (0.75 * b)));
      wall.quad(0, wall.length, z, z + h, 0, draw(plan.seed, i, 61) > 0.5 ? look.lit : look.glass);
      if (fine > 1) for (let k = 0; k <= n; k++) wall.box((wall.length * k) / n - 0.035 * b, (wall.length * k) / n + 0.035 * b, z, z + h, -0.02, 0.03, look.copper);
      if (fine > 2) for (const k of [0.34, 0.68, 1]) wall.box(0, wall.length, z + h * k - 0.03 * b, z + h * k + 0.03 * b, -0.02, 0.03, look.copper);
    });
    roof(sink, { ...main, at: [cx - w / 2, cy - l / 2, cx + w / 2, cy + l / 2], gable: 'plain', rise: w * 0.42 }, z + h, plan, { ...look, roof: [look.copper], ridge: look.copper }, Math.min(fine, 2));
    for (const s of [-1, 1]) {
      const q = [
        { x: cx - w / 2, y: cy + (s * l) / 2, z: z + h },
        { x: cx + w / 2, y: cy + (s * l) / 2, z: z + h },
        { x: cx, y: cy + (s * l) / 2, z: z + h + w * 0.42 },
      ];
      sink.face(s < 0 ? q : q.reverse(), look.copper);
    }
  }
  if (has('flues') && fine > 1) {
    // Smoke from the workshop leaves by the slope, in copper, and goes over the ridge.
    const s = draw(plan.seed, 52) < 0.5 ? -1 : 1,
      off = 0.3 * (x1 - x0),
      foot = top - (off / ((x1 - x0) / 2)) * main.rise;
    for (let k = 0; k < 2; k++) {
      const [x, y] = [cx + s * off, y0 + (y1 - y0) * 0.24 + 0.32 * k * b],
        crest = top + (0.5 + 0.35 * k) * b,
        path = [
          { x, y, z: foot - 0.3 * b },
          { x, y, z: crest },
        ];
      rod(sink, path, 0.085 * b, 0.085 * b, fine > 3 ? 8 : 5, look.copper);
      turned(
        sink,
        { x, y, z: 0 },
        [
          [0.19 * b, crest + 0.06 * b],
          [0.03, crest + 0.24 * b],
        ],
        8,
        look.iron,
      );
      if (fine > 2) block(sink, x, y, foot + 0.1 * b, 0.3 * b, 0.3 * b, 0.08 * b, 0, look.iron);
    }
  }
}
