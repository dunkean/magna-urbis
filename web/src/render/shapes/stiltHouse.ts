/**
 * A house over the water: a deck first, the house on it second. Every post stands on its own ground, a little out of
 * line, dark up to the height of the flood; the house is set back behind an open deck where the day is spent.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { block, loft, type ShapeSink } from './shapeSink';

export interface StiltBody {
  /** Centre on the deck, half sizes, wall height, rise of the roof; `ridge` tells the axis the roof runs along. */
  x: number;
  y: number;
  half: [number, number];
  wall: number;
  rise: number;
  ridge: 'x' | 'y';
  cover: number;
  openings: { side: 0 | 1 | 2 | 3; at: number; kind: 'door' | 'window' | 'shop'; width: number }[];
}
export interface StiltPlan {
  /** Decks as x0, y0, x1, y1 and their height over the floor level. */
  decks: [number, number, number, number, number][];
  floor: number;
  flood: number;
  /** Height of the ground under a point, below the water for most of them. */
  ground: (x: number, y: number) => number;
  bodies: StiltBody[];
  rails: [number, number, number, number][];
  ladders: { x: number; y: number; side: 0 | 2 }[];
  racks: [number, number][];
  /** 0 straight and sound, 1 leaning and patched. */
  wear: number;
  carved: boolean;
  seed: number;
}
export interface StiltLook {
  post: string;
  wet: string;
  deck: string;
  wall: string[];
  covers: string[];
  edge: string;
  trim: string;
  dark: string;
  door: string;
  cloth: string;
  catch: string;
}
export const STILT_DETAIL = { minimal: { posts: 2, round: 4, fine: 0 }, flat: { posts: 1.4, round: 4, fine: 0 }, v2: { posts: 1, round: 5, fine: 1 }, crafted: { posts: 1, round: 6, fine: 2 }, ultra: { posts: 1, round: 8, fine: 2 } } as const;
type Detail = (typeof STILT_DETAIL)[keyof typeof STILT_DETAIL];

const draw = (seed: number, i: number, j = 0): number => {
  const x = Math.sin(seed * 12.9898 + i * 78.233 + j * 37.719) * 43758.5453;
  return x - Math.floor(x);
};

function pole(sink: ShapeSink, a: Vertex3, b: Vertex3, r: number, n: number, material: string, cap = false): void {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z },
    l = Math.hypot(d.x, d.y, d.z) || 1,
    up = Math.abs(d.z / l) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 },
    u = { x: (d.y * up.z - d.z * up.y) / l, y: (d.z * up.x - d.x * up.z) / l, z: (d.x * up.y - d.y * up.x) / l },
    k = Math.hypot(u.x, u.y, u.z) || 1,
    p = { x: u.x / k, y: u.y / k, z: u.z / k },
    q = { x: (d.y * p.z - d.z * p.y) / l, y: (d.z * p.x - d.x * p.z) / l, z: (d.x * p.y - d.y * p.x) / l },
    ring = (c: Vertex3): Vertex3[] =>
      Array.from({ length: n }, (_, i) => {
        const t = (i / n) * 2 * Math.PI,
          s = Math.cos(t) * r,
          v = Math.sin(t) * r;
        return { x: c.x + p.x * s + q.x * v, y: c.y + p.y * s + q.y * v, z: c.z + p.z * s + q.z * v };
      }),
    top = ring(b);
  loft(sink, ring(a), top, material);
  if (cap) sink.face(top, material);
}

export function stiltHouse(sink: ShapeSink, plan: StiltPlan, look: StiltLook, detail: keyof typeof STILT_DETAIL): void {
  const d: Detail = STILT_DETAIL[detail];
  plan.decks.forEach((deck, i) => platform(sink, plan, deck, look, d, i));
  plan.bodies.forEach((b, i) => body(sink, plan, b, look, d, i));
  for (const r of plan.rails) rail(sink, plan, r, look, d);
  for (const l of plan.ladders) ladder(sink, plan, l, look, d);
  if (d.fine) for (const [x, y] of plan.racks) rack(sink, plan, x, y, look, d);
}

function platform(sink: ShapeSink, plan: StiltPlan, [x0, y0, x1, y1, up]: StiltPlan['decks'][number], look: StiltLook, d: Detail, index: number): void {
  const z = plan.floor + up,
    step = 2.1 * d.posts,
    nx = Math.max(1, Math.round((x1 - x0 - 0.4) / step)),
    ny = Math.max(1, Math.round((y1 - y0 - 0.4) / step));
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= ny; j++) {
      const x = x0 + 0.2 + ((x1 - x0 - 0.4) * i) / nx,
        y = y0 + 0.2 + ((y1 - y0 - 0.4) * j) / ny,
        k = i * 17 + j + index * 101,
        lean = 0.12 + 0.34 * plan.wear,
        fx = x + lean * (draw(plan.seed, k, 1) - 0.5),
        fy = y + lean * (draw(plan.seed, k, 2) - 0.5),
        foot = plan.ground(fx, fy) - 0.4,
        r = 0.085 + 0.035 * draw(plan.seed, k, 3),
        // Here and there a post goes through the deck: it carries a rail, a boat, a lamp.
        over = d.fine && (i === 0 || i === nx) && (j === 0 || j === ny) && draw(plan.seed, k, 4) < 0.5 ? 0.9 : -0.12,
        t = Math.max(0, Math.min(1, (plan.flood - foot) / (z + over - foot))),
        at = (s: number): Vertex3 => ({ x: fx + (x - fx) * s, y: fy + (y - fy) * s, z: foot + (z + over - foot) * s });
      if (t > 0) pole(sink, at(0), at(t), r * 1.06, d.round, look.wet);
      if (t < 1) pole(sink, at(t), at(1), r, d.round, look.post, over > 0);
      if (d.fine && i < nx && (j === 0 || j === ny) && (i + index) % 2 === 0) {
        const nextX = x0 + 0.2 + ((x1 - x0 - 0.4) * (i + 1)) / nx;
        pole(sink, { x, y, z: z - 0.35 }, { x: nextX, y, z: Math.max(plan.ground(nextX, y) + 0.3, z - 1.9) }, 0.045, 4, look.post);
      }
    }
  for (const y of [y0 + 0.2, y1 - 0.2]) block(sink, (x0 + x1) / 2, y, z - 0.24, x1 - x0, 0.12, 0.16, 0, look.post);
  // Planks laid across, not one as long as the next.
  const n = d.fine > 1 ? Math.round((x1 - x0) / 0.3) : 1;
  for (let i = 0; i < n; i++) {
    const a = x0 + ((x1 - x0) * i) / n,
      b = x0 + ((x1 - x0) * (i + 1)) / n,
      e = n > 1 ? 0.16 * (draw(plan.seed, i, 60 + index) - 0.3) : 0,
      f = n > 1 ? 0.16 * (draw(plan.seed, i, 70 + index) - 0.3) : 0,
      g = n > 1 ? 0.018 : 0;
    block(sink, (a + b) / 2, (y0 - e + y1 + f) / 2, z - 0.08, b - a - g * 2, y1 - y0 + e + f, 0.08, 0, look.deck);
  }
}

function body(sink: ShapeSink, plan: StiltPlan, b: StiltBody, look: StiltLook, d: Detail, index: number): void {
  const along = b.ridge === 'x',
    [hx, hy] = b.half,
    z = plan.floor,
    wall = look.wall[index % look.wall.length],
    cover = look.covers[b.cover % look.covers.length],
    L = along ? hx : hy,
    W = along ? hy : hx;
  // u along the ridge, v across it.
  const p = (u: number, v: number, h: number): Vertex3 => (along ? { x: b.x + u, y: b.y + v, z: z + h } : { x: b.x - v, y: b.y + u, z: z + h });
  const top = b.wall + b.rise;
  sink.room?.(
    [
      [-hx, -hy],
      [hx, -hy],
      [hx, hy],
      [-hx, hy],
    ].map(([x, y]) => ({ x: b.x + x, y: b.y + y })),
    z,
    z + b.wall,
  );
  for (const s of [1, -1]) {
    const side = [p(-L * s, -W * s, 0), p(L * s, -W * s, 0), p(L * s, -W * s, b.wall), p(-L * s, -W * s, b.wall)];
    sink.face(side, wall);
    sink.face([p(L * s, -W * s, 0), p(L * s, W * s, 0), p(L * s, W * s, b.wall), p(L * s, 0, top), p(L * s, -W * s, b.wall)], wall);
  }
  // The roof: long gable eaves, a ridge that sags in the middle and rises at its ends.
  const over = 0.75,
    eave = 0.55,
    slope = b.rise / W,
    n = d.fine ? 6 : 2,
    sag = (u: number): number => 0.22 * (Math.abs(u) / L) ** 2 - 0.06 * plan.wear,
    thick = 0.13;
  for (const s of [1, -1]) {
    const at = (u: number, t: number, h: number): Vertex3 => p(u * s, -s * (W + eave) * (1 - t), b.wall - eave * slope + (b.rise + eave * slope) * t + sag(u) + h + 0.1);
    for (let i = 0; i < n; i++) {
      const u0 = -L - over + ((2 * L + 2 * over) * i) / n,
        u1 = -L - over + ((2 * L + 2 * over) * (i + 1)) / n,
        patch = d.fine && draw(plan.seed, i, 90 + s + index * 7) < plan.wear * 0.4 ? look.covers[(b.cover + 1) % look.covers.length] : cover;
      sink.face([at(u0, 0, 0), at(u1, 0, 0), at(u1, 1, 0), at(u0, 1, 0)], patch);
      sink.face([at(u0, 0, -thick), at(u1, 0, -thick), at(u1, 0, 0), at(u0, 0, 0)], look.edge);
      sink.face([at(u1, 0, -thick), at(u0, 0, -thick), at(u0, 1, -thick), at(u1, 1, -thick)], look.edge);
    }
    for (const e of [-1, 1]) {
      const u = e * (L + over),
        f = [at(u, 0, -thick - 0.1), at(u, 1, -thick - 0.1), at(u, 1, 0.06), at(u, 0, 0.06)];
      sink.face(e * s > 0 ? f : f.reverse(), look.trim);
      // Carved boards cross over the ridge of a rich house.
      if (plan.carved && d.fine) pole(sink, at(u, 0.9, 0), { ...at(u, 1, 0.75), ...(along ? { y: b.y + s * 0.55 } : { x: b.x - s * 0.55 }) }, 0.06, 4, look.trim);
    }
  }
  for (const o of b.openings) gap(sink, b, z, o, look, d);
  if (!d.fine) return;
  for (const [x, y] of [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy],
  ])
    block(sink, b.x + x, b.y + y, z, 0.17, 0.17, b.wall, 0, look.post);
  for (const s of [1, -1]) block(sink, b.x, b.y - s * (hy + 0.03), z + 0.02, hx * 2, 0.08, 0.14, 0, look.post);
}

function gap(sink: ShapeSink, b: StiltBody, z: number, o: StiltBody['openings'][number], look: StiltLook, d: Detail): void {
  const [hx, hy] = b.half,
    at = (u: number, h: number, out: number): Vertex3 =>
      o.side === 0 ? { x: b.x + u, y: b.y - hy - out, z: z + h } : o.side === 1 ? { x: b.x + hx + out, y: b.y + u, z: z + h } : o.side === 2 ? { x: b.x - u, y: b.y + hy + out, z: z + h } : { x: b.x - hx - out, y: b.y - u, z: z + h },
    w = o.width / 2,
    [lo, hi] = o.kind === 'door' ? [0.02, 1.85] : o.kind === 'shop' ? [0.75, 1.9] : [0.85, 1.6],
    quad = (a: number, c: number, e: number, f: number, out: number, m: string): void => sink.face([at(a, e, out), at(c, e, out), at(c, f, out), at(a, f, out)], m);
  sink.opening?.(o.kind === 'door' ? 'door' : 'window', at(o.at - w, lo, 0), at(o.at + w, lo, 0), z + hi);
  quad(o.at - w, o.at + w, lo, hi, 0.02, look.dark);
  if (!d.fine) return;
  for (const s of [-1, 1]) quad(o.at + s * w - 0.05, o.at + s * w + 0.05, lo, hi + 0.05, 0.05, look.trim);
  quad(o.at - w - 0.05, o.at + w + 0.05, hi, hi + 0.1, 0.05, look.trim);
  if (o.kind === 'door') {
    sink.face([at(o.at + w, lo, 0.04), at(o.at + w * 1.7, lo, 0.62), at(o.at + w * 1.7, hi, 0.62), at(o.at + w, hi, 0.04)], look.door);
    return;
  }
  // The shutter is a flap held up by a stick: it gives the shade.
  const flap = [at(o.at - w, hi, 0.06), at(o.at + w, hi, 0.06), at(o.at + w, hi - 0.12, 0.72), at(o.at - w, hi - 0.12, 0.72)];
  sink.face([...flap].reverse(), look.door);
  sink.face(flap, look.door);
  if (d.fine > 1) pole(sink, at(o.at, lo, 0.05), at(o.at, hi - 0.1, 0.66), 0.018, 4, look.trim);
  if (o.kind === 'shop') {
    const c = [at(o.at - w, lo, 0.5), at(o.at + w, lo, 0.5), at(o.at + w, lo, 0.03), at(o.at - w, lo, 0.03)];
    sink.face(c, look.deck);
    quad(o.at - w, o.at + w, lo - 0.1, lo, 0.5, look.deck);
  }
}

function rail(sink: ShapeSink, plan: StiltPlan, [x0, y0, x1, y1]: StiltPlan['rails'][number], look: StiltLook, d: Detail): void {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 1.3)),
    z = plan.floor,
    at = (i: number, h: number): Vertex3 => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n, z: z + h });
  for (let i = 0; i <= n; i++) pole(sink, at(i, 0), at(i, 0.95 + 0.08 * draw(plan.seed, i, 31)), 0.035, 4, look.post);
  for (const h of d.fine > 1 ? [0.45, 0.88] : [0.88]) pole(sink, at(0, h), at(n, h), 0.03, 4, look.post);
  if (d.fine > 1 && n > 2) {
    // The washing dries over the water.
    const a = at(1, 0.9),
      b = at(2, 0.9);
    sink.face([{ ...a, z: z + 0.28 }, { ...b, z: z + 0.36 }, b, a], look.cloth);
    sink.face([a, b, { ...b, z: z + 0.36 }, { ...a, z: z + 0.28 }], look.cloth);
  }
}

function ladder(sink: ShapeSink, plan: StiltPlan, l: StiltPlan['ladders'][number], look: StiltLook, d: Detail): void {
  const s = l.side === 0 ? -1 : 1,
    low = Math.max(plan.ground(l.x, l.y + s * 0.9), plan.flood - 1.4),
    at = (t: number, dx: number): Vertex3 => ({ x: l.x + dx, y: l.y + s * (0.9 * (1 - t) + 0.05), z: low + (plan.floor + (t > 1 ? 0.7 : 0) - low) * Math.min(1, t) });
  for (const dx of [-0.28, 0.28]) pole(sink, at(0, dx), { ...at(1, dx), z: plan.floor + 0.7 }, 0.04, 4, look.post);
  if (!d.fine) return;
  const n = Math.round((plan.floor - low) / 0.3);
  for (let i = 1; i <= n; i++) pole(sink, at(i / n, -0.28), at(i / n, 0.28), 0.025, 4, look.post);
}

/** Fish drying on sticks. */
function rack(sink: ShapeSink, plan: StiltPlan, x: number, y: number, look: StiltLook, d: Detail): void {
  const z = plan.floor;
  for (const dx of [-0.9, 0.9]) for (const dy of [-0.3, 0.3]) pole(sink, { x: x + dx, y: y + dy, z }, { x: x + dx, y: y + dy * 0.2, z: z + 1.45 }, 0.03, 4, look.post);
  for (const h of [0.85, 1.4]) pole(sink, { x: x - 1, y: y - 0.1, z: z + h }, { x: x + 1, y: y - 0.1, z: z + h }, 0.02, 4, look.post);
  if (d.fine < 2) return;
  for (const h of [0.85, 1.4])
    for (let i = 0; i < 9; i++) {
      const u = x - 0.85 + i * 0.21,
        f = [
          { x: u - 0.035, y: y - 0.13, z: z + h - 0.3 },
          { x: u + 0.035, y: y - 0.13, z: z + h - 0.3 },
          { x: u + 0.055, y: y - 0.13, z: z + h - 0.08 },
          { x: u, y: y - 0.13, z: z + h },
          { x: u - 0.055, y: y - 0.13, z: z + h - 0.08 },
        ];
      sink.face(f, look.catch);
      sink.face([...f].reverse(), look.catch);
    }
}
