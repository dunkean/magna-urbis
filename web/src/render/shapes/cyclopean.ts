/**
 * Houses of the giants: few stones, very large. Walls of unequal blocks that lean in, an opening of two uprights and
 * one lintel, roofs of whole trunks and slabs or of corbelled rings. The size of a stone is in metres and never follows
 * the house; what has human size (wicket, lean-to, ladder) tells how large the rest is.
 */
import type { Point, Vertex3 } from '../../../../rust/bridge/housesContract';
import { block, loft, type ShapeSink } from './shapeSink';

export interface CyclopeanPlan {
  /** Half length along x, half width along y; equal for a round tower. */
  half: [number, number];
  /** 2 for an ellipse, 4 and more for a hall with rounded corners. */
  square: number;
  wall: number;
  /** Metres the wall leans in over its whole height. */
  lean: number;
  door: { width: number; height: number };
  roof: 'slabs' | 'corbel' | 'turf';
  rise: number;
  windows: { at: number; z: number; width: number; height: number }[];
  lodger: boolean;
  seed: number;
}
export interface CyclopeanLook {
  stones: string[];
  lintel: string;
  slabs: string[];
  turf: string;
  trunk: string;
  cut: string;
  board: string;
  dark: string;
  iron: string;
  plaster: string;
  thatch: string;
}
export const CYCLOPEAN_DETAIL = {
  minimal: { sides: 12, relief: 0, trunks: 0, small: 0 },
  flat: { sides: 20, relief: 0, trunks: 1, small: 0 },
  v2: { sides: 32, relief: 1, trunks: 1, small: 1 },
  crafted: { sides: 48, relief: 2, trunks: 1, small: 2 },
  ultra: { sides: 64, relief: 2, trunks: 1, small: 2 },
} as const;

const draw = (seed: number, i: number, j = 0): number => {
  const x = Math.sin(seed * 12.9898 + i * 78.233 + j * 37.719) * 43758.5453;
  return x - Math.floor(x);
};

/** The wall by arc length: u in metres from the middle of the door, height, metres out of the face. */
class Wall {
  private readonly ring: Point[] = [];
  private readonly arc: number[] = [0];
  constructor(private readonly plan: CyclopeanPlan) {
    const n = 256,
      e = 2 / plan.square,
      pow = (v: number): number => Math.sign(v) * Math.abs(v) ** e;
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + (i / n) * 2 * Math.PI;
      this.ring.push({ x: pow(Math.cos(a)) * plan.half[0], y: pow(Math.sin(a)) * plan.half[1] });
      if (i) this.arc.push(this.arc[i - 1] + Math.hypot(this.ring[i].x - this.ring[i - 1].x, this.ring[i].y - this.ring[i - 1].y));
    }
  }
  get length(): number {
    return this.arc[this.arc.length - 1];
  }
  at(u: number, z: number, out = 0): Vertex3 {
    const l = this.length,
      s = ((u % l) + l) % l;
    let lo = 0,
      hi = this.arc.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.arc[m] <= s) lo = m;
      else hi = m;
    }
    const a = this.ring[lo],
      b = this.ring[hi],
      t = (s - this.arc[lo]) / (this.arc[hi] - this.arc[lo] || 1),
      d = Math.hypot(b.x - a.x, b.y - a.y) || 1,
      k = out - (this.plan.lean * Math.max(0, z)) / this.plan.wall,
      nx = (b.y - a.y) / d,
      ny = -(b.x - a.x) / d;
    return { x: a.x + (b.x - a.x) * t + nx * k, y: a.y + (b.y - a.y) * t + ny * k, z };
  }
}

export function giantHouse(sink: ShapeSink, plan: CyclopeanPlan, look: CyclopeanLook, detail: keyof typeof CYCLOPEAN_DETAIL): void {
  const d = CYCLOPEAN_DETAIL[detail],
    wall = new Wall(plan);
  courses(sink, plan, look, wall, d);
  sink.room?.(
    Array.from({ length: 32 }, (_, i) => wall.at((wall.length * i) / 32, 0)),
    0,
    plan.wall,
  );
  portal(sink, plan, look, wall, d.small);
  for (const w of plan.windows) hole(sink, look, wall, w);
  if (plan.roof === 'corbel') corbel(sink, plan, look, wall, d.sides, d.relief);
  else low(sink, plan, look, wall, d.sides, d.trunks, d.relief);
  if (plan.lodger) lodger(sink, plan, look, wall, d.small);
}

/** Courses of stones from the widest at the foot to the smaller at the top, none as long as its neighbour. */
function courses(sink: ShapeSink, plan: CyclopeanPlan, look: CyclopeanLook, wall: Wall, d: { sides: number; relief: number }): void {
  const heights: number[] = [];
  for (let z = -0.4, i = 0; z < plan.wall - 0.2; i++) {
    const h = Math.min(plan.wall - z, (1.6 - 0.6 * (z / plan.wall)) * (0.82 + 0.36 * draw(plan.seed, i)));
    heights.push(plan.wall - z - h < 0.5 ? plan.wall - z : h);
    z += heights[i];
  }
  const half = plan.door.width / 2 + 0.9,
    last = heights.length,
    // Hewn faces in one plane, tight joints: the size of a stone tells the size of its mason, never its relief.
    bed = (r: number, z: number, u: number): number => (r === 0 || r === last ? z : z + 0.07 * Math.sin(u * 0.35 + draw(plan.seed, r, 40) * 6.3));
  let z = -0.4;
  heights.forEach((h, r) => {
    const top = z + h,
      blocked = z < plan.door.height + 1.3 - 0.01;
    let u = blocked ? half : draw(plan.seed, r, 5) * 2,
      slant = 0;
    const end = blocked ? wall.length - half : u + wall.length,
      foot = z;
    for (let i = 0; u < end - 1e-6; i++) {
      let w = h * (1.1 + 1.7 * draw(plan.seed, r, i + 9));
      if (end - u - w < 0.9) w = end - u;
      const next = u + w < end - 1e-6 ? 0.16 * (draw(plan.seed, r, i + 140) - 0.5) : 0,
        material = look.stones[Math.floor(draw(plan.seed, r * 31 + i, 3) * look.stones.length)];
      stone(sink, material, wall, { low: [u - slant, u + w - next], high: [u + slant, u + w + next], under: v => bed(r, foot, v), over: v => bed(r + 1, top, v) }, d, draw(plan.seed, r, i + 77));
      u += w;
      slant = next;
    }
    z = top;
  });
}

interface StoneShape {
  low: [number, number];
  high: [number, number];
  under: (u: number) => number;
  over: (u: number) => number;
}
function stone(sink: ShapeSink, material: string, wall: Wall, shape: StoneShape, d: { sides: number; relief: number }, chance: number): void {
  const { low, high, under, over } = shape,
    wide = low[1] - low[0],
    // A long stone follows the curve of the plan.
    n = Math.max(1, Math.round(wide / (wall.length / d.sides))),
    out = d.relief ? 0.045 * chance : 0,
    g = d.relief > 1 ? 0.03 : 0;
  const at = (i: number, edge: boolean, top: boolean): Vertex3 => {
    const [a, b] = top ? high : low,
      u = edge ? a + ((b - a) * i) / n : a + g + ((b - a - 2 * g) * i) / n,
      z = top ? over(u) - (edge ? 0 : g) : under(u) + (edge ? 0 : g);
    return wall.at(u, z, edge && d.relief > 1 ? -0.02 : out);
  };
  for (let i = 0; i < n; i++) {
    sink.face([at(i, false, false), at(i + 1, false, false), at(i + 1, false, true), at(i, false, true)], material);
    if (d.relief < 2) continue;
    sink.face([at(i, false, true), at(i + 1, false, true), at(i + 1, true, true), at(i, true, true)], material);
    sink.face([at(i, true, false), at(i + 1, true, false), at(i + 1, false, false), at(i, false, false)], material);
  }
  if (d.relief < 2) return;
  sink.face([at(0, true, false), at(0, false, false), at(0, false, true), at(0, true, true)], material);
  sink.face([at(n, false, false), at(n, true, false), at(n, true, true), at(n, false, true)], material);
}

/** Two uprights, one lintel, a passage as deep as the wall, and in the great leaf a door for the others. */
function portal(sink: ShapeSink, plan: CyclopeanPlan, look: CyclopeanLook, wall: Wall, small: number): void {
  const { width, height } = plan.door,
    w = width / 2,
    deep = 1.9,
    top = plan.wall;
  const p = (u: number, z: number, out: number): Vertex3 => {
    const o = wall.at(0, 0);
    return { x: o.x + u, y: o.y - out + (plan.lean * Math.max(0, z)) / plan.wall, z };
  };
  sink.opening?.('door', p(-w, 0, 0), p(w, 0, 0), height);
  const box = (a: number, b: number, z0: number, z1: number, back: number, out: number, m: string, tilt = 0): void => {
    const q = (u: number, z: number, o: number): Vertex3 => p(u, z + tilt * u, o),
      low = [q(a, z0, out), q(b, z0, out), q(b, z0, -back), q(a, z0, -back)],
      high = [q(a, z1, out), q(b, z1, out), q(b, z1, -back), q(a, z1, -back)];
    loft(sink, low, high, m);
    sink.face(high, m);
    sink.face([...low].reverse(), m);
  };
  const jut = 0.24;
  box(-w - 1.15, -w, -0.3, height, deep, jut, look.lintel);
  box(w, w + 1.25, -0.3, height + 0.05, deep, jut, look.lintel);
  box(-w - 1.9, w + 1.7, height + 0.03, height + 1.55, deep, jut + 0.12, look.lintel, 0.006);
  // A triangle left open over the lintel carries the weight away from it, as at Mycenae.
  if (top > height + 3.2) sink.face([p(-1.1, height + 1.6, 0.3), p(1.1, height + 1.6, 0.3), p(0, height + 3, 0.3)], look.dark);
  sink.face([p(-w, 0.02, jut), p(w, 0.02, jut), p(w, 0.02, -deep), p(-w, 0.02, -deep)], look.slabs[0]);
  const back = -deep + 0.55,
    n = small ? 6 : 1;
  sink.face([p(-w, 0, back - 0.1), p(w, 0, back - 0.1), p(w, height, back - 0.1), p(-w, height, back - 0.1)], look.dark);
  for (let i = 0; i < n; i++) {
    const a = -w + (width * i) / n,
      b = -w + (width * (i + 1)) / n;
    box(a + 0.03, b - 0.03, 0.1, height - 0.12 - 0.1 * (i % 2), 0.1 - back, back, look.board);
  }
  if (!small) return;
  for (const z of [height * 0.24, height * 0.72]) box(-w + 0.1, w - 0.1, z, z + 0.22, -back, back + 0.06, look.iron);
  // The wicket: a man's door in a giant's.
  const x = w * 0.42;
  box(x - 0.6, x + 0.6, 0.08, 2.2, -back, back + 0.06, look.iron);
  box(x - 0.47, x + 0.47, 0.1, 2.05, -back, back + 0.1, look.dark);
  box(x - 0.43, x + 0.43, 0.12, 2, -back, back + 0.13, look.cut);
  box(x + 0.26, x + 0.33, 1, 1.08, -back, back + 0.2, look.iron);
}

function hole(sink: ShapeSink, look: CyclopeanLook, wall: Wall, w: CyclopeanPlan['windows'][number]): void {
  const a = w.at - w.width / 2,
    b = w.at + w.width / 2,
    q = (k: number, g: number, out: number): Vertex3[] => [wall.at(a - g, w.z - g, out), wall.at(b + g, w.z - g, out), wall.at(b + g * k, w.z + w.height + g, out), wall.at(a - g * k, w.z + w.height + g, out)];
  sink.opening?.('window', wall.at(a, w.z), wall.at(b, w.z), w.z + w.height);
  const outer = q(0.8, 0.3, 0.1),
    inner = q(1, 0, 0.1),
    deep = q(1, 0, 0.055),
    foot = q(0.8, 0.3, -0.1);
  loft(sink, outer, inner, look.lintel);
  loft(sink, foot, outer, look.lintel);
  sink.face(deep, look.dark);
}

const ringOf = (wall: Wall, sides: number, z: number, out: number): Vertex3[] => Array.from({ length: sides }, (_, i) => wall.at((wall.length * i) / sides, z, out));

/** Rings of stone, each a little inside the last, until only the smoke hole is left. */
function corbel(sink: ShapeSink, plan: CyclopeanPlan, look: CyclopeanLook, wall: Wall, sides: number, relief: number): void {
  const steps = relief ? 9 : 5,
    [hx, hy] = plan.half.map(h => h - plan.lean),
    at = (t: number): Vertex3[] => {
      const k = Math.cos(t * 1.36),
        z = plan.wall + plan.rise * Math.sin(t * 1.36);
      return ringOf(wall, sides, plan.wall, 0).map(p => ({ x: (p.x / hx) * hx * k, y: (p.y / hy) * hy * k, z }));
    };
  let low = ringOf(wall, sides, plan.wall, 0.35),
    z = plan.wall;
  sink.face([...ringOf(wall, sides, plan.wall - 0.01, 0.35)].reverse(), look.slabs[0]);
  for (let i = 1; i <= steps; i++) {
    const next = at(i / steps),
      rise = next[0].z,
      m = (k: number): string => look.slabs[Math.floor(draw(plan.seed, i, Math.floor(k / 3)) * look.slabs.length)],
      up = low.map(p => ({ ...p, z: rise })),
      inner = next.map((p, k) => ({ x: p.x + (low[k].x - p.x) * 0.02, y: p.y + (low[k].y - p.y) * 0.02, z: rise }));
    loft(
      sink,
      low.map(p => ({ ...p, z })),
      up,
      m,
    );
    loft(sink, up, inner, m);
    low = inner;
    z = rise;
  }
  sink.face(
    low.map(p => ({ ...p, z: z + 0.02 })),
    look.dark,
  );
}

/** A low roof of trunks as long as the hall is wide, under slabs or turf held by stones. */
function low(sink: ShapeSink, plan: CyclopeanPlan, look: CyclopeanLook, wall: Wall, sides: number, trunks: number, relief: number): void {
  const [hx] = plan.half,
    long = Math.max(0, hx - plan.half[1]) * 0.9,
    eave = ringOf(wall, sides, plan.wall, 1.05).map(p => ({ ...p, z: plan.wall + 0.42 })),
    edge = eave.map(p => ({ ...p, z: p.z + 0.5 })),
    under = ringOf(wall, sides, plan.wall, -0.4).map(p => ({ ...p, z: plan.wall + 0.42 }));
  loft(sink, under, eave, look.trunk);
  loft(sink, eave, edge, plan.roof === 'turf' ? look.cut : look.slabs[1]);
  const rows = plan.roof === 'turf' ? 4 : 5,
    ring = (t: number): Vertex3[] =>
      edge.map(p => {
        const tx = Math.max(-long, Math.min(long, p.x)),
          k = 1 - t * 0.94;
        return { x: tx + (p.x - tx) * k, y: p.y * k, z: p.z + plan.rise * (t * 0.7 + 0.3 * Math.sin((t * Math.PI) / 2)) + (plan.roof === 'turf' ? 0.18 * Math.sin(p.x * 0.5 + p.y * 0.4 + plan.seed) * Math.sin(t * Math.PI) : 0) };
      });
  let a = edge;
  for (let i = 1; i <= rows; i++) {
    const b = ring(i / rows),
      lip = plan.roof === 'slabs' && relief && i < rows ? 0.2 : 0,
      m = (k: number): string => (plan.roof === 'turf' ? look.turf : look.slabs[Math.floor(draw(plan.seed + 2, i, Math.floor((k + i) / 3)) * look.slabs.length)]);
    const high = b.map(p => ({ ...p, z: p.z + lip * 0.2 }));
    loft(sink, a, high, m);
    if (lip) {
      const step = b.map(p => ({ ...p, z: p.z + lip }));
      loft(sink, high, step, m);
      a = step;
    } else a = high;
  }
  sink.face(a, plan.roof === 'turf' ? look.turf : look.slabs[2 % look.slabs.length]);
  // The smoke hole between two standing slabs.
  const z = a[0].z - 0.1;
  for (const s of [-1, 1]) block(sink, 0, s * 0.75, z, 2.1, 0.32, 0.95, 0, look.slabs[0]);
  block(sink, 0, 0, z + 0.95, 2.5, 2.2, 0.3, 0.05, look.slabs[1]);
  block(sink, 0, 0, z, 1.9, 1.1, 0.5, 0, look.dark);
  if (!trunks) return;
  const count = Math.round(wall.length / 2.6);
  for (let i = 0; i < count; i++) {
    const u = (wall.length * (i + 0.5)) / count,
      inner = wall.at(u, plan.wall, -1),
      outer = wall.at(u, plan.wall, 1.25 + 0.3 * draw(plan.seed, i, 21)),
      r = 0.3 + 0.1 * draw(plan.seed, i, 22);
    trunk(sink, inner, outer, r, plan.wall + 0.1, relief > 1 ? 8 : 6, look);
  }
}

function trunk(sink: ShapeSink, a: Point, b: Point, r: number, z: number, n: number, look: CyclopeanLook): void {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1,
    nx = -(b.y - a.y) / l,
    ny = (b.x - a.x) / l,
    ring = (p: Point, k: number): Vertex3[] =>
      Array.from({ length: n }, (_, i) => {
        const t = (i / n) * 2 * Math.PI;
        return { x: p.x - nx * Math.cos(t) * r * k, y: p.y - ny * Math.cos(t) * r * k, z: z + Math.sin(t) * r * k };
      });
  const near = ring(b, 0.93);
  loft(sink, ring(a, 1), near, look.trunk);
  sink.face(near, look.cut);
}

/** A man's house leaning on the giant's wall. */
function lodger(sink: ShapeSink, plan: CyclopeanPlan, look: CyclopeanLook, wall: Wall, small: number): void {
  const u = plan.door.width / 2 + 5.4,
    w = 2.2,
    deep = 2.9,
    p = (a: number, z: number, out: number): Vertex3 => {
      const o = wall.at(u, 0),
        q = wall.at(u + 0.1, 0),
        l = Math.hypot(q.x - o.x, q.y - o.y),
        tx = (q.x - o.x) / l,
        ty = (q.y - o.y) / l;
      return { x: o.x + tx * a + ty * out, y: o.y + ty * a - tx * out, z };
    };
  const quad = (m: string, ...v: [number, number, number][]): void =>
    sink.face(
      v.map(([a, z, o]) => p(a, z, o)),
      m,
    );
  sink.room?.([p(-w, 0, deep), p(w, 0, deep), p(w, 0, 0.1), p(-w, 0, 0.1)], 0, 2.4, { single: true });
  sink.opening?.('door', p(-0.95, 0, deep), p(-0.05, 0, deep), 1.85);
  sink.opening?.('window', p(0.6, 0.95, deep), p(1.45, 0.95, deep), 1.65);
  quad(look.plaster, [-w, 0, deep], [w, 0, deep], [w, 2.15, deep], [-w, 2.15, deep]);
  quad(look.plaster, [w, 0, deep], [w, 0, -0.6], [w, 3.75, -0.6], [w, 2.15, deep]);
  quad(look.plaster, [-w, 0, -0.6], [-w, 0, deep], [-w, 2.15, deep], [-w, 3.75, -0.6]);
  quad(look.thatch, [-w - 0.35, 2.05, deep + 0.45], [w + 0.35, 2.05, deep + 0.45], [w + 0.35, 4.02, -0.6], [-w - 0.35, 4.02, -0.6]);
  quad(look.cut, [-w - 0.35, 1.85, deep + 0.45], [w + 0.35, 1.85, deep + 0.45], [w + 0.35, 2.05, deep + 0.45], [-w - 0.35, 2.05, deep + 0.45]);
  quad(look.board, [-0.95, 0, deep + 0.03], [-0.05, 0, deep + 0.03], [-0.05, 1.85, deep + 0.03], [-0.95, 1.85, deep + 0.03]);
  quad(look.dark, [0.6, 0.95, deep + 0.03], [1.45, 0.95, deep + 0.03], [1.45, 1.65, deep + 0.03], [0.6, 1.65, deep + 0.03]);
  if (!small) return;
  for (const a of [-w, 0.25, w - 0.16]) quad(look.trunk, [a, 0, deep + 0.05], [a + 0.16, 0, deep + 0.05], [a + 0.16, 2.1, deep + 0.05], [a, 2.1, deep + 0.05]);
}

export interface DolmenPlan {
  length: number;
  width: number;
  height: number;
  seed: number;
}
/** The poor giant's house: standing stones and one slab, closed at the back with boulders, in front with a hide. */
export function dolmen(sink: ShapeSink, plan: DolmenPlan, look: CyclopeanLook, detail: keyof typeof CYCLOPEAN_DETAIL): void {
  const { length: l, width: w, height: h } = plan,
    { relief } = CYCLOPEAN_DETAIL[detail];
  const front = -w * 0.38;
  sink.room?.(
    [
      [-l * 0.44, front],
      [l * 0.44, front],
      [l * 0.44, w * 0.46],
      [-l * 0.44, w * 0.46],
    ].map(([x, y]) => ({ x, y })),
    0,
    h,
    { single: true },
  );
  // The gap between the two hides.
  sink.opening?.('open', { x: -0.13 * l, y: front, z: 0 }, { x: 0.03 * l, y: front, z: 0 }, h);
  const upright = (x: number, y: number, a: number, b: number, tall: number, k: number): void => {
    const n = relief ? 8 : 5,
      ring = (z: number, s: number, dx = 0): Vertex3[] =>
        Array.from({ length: n }, (_, i) => {
          const t = (i / n) * 2 * Math.PI,
            g = 1 + 0.16 * (draw(plan.seed, i, k) - 0.5);
          return { x: x + dx + Math.cos(t) * a * s * g, y: y + Math.sin(t) * b * s * g, z };
        }),
      lean = 0.3 * (draw(plan.seed, k, 2) - 0.5),
      rings = [ring(-0.4, 1.06), ring(tall * 0.35, 1, lean * 0.4), ring(tall * 0.8, 0.86, lean * 0.8), ring(tall, 0.62, lean)];
    for (let i = 1; i < 4; i++) loft(sink, rings[i - 1], rings[i], look.stones[k % look.stones.length]);
    sink.face(rings[3], look.stones[k % look.stones.length]);
  };
  const tilt = (x: number): number => h + 0.07 * x;
  [-0.42, -0.05, 0.36].forEach((t, i) => {
    upright(t * l, -w * 0.42, 1.15 + 0.3 * draw(plan.seed, i, 4), 0.62, tilt(t * l) + 0.25, i);
    upright(t * l + 0.5, w * 0.42, 1.5, 0.7, tilt(t * l) + 0.25, i + 3);
  });
  for (let i = 0; i < 9; i++) upright(-l * 0.44 + (l * 0.88 * i) / 8, w * 0.46, 1.25, 0.75, h * (0.55 + 0.3 * draw(plan.seed, i, 8)), i + 6);
  // The capstone, one piece, thick in the middle.
  const n = relief ? 14 : 8,
    cap = (k: number, z: number): Vertex3[] =>
      Array.from({ length: n }, (_, i) => {
        const t = (i / n) * 2 * Math.PI,
          g = 1 + 0.15 * (draw(plan.seed, i, 50) - 0.5),
          x = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.7 * l * 0.6 * k * g,
          y = Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** 0.7 * w * 0.68 * k * g;
        return { x, y, z: tilt(x) + z + 0.12 * (draw(plan.seed, i, 51) - 0.5) };
      }),
    rings = [cap(0.86, 0.1), cap(1, 0.5), cap(0.97, 1.05), cap(0.66, 1.6)];
  sink.face([...rings[0]].reverse(), look.lintel);
  for (let i = 1; i < 4; i++) loft(sink, rings[i - 1], rings[i], look.lintel);
  sink.face(rings[3], look.lintel);
  // Hides hung between the front stones.
  for (const [a, b, m] of [
    [-0.36, -0.13, look.board],
    [0.03, 0.27, look.thatch],
  ] as const) {
    const s = relief ? 6 : 1;
    for (let i = 0; i < s; i++) {
      const x0 = l * (a + ((b - a) * i) / s),
        x1 = l * (a + ((b - a) * (i + 1)) / s),
        f = (x: number): number => -w * 0.38 + 0.14 * Math.sin(x * 5),
        foot = (x: number): number => 0.25 + 0.22 * Math.abs(Math.sin(x * 2.3));
      sink.face(
        [
          { x: x0, y: f(x0) - 0.15, z: foot(x0) },
          { x: x1, y: f(x1) - 0.15, z: foot(x1) },
          { x: x1, y: f(x1), z: tilt(x1) + 0.1 },
          { x: x0, y: f(x0), z: tilt(x0) + 0.1 },
        ],
        m,
      );
    }
  }
}
