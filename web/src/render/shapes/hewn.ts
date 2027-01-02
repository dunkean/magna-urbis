/**
 * A house of dressed stone that reads as cut from the rock: battered masses one above the other, a terrace on each, a
 * deep portal drawn back in steps, few and narrow lights, square stacks. Dwarves, duergar and drow differ by their plan;
 * tower houses of other high countries take the same solid.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { loft, type ShapeSink } from './shapeSink';

export interface HewnPlan {
  /** x0, y0, x1, y1, foot, top, batter (m in for each m up), parapet over the top, rise of a stone roof (0: a terrace), its kind (0 hips, 1 a gable on the street, 2 one slope up to the back). */
  masses: [number, number, number, number, number, number, number, number, number, number][];
  /** Corners cut off the masses that carry a terrace. */
  chamfer: number;
  /** Mass, place from the middle of its front, width, height, steps, pointed head (1). */
  portals: [number, number, number, number, number, number][];
  /** Mass, side (0 street, 1 right, 2 back, 3 left), place, sill, width, height, pointed head (1). */
  holes: [number, number, number, number, number, number, number][];
  /** Mass, place on its front, width, how far it stands out: flat piers up the whole wall. */
  piers: [number, number, number, number][];
  /** x, y, foot, height, size. */
  stacks: [number, number, number, number, number][];
  /** A cut band under the edge of each terrace. */
  band: number;
  seed: number;
}
export interface HewnLook {
  /** Two or three close tones of one stone, one for each mass. */
  stones: string[];
  /** Jambs, lintels, bands and copings. */
  dressed: string;
  paving: string;
  slab: string;
  door: string;
  iron: string;
  dark: string;
}
export const HEWN_DETAIL = { minimal: { fine: 0 }, flat: { fine: 1 }, v2: { fine: 2 }, crafted: { fine: 3 }, ultra: { fine: 4 } } as const;

type At = (u: number, z: number, inn?: number) => Vertex3;
type Put = (points: Vertex3[], material: string) => void;
type Outline = [u: number, z: number][];

/** Foot, jambs and head of an opening; a flat head keeps its middle point, so that every outline has the same corners. */
const outline = (at: number, sill: number, width: number, height: number, pointed: number): Outline => {
  const w = width / 2,
    spring = pointed ? height - Math.min(0.5 * height, 1.15 * width) : height;
  return [
    [at + w, sill],
    [at + w, sill + spring],
    [at, sill + height],
    [at - w, sill + spring],
    [at - w, sill],
  ];
};

/** A wall pierced by openings that do not overlap along it: bands of stone beside, under and over each. */
function pierced(put: Put, at: At, edge: (z: number) => number, z0: number, z1: number, holes: Outline[], material: string): void {
  const sorted = [...holes].sort((a, b) => a[4][0] - b[4][0]);
  // Openings one above the other share a column.
  const columns: { from: number; to: number; holes: Outline[] }[] = [];
  for (const h of sorted) {
    const last = columns[columns.length - 1];
    if (last && h[4][0] < last.to - 1e-6) {
      last.to = Math.max(last.to, h[0][0]);
      last.holes.push(h);
    } else columns.push({ from: h[4][0], to: h[0][0], holes: [h] });
  }
  const strip = (a: number | undefined, b: number | undefined, low: number, high: number): void => {
    if (high - low < 1e-6) return;
    const left = (z: number): number => a ?? -edge(z),
      right = (z: number): number => b ?? edge(z);
    put([at(left(low), low), at(right(low), low), at(right(high), high), at(left(high), high)], material);
  };
  let done: number | undefined;
  for (const c of columns) {
    strip(done, c.from, z0, z1);
    let z = z0;
    for (const h of c.holes.sort((a, b) => a[0][1] - b[0][1])) {
      const [r, rs, top, ls, l] = h;
      strip(c.from, c.to, z, r[1]);
      if (l[0] - c.from > 1e-6) strip(c.from, l[0], r[1], top[1]);
      if (c.to - r[0] > 1e-6) strip(r[0], c.to, r[1], top[1]);
      if (top[1] - rs[1] > 1e-6) {
        put([at(...rs), at(rs[0], top[1]), at(...top)], material);
        put([at(...ls), at(...top), at(ls[0], top[1])], material);
      }
      z = top[1];
    }
    strip(c.from, c.to, z, z1);
    done = c.to;
  }
  strip(done, undefined, z0, z1);
}

const fill = (put: Put, at: At, o: Outline, inn: number, material: string): void =>
  put(
    o.map(([u, z]) => at(u, z, inn)),
    material,
  );
/** The thickness of the stone round an opening, its foot included. */
function reveal(put: Put, at: At, o: Outline, from: number, to: number, material: string): void {
  for (let i = 0; i < o.length; i++) {
    const a = o[i],
      b = o[(i + 1) % o.length];
    put([at(a[0], a[1], from), at(a[0], a[1], to), at(b[0], b[1], to), at(b[0], b[1], from)], material);
  }
}
const slab = (put: Put, at: At, u0: number, u1: number, z0: number, z1: number, out: number, material: string): void => {
  put([at(u0, z0, -out), at(u1, z0, -out), at(u1, z1, -out), at(u0, z1, -out)], material);
  put([at(u0, z1, -out), at(u1, z1, -out), at(u1, z1), at(u0, z1)], material);
  put([at(u0, z0), at(u1, z0), at(u1, z0, -out), at(u0, z0, -out)], material);
  put([at(u1, z0, -out), at(u1, z0), at(u1, z1), at(u1, z1, -out)], material);
  put([at(u0, z0), at(u0, z0, -out), at(u0, z1, -out), at(u0, z1)], material);
};

/** The portal goes into the wall in steps, each a stone narrower; the leaf hangs at the bottom of it. */
function portal(put: Put, at: At, [, place, width, height, steps, pointed]: HewnPlan['portals'][number], look: HewnLook, fine: number): void {
  const inset = 0.24,
    deep = 0.26,
    ring = (k: number): Outline => outline(place, 0, width + 2 * inset * (steps - k), height + inset * (steps - k), pointed);
  let inn = 0;
  for (let k = 0; k < steps; k++) {
    const a = ring(k),
      b = ring(k + 1);
    reveal(put, at, a, inn, inn + deep, look.dressed);
    inn += deep;
    for (let i = 0; i < 4; i++) put([at(...a[i], inn), at(...a[i + 1], inn), at(...b[i + 1], inn), at(...b[i], inn)].reverse(), look.dressed);
    put([at(...a[4], inn), at(...a[0], inn), at(...b[0], inn), at(...b[4], inn)], look.dressed);
  }
  const last = ring(steps);
  reveal(put, at, last, inn, inn + 0.22, look.dressed);
  inn += 0.22;
  fill(put, at, last, inn, look.door);
  if (fine < 3) return;
  const line = (u0: number, u1: number, z0: number, z1: number, m: string): void => put([at(u0, z0, inn - 0.015), at(u1, z0, inn - 0.015), at(u1, z1, inn - 0.015), at(u0, z1, inn - 0.015)], m);
  const clear = pointed ? height - 1.15 * width : height;
  line(place - 0.008, place + 0.008, 0, clear, look.dark);
  for (const z of [0.18, 0.5, 0.82]) for (const s of [-1, 1]) line(place + (s < 0 ? -0.46 : 0.06) * width, place + (s < 0 ? -0.06 : 0.46) * width, z * clear - 0.035, z * clear + 0.035, look.iron);
}

function light(put: Put, at: At, o: Outline, look: HewnLook, fine: number): void {
  const deep = 0.34;
  reveal(put, at, o, 0, deep, look.dressed);
  fill(put, at, o, deep, look.dark);
  if (fine < 4) return;
  const [u0, u1] = [o[4][0], o[0][0]],
    [z0, z1] = [o[0][1], o[1][1]];
  // An iron bar keeps a wide light; slits need none.
  if (u1 - u0 > 0.5) for (const k of [0.33, 0.67]) put([at(u0 + (u1 - u0) * k - 0.015, z0, deep - 0.06), at(u0 + (u1 - u0) * k + 0.015, z0, deep - 0.06), at(u0 + (u1 - u0) * k + 0.015, z1, deep - 0.06), at(u0 + (u1 - u0) * k - 0.015, z1, deep - 0.06)], look.iron);
}

function mass(sink: ShapeSink, plan: HewnPlan, index: number, look: HewnLook, fine: number): void {
  const [x0, y0, x1, y1, z0, z1, batter, parapet, rise, roof] = plan.masses[index],
    cut = rise ? 0 : plan.chamfer,
    foot = z0 ? z0 : -1,
    top = z1 + parapet,
    [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2],
    [hx, hy] = [(x1 - x0) / 2, (y1 - y0) / 2],
    stone = look.stones[index % look.stones.length],
    lean = (z: number): number => batter * (z - z0),
    put: Put = (points, material) => sink.face(points, material),
    corner = (z: number, k = 0): Vertex3[] => {
      const a = hx - lean(z) - k,
        b = hy - lean(z) - k;
      const at = (x: number, y: number): Vertex3 => ({ x: cx + x, y: cy + y, z }),
        c = cut;
      return c ? [at(c - a, -b), at(a - c, -b), at(a, c - b), at(a, b - c), at(a - c, b), at(c - a, b), at(-a, b - c), at(-a, c - b)] : [at(-a, -b), at(a, -b), at(a, b), at(-a, b)];
    };
  if (cut) {
    const low = corner(foot),
      high = corner(top);
    for (let i = 1; i < 8; i += 2) put([low[i], low[(i + 1) % 8], high[(i + 1) % 8], high[i]], stone);
  }
  sink.room?.(corner(z0), z0, z1);
  for (let side = 0; side < 4; side++) {
    const half = side % 2 ? hy : hx,
      off = side % 2 ? hx : hy,
      at: At = (u, z, inn = 0) => {
        const d = off - lean(z) - inn;
        return side === 0 ? { x: cx + u, y: cy - d, z } : side === 1 ? { x: cx + d, y: cy + u, z } : side === 2 ? { x: cx - u, y: cy + d, z } : { x: cx - d, y: cy - u, z };
      },
      edge = (z: number): number => half - lean(z) - cut,
      portals = side ? [] : plan.portals.filter(p => p[0] === index),
      holes = plan.holes.filter(h => h[0] === index && h[1] === side).map(([, , u, z, w, h, pointed]) => outline(u, z, w, h, pointed));
    if (fine < 2) {
      pierced(put, at, edge, foot, top, [], stone);
      for (const [, u, w, h, steps, pointed] of portals) fill(put, at, outline(u, z0, w + 0.3 * steps, h + 0.15 * steps, pointed), -0.03, look.dark);
      if (fine) for (const h of holes) fill(put, at, h, -0.03, look.dark);
      continue;
    }
    const gates = portals.map(([, u, w, h, steps, pointed]) => outline(u, 0, w + 0.48 * steps, h + 0.24 * steps, pointed));
    pierced(put, at, edge, foot, top, [...gates, ...holes], stone);
    for (const [, u, w, h] of portals) sink.opening?.('door', at(u - w / 2, 0), at(u + w / 2, 0), h);
    for (const h of holes) sink.opening?.('window', at(...h[4]), at(h[0][0], h[0][1]), h[2][1]);
    for (const p of portals) portal(put, at, p, look, fine);
    for (const h of holes) light(put, at, h, look, fine);
    if (!side)
      for (const [m, u, w, out] of plan.piers) {
        if (m !== index) continue;
        // A pier dies into the wall under the edge of the terrace.
        const [a, b] = [u - w / 2, u + w / 2];
        slab(put, at, a, b, foot, z1 - 0.25, out, stone);
      }
    if (plan.band && (parapet || (rise && !roof))) {
      const z = z1 - 0.12,
        e = edge(z) + 0.05;
      slab(put, at, -e, e, z, z + plan.band, 0.05, look.dressed);
      // A row of cut teeth under the band: shadow is the only ornament.
      if (fine > 3 && !side) {
        const n = Math.round((2 * e) / 0.42);
        for (let i = 0; i < n; i++) {
          const u = -e + ((i + 0.5) * 2 * e) / n;
          put([at(u - 0.13, z, -0.045), at(u, z - 0.2, -0.004), at(u + 0.13, z, -0.045)], look.dressed);
        }
      }
    }
  }
  if (rise && roof) {
    const low = corner(top);
    if (roof === 2) {
      // One cut from the street up to the back: the mass ends like a blade.
      const [c, d] = [
        { ...low[2], z: top + rise },
        { ...low[3], z: top + rise },
      ];
      put([low[0], low[1], c, d], look.slab);
      put([low[1], low[2], c], stone);
      put([low[3], low[0], d], stone);
      put([low[2], low[3], d, c], stone);
      return;
    }
    // A gable on the street, thick slabs lying on it.
    const mid = (a: Vertex3, b: Vertex3, out: number): Vertex3 => ({ x: cx, y: (a.y + b.y) / 2 + out, z: top + rise }),
      front = mid(low[0], low[1], 0),
      back = mid(low[2], low[3], 0);
    put([low[0], low[1], front], stone);
    put([low[2], low[3], back], stone);
    const over = fine > 1 ? 0.28 : 0.12,
      thick = 0.24,
      wide = (low[1].x - low[0].x) / 2,
      drop = (over * rise) / wide;
    for (const s of [-1, 1]) {
      const edge = (y: number, z: number): Vertex3 => ({ x: cx + s * (wide + over), y, z: top - drop + z }),
        ridge = (y: number, z: number): Vertex3 => ({ x: cx, y, z: top + rise + z }),
        [f, b] = [low[0].y - over, low[3].y + over],
        quad = (p: Vertex3[], m: string): void => put(s > 0 ? p : p.reverse(), m);
      quad([edge(f, thick), edge(b, thick), ridge(b, thick), ridge(f, thick)], look.slab);
      quad([edge(f, 0), edge(b, 0), edge(b, thick), edge(f, thick)], look.dressed);
      quad([ridge(f, 0), edge(f, 0), edge(f, thick), ridge(f, thick)], look.dressed);
      quad([edge(b, 0), ridge(b, 0), ridge(b, thick), edge(b, thick)], look.dressed);
      quad([edge(b, 0), edge(f, 0), ridge(f, 0), ridge(b, 0)], look.dressed);
    }
    return;
  }
  if (rise) {
    // Slabs of the same stone, steep or nearly flat, without eaves.
    const low = corner(top),
      long = hx >= hy,
      reach = Math.max(0.15, (long ? hx - hy : hy - hx) + 0.3 * Math.min(hx, hy)),
      a = { x: long ? cx - reach : cx, y: long ? cy : cy - reach, z: top + rise },
      b = { x: long ? cx + reach : cx, y: long ? cy : cy + reach, z: top + rise };
    if (long) {
      put([low[0], low[1], b, a], look.slab);
      put([low[1], low[2], b], look.slab);
      put([low[2], low[3], a, b], look.slab);
      put([low[3], low[0], a], look.slab);
    } else {
      put([low[0], low[1], a], look.slab);
      put([low[1], low[2], b, a], look.slab);
      put([low[2], low[3], b], look.slab);
      put([low[3], low[0], a, b], look.slab);
    }
    return;
  }
  if (!parapet || fine < 2) {
    sink.face(corner(top), look.paving);
    return;
  }
  const rim = corner(top),
    inside = corner(top, 0.42),
    floor = inside.map(p => ({ ...p, z: z1 }));
  for (let i = 0; i < rim.length; i++) {
    const j = (i + 1) % rim.length;
    put([rim[i], rim[j], inside[j], inside[i]], look.dressed);
    put([inside[i], inside[j], floor[j], floor[i]], stone);
  }
  sink.face(floor, look.paving);
}

function stack(sink: ShapeSink, [x, y, z, height, size]: HewnPlan['stacks'][number], look: HewnLook, fine: number): void {
  const ring = (h: number, k: number): Vertex3[] =>
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => ({ x: x + (a * k * size) / 2, y: y + (b * k * size) / 2, z: z + h }));
  loft(sink, ring(-0.1, 1.12), ring(height, 0.86), look.stones[0]);
  if (fine < 2) {
    sink.face(ring(height, 0.86), look.dark);
    return;
  }
  loft(sink, ring(height, 0.86), ring(height, 1), look.dressed);
  loft(sink, ring(height, 1), ring(height + 0.22, 1), look.dressed);
  loft(sink, ring(height + 0.22, 1), ring(height + 0.22, 0.62), look.dressed);
  loft(sink, ring(height + 0.22, 0.62), ring(height - 0.2, 0.62), look.dark);
  sink.face(ring(height - 0.2, 0.62), look.dark);
}

export function hewnHouse(sink: ShapeSink, plan: HewnPlan, look: HewnLook, detail: keyof typeof HEWN_DETAIL): void {
  const { fine } = HEWN_DETAIL[detail];
  plan.masses.forEach((_, i) => mass(sink, plan, i, look, fine));
  for (const s of plan.stacks) {
    sink.stack?.({ x: s[0], y: s[1] });
    stack(sink, s, look, fine);
  }
}
