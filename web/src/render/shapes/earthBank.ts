/**
 * A house inside a long bank of earth: its turf back, the fronts cut in its side, their brow of turf, wing walls,
 * deep round openings and chimneys. Halfling homes first; sod houses and earth-sheltered houses take the same solid.
 * Pure geometry in metres: it reads a plan and writes faces to a sink, in the order of a wall seen from outside.
 */
import type { Point, Vertex3 } from '../../../../rust/bridge/housesContract';
import { loft, type ShapeSink } from './shapeSink';

/** An opening of a front; `at` runs along the front in metres from its left end, seen from the crest. */
export interface BankOpening {
  kind: 'door' | 'window';
  at: number;
  /** Radius of the round part. */
  radius: number;
  /** Height of its centre above the floor. */
  centre: number;
}
export interface BankFront {
  /** Stretch of the crest line it faces, in metres from its first end. */
  from: number;
  to: number;
  side: 1 | -1;
  /** Distance from the crest line to the wall. */
  distance: number;
  openings: BankOpening[];
}
export interface BankPlan {
  /** Crest line on the ground, smoothed by the builder. */
  crest: Point[];
  half: number;
  height: number;
  /** Length over which each end dies into the ground. */
  ends: [number, number];
  fronts: BankFront[];
  /** Chimneys: metres along the crest, metres across it, height over the turf. */
  chimneys: { at: number; across: number; height: number }[];
  seed: number;
}
export interface BankLook {
  turf: string;
  sod: string;
  wall: string;
  trim: string[];
  wing: string;
  door: string;
  doorDark: string;
  glass: string;
  frame: string;
  reveal: string;
  brick: string;
  pot: string;
  iron: string;
}
/** Steps along and across the bank, sides of a round opening, and what is drawn of the small work. */
export const BANK_DETAIL = {
  minimal: { step: 2.8, across: 3, round: 0, joinery: 0 },
  flat: { step: 1.9, across: 4, round: 8, joinery: 0 },
  v2: { step: 1.2, across: 6, round: 12, joinery: 1 },
  crafted: { step: 0.75, across: 8, round: 18, joinery: 2 },
  ultra: { step: 0.5, across: 10, round: 26, joinery: 3 },
} as const;
export type BankDetail = keyof typeof BANK_DETAIL;

const BROW = 0.34,
  LIP = 0.15,
  REVEAL = 0.3,
  WING = 0.3,
  /** How far the middle of a front stands out. */
  BOW = 0.22;

const wave = (seed: number, s: number): number => Math.sin(s * 0.43 + seed * 1.7) * 0.5 + Math.sin(s * 0.97 + seed * 4.1) * 0.3 + Math.sin(s * 0.21 + seed * 2.9) * 0.4;
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Height of the turf across the bank: full at the crest, plump, flat at its foot. */
const shoulder = (u: number): number => 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, u) ** 2);

/** The smoothed crest line, by arc length. */
class Crest {
  private readonly points: Point[] = [];
  private readonly arc: number[] = [0];
  constructor(control: readonly Point[]) {
    const at = (i: number): Point => control[Math.max(0, Math.min(control.length - 1, i))];
    for (let i = 0; i + 1 < control.length; i++)
      for (let k = i ? 1 : 0; k <= 16; k++) {
        const t = k / 16,
          [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        const mix = (p: number, q: number, r: number, s: number): number => 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t * t * t);
        this.points.push({ x: mix(a.x, b.x, c.x, d.x), y: mix(a.y, b.y, c.y, d.y) });
      }
    for (let i = 1; i < this.points.length; i++) this.arc.push(this.arc[i - 1] + Math.hypot(this.points[i].x - this.points[i - 1].x, this.points[i].y - this.points[i - 1].y));
  }
  get length(): number {
    return this.arc[this.arc.length - 1];
  }
  /** Point of the line at `s` and the unit normal to its left. */
  at(s: number): { x: number; y: number; nx: number; ny: number } {
    const { arc, points } = this;
    let i = 1;
    while (i < arc.length - 1 && arc[i] < s) i++;
    const a = points[i - 1],
      b = points[i],
      l = arc[i] - arc[i - 1] || 1,
      t = Math.max(0, Math.min(1, (s - arc[i - 1]) / l));
    const tangent = (j: number): Point => {
      const p = points[Math.max(0, j - 1)],
        q = points[Math.min(points.length - 1, j + 1)],
        n = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      return { x: (q.x - p.x) / n, y: (q.y - p.y) / n };
    };
    const u = tangent(i - 1),
      v = tangent(i),
      tx = u.x + (v.x - u.x) * t,
      ty = u.y + (v.y - u.y) * t,
      n = Math.hypot(tx, ty) || 1;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, nx: -ty / n, ny: tx / n };
  }
}

/** The solid of a bank: everything that stands on it asks it where the turf is. */
export class EarthBank {
  private readonly crest: Crest;
  constructor(readonly plan: BankPlan) {
    this.crest = new Crest(plan.crest);
  }
  get length(): number {
    return this.crest.length;
  }
  private end(s: number): number {
    const [a, b] = this.plan.ends;
    return Math.min(1, Math.max(0, s / a), Math.max(0, (this.length - s) / b));
  }
  half(s: number): number {
    const e = this.end(s);
    return Math.max(0.05, this.plan.half * (1 + 0.1 * wave(this.plan.seed + 3, s)) * Math.sqrt(1 - (1 - e) ** 2));
  }
  private height(s: number): number {
    return this.plan.height * (1 + 0.13 * wave(this.plan.seed, s)) * smooth(this.end(s) ** 0.75);
  }
  /** The turf clears the windows along the whole front in one even line, and lifts once more over the door, like an eyelid. */
  private lift(s: number, side: number, across: number): number {
    let lift = 0;
    for (const f of this.plan.fronts) {
      if (f.side !== side || s < f.from || s > f.to) continue;
      const w = smooth((across - f.distance * 0.2) / (f.distance * 0.8)),
        edge = smooth(Math.min(s - f.from, f.to - s) / 1.1),
        low = this.turf(s, side, f.distance + BROW + BOW),
        clear = (o: BankOpening): number => o.centre + o.radius + 0.36 + LIP;
      const even = Math.max(low, ...f.openings.filter(o => o.kind === 'window').map(clear));
      let top = low + (even - low) * edge;
      for (const o of f.openings) {
        if (o.kind !== 'door') continue;
        const d = Math.abs(s - f.from - o.at) / (o.radius * 2.1 + 0.9);
        if (d < 1) top = Math.max(top, top + (clear(o) + 0.08 - top) * (0.5 + 0.5 * Math.cos(Math.PI * d)));
      }
      lift = Math.max(lift, w * (top - low));
    }
    return lift;
  }
  private turf(s: number, side: number, across: number): number {
    return this.height(s) * shoulder(across / this.half(s)) + 0.05 * wave(this.plan.seed + 7 + side, s * 2.3 + across) * smooth(this.end(s) * 3) * smooth((this.half(s) - across) / 0.8) * smooth(across);
  }
  /** Point of the turf at `s` along and `across` from the crest. */
  surface(s: number, side: number, across: number): Vertex3 {
    const p = this.crest.at(s);
    return { x: p.x + p.nx * side * across, y: p.y + p.ny * side * across, z: Math.max(0, this.turf(s, side, across) + this.lift(s, side, across)) };
  }
  /** Point of a front: `s` along the crest, height, metres out of the wall. */
  wall(f: BankFront, s: number, z: number, out = 0): Vertex3 {
    const p = this.crest.at(s),
      // The wall bows a little: its middle stands out.
      d = f.distance + out + this.bow(f, s);
    return { x: p.x + p.nx * f.side * d, y: p.y + p.ny * f.side * d, z };
  }
  private bow(f: BankFront, s: number): number {
    return BOW * Math.sin((Math.PI * (s - f.from)) / (f.to - f.from));
  }
  /** The room under the turf: from one front to the other, or as far back as one stands upright. */
  room(): Point[] {
    const { fronts } = this.plan,
      // It goes on under the turf as far as the crest clears a head.
      high = (s: number): boolean => s > 0.8 && s < this.length - 0.8 && this.surface(s, 1, 0).z > 2.3;
    let [from, to] = [Math.min(...fronts.map(f => f.from)), Math.max(...fronts.map(f => f.to))];
    while (high(from - 0.4)) from -= 0.4;
    while (high(to + 0.4)) to += 0.4;
    const n = Math.max(2, Math.ceil((to - from) / 1.5));
    const wall = (side: 1 | -1): Point[] =>
      Array.from({ length: n + 1 }, (_, i) => {
        const s = from + ((to - from) * i) / n,
          front = fronts.find(f => f.side === side && s >= f.from - 1e-6 && s <= f.to + 1e-6);
        if (front) return this.wall(front, s, 0);
        let d = this.half(s) * 0.9;
        while (d > 0.8 && this.surface(s, side, d).z < 2.1) d -= 0.1;
        return this.surface(s, side, d);
      }).map(({ x, y }) => ({ x, y }));
    return [...wall(1), ...wall(-1).reverse()];
  }
  /** How far the turf goes over a front, from the crest to the lip of its brow. */
  brow(f: BankFront, s: number): number {
    return Math.min(f.distance + this.bow(f, s) + BROW, this.half(s) * 0.98);
  }
  /** Top of the wall: where the soffit of the brow meets it. */
  eave(f: BankFront, s: number): number {
    return this.surface(s, f.side, this.brow(f, s)).z - LIP * 0.6;
  }
}

/** Faces of a front are wound for the left side of the crest; the other side turns them over. */
const turned = (sink: ShapeSink, side: number) => (points: Vertex3[], material: string) => sink.face(side > 0 ? points : points.reverse(), material);

function turfBack(sink: ShapeSink, bank: EarthBank, look: BankLook, detail: BankDetail): void {
  const { step, across } = BANK_DETAIL[detail];
  for (const side of [1, -1] as const) {
    const fronts = bank.plan.fronts.filter(f => f.side === side).sort((a, b) => a.from - b.from),
      put = turned(sink, side);
    const cuts = [0, ...fronts.flatMap(f => [f.from, f.to]), bank.length];
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [s0, s1] = [cuts[k], cuts[k + 1]];
      if (s1 - s0 < 1e-6) continue;
      const front = k % 2 ? fronts[(k - 1) / 2] : undefined,
        n = Math.max(front ? 2 : 1, Math.ceil((s1 - s0) / step));
      const row = (i: number): Vertex3[] => {
        const s = s0 + ((s1 - s0) * i) / n,
          reach = front ? bank.brow(front, s) : bank.half(s);
        return Array.from({ length: across + 1 }, (_, j) => bank.surface(s, side, (reach * j) / across));
      };
      let a = row(0);
      for (let i = 1; i <= n; i++) {
        const b = row(i);
        for (let j = 0; j < across; j++) put([a[j], a[j + 1], b[j + 1], b[j]], look.turf);
        if (front) {
          const s = (t: number): number => s0 + ((s1 - s0) * t) / n,
            low = (p: Vertex3): Vertex3 => ({ ...p, z: p.z - LIP });
          put([a[across], low(a[across]), low(b[across]), b[across]], look.sod);
          put([low(a[across]), bank.wall(front, s(i - 1), a[across].z - LIP * 0.6), bank.wall(front, s(i), b[across].z - LIP * 0.6), low(b[across])], look.sod);
        }
        a = b;
      }
      // Where a front begins, two rows of turf with different steps meet: each hangs a strip of sod below itself.
      for (const end of [row(0), a])
        for (let j = 0; j < across; j++) {
          const low = (p: Vertex3): Vertex3 => ({ ...p, z: Math.max(-0.1, p.z - 0.7) });
          put([end[j], end[j + 1], low(end[j + 1]), low(end[j])], look.turf);
        }
      if (front) for (const s of [s0, s1]) wingWall(sink, bank, front, s, s === s0 ? -1 : 1, look, across);
    }
  }
}

/** The cut bank beside a front is held by a low wall that follows the slope down to the ground. */
function wingWall(sink: ShapeSink, bank: EarthBank, f: BankFront, s: number, away: number, look: BankLook, n: number): void {
  const foot = bank.half(s),
    start = f.distance - 0.1;
  if (foot - start < 0.3) return;
  const inner = s - away * WING,
    line = (at: number): Vertex3[] =>
      Array.from({ length: n + 1 }, (_, i) => {
        const d = start + ((foot - start) * i) / n,
          p = bank.surface(at, f.side, d),
          top = bank.surface(s, f.side, d).z;
        return { ...p, z: Math.max(0.16, top + 0.05) };
      });
  const a = line(s),
    b = line(inner),
    down = (p: Vertex3): Vertex3 => ({ ...p, z: -0.1 });
  for (let i = 0; i < n; i++) {
    const flip = away * f.side > 0;
    const quad = (p: Vertex3[], m: string): void => sink.face(flip ? p : p.reverse(), m);
    quad([down(b[i]), down(b[i + 1]), b[i + 1], b[i]], look.wing);
    quad([b[i], b[i + 1], a[i + 1], a[i]], look.wing);
    quad([a[i], a[i + 1], down(a[i + 1]), down(a[i])], look.wing);
  }
  const e = (flip: boolean, p: Vertex3[]): void => sink.face(flip ? p : p.reverse(), look.wing);
  e(away * f.side > 0, [down(b[n]), down(a[n]), a[n], b[n]]);
}

/** Outline of an opening in the plane of the wall: a horseshoe for a door, a circle for a window. */
function outline(o: BankOpening, sides: number, k = 1): [number, number][] {
  const r = o.radius * k,
    n = Math.max(sides, 4);
  if (o.kind === 'window') return Array.from({ length: n }, (_, i) => [o.at + Math.cos((i / n) * 2 * Math.PI) * r, o.centre + Math.sin((i / n) * 2 * Math.PI) * r]);
  // The jambs stand a little inside the round, as in a horseshoe.
  const dip = 0.62,
    out: [number, number][] = [[o.at + Math.cos(dip) * r, 0]];
  for (let i = 0; i <= n; i++) {
    const a = -dip + ((Math.PI + 2 * dip) * i) / n;
    out.push([o.at + Math.cos(a) * r, o.centre + Math.sin(a) * r]);
  }
  out.push([o.at - Math.cos(dip) * r, 0]);
  return out;
}

function frontWall(sink: ShapeSink, bank: EarthBank, f: BankFront, look: BankLook, detail: BankDetail): void {
  const { step, round, joinery } = BANK_DETAIL[detail],
    put = turned(sink, f.side),
    at = (u: number, z: number, out = 0): Vertex3 => bank.wall(f, f.from + u, z, out),
    top = (u: number): number => bank.eave(f, f.from + u),
    width = f.to - f.from;
  const plain = (a: number, b: number): void => {
    const n = Math.max(1, Math.ceil((b - a) / step));
    for (let i = 0; i < n; i++) {
      const u = a + ((b - a) * i) / n,
        v = a + ((b - a) * (i + 1)) / n;
      put([at(u, -0.1), at(u, top(u)), at(v, top(v)), at(v, -0.1)], look.wall);
    }
  };
  const openings = [...f.openings].sort((a, b) => a.at - b.at);
  if (!round) {
    plain(0, width);
    for (const o of openings) {
      const r = o.radius,
        z = o.kind === 'door' ? 0 : o.centre - r * 0.8;
      put([at(o.at - r * 0.85, z, 0.05), at(o.at - r * 0.85, o.centre + r * 0.8, 0.05), at(o.at + r * 0.85, o.centre + r * 0.8, 0.05), at(o.at + r * 0.85, z, 0.05)], o.kind === 'door' ? look.door : look.glass);
    }
    return;
  }
  let done = 0;
  for (const o of openings) {
    const a = Math.max(done, o.at - o.radius - 0.3),
      b = Math.min(width, o.at + o.radius + 0.3);
    if (a - done > 1e-6) plain(done, a);
    panel(put, o, a, b, at, top, look, round);
    done = b;
    {
      const half = o.kind === 'door' ? Math.cos(0.62) * o.radius : o.radius,
        foot = o.kind === 'door' ? 0 : o.centre - o.radius;
      sink.opening?.(o.kind, at(o.at - half, foot), at(o.at + half, foot), o.centre + o.radius);
    }
    if (o.kind === 'door') doorLeaf(put, o, at, look, round, joinery);
    else windowLight(put, o, at, look, round, joinery);
    surround(put, o, at, look, round, joinery);
  }
  if (width - done > 1e-6) plain(done, width);
}

type Put = (points: Vertex3[], material: string) => void;
type OnWall = (u: number, z: number, out?: number) => Vertex3;

/** The piece of wall round an opening, with the deep reveal of the earth behind it. */
function panel(put: Put, o: BankOpening, a: number, b: number, at: OnWall, top: (u: number) => number, look: BankLook, sides: number): void {
  const inner = outline(o, sides),
    closed = o.kind === 'window',
    cz = o.kind === 'door' ? 0.001 : o.centre;
  const reach = ([u, z]: [number, number]): [number, number] => {
    const du = u - o.at,
      dz = Math.max(z - cz, closed ? -Infinity : 0),
      h = top(o.at) - cz;
    const k = Math.min(du > 1e-9 ? (b - o.at) / du : du < -1e-9 ? (a - o.at) / du : Infinity, dz > 1e-9 ? h / dz : dz < -1e-9 ? -(cz + 0.1) / dz : Infinity),
      v = o.at + du * k,
      w = cz + dz * k;
    return [v, dz > 0 && Math.abs(w - cz - h) < 1e-6 ? top(v) : w];
  };
  const outer = inner.map(reach),
    n = inner.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n,
      ring: [number, number][] = [inner[i], outer[i]];
    // A corner of the panel between two rays takes its own point, or the wall would be cut there.
    for (const [cu, side] of [
      [b, 1],
      [a, -1],
    ] as const)
      for (const z of [top(cu), -0.1]) {
        const onSide = (p: [number, number]): boolean => Math.abs(p[0] - cu) < 1e-6,
          onEdge = (p: [number, number]): boolean => Math.abs(p[1] - (z < 0 ? z : top(p[0]))) < 1e-6;
        if (((onSide(outer[i]) && onEdge(outer[j])) || (onEdge(outer[i]) && onSide(outer[j]))) && side) ring.push([cu, z]);
      }
    ring.push(outer[j], inner[j]);
    put(ring.map(([u, z]) => at(u, z)).reverse(), look.wall);
    put([at(...inner[i]), at(...inner[j]), at(inner[j][0], inner[j][1], -REVEAL), at(inner[i][0], inner[i][1], -REVEAL)].reverse(), look.reveal);
  }
  if (!closed) put([at(inner[0][0], 0, 0.3), at(inner[0][0], 0.02, -REVEAL), at(inner[n - 1][0], 0.02, -REVEAL), at(inner[n - 1][0], 0, 0.3)], look.trim[2]);
}

/** Stones set on edge round the opening, almost in the plane of the wall: the round shape speaks, not its frame. */
function surround(put: Put, o: BankOpening, at: OnWall, look: BankLook, sides: number, joinery: number): void {
  const wide = 0.075,
    a = outline(o, sides),
    b = outline(o, sides, (o.radius + wide) / o.radius),
    closed = o.kind === 'window',
    n = a.length,
    from = closed ? 0 : 1,
    to = closed ? n : n - 2;
  for (let i = from; i < to; i++) {
    const j = (i + 1) % n,
      tone = look.trim[(i * 7 + (i >> 1)) % look.trim.length],
      out = 0.018;
    put([at(a[i][0], a[i][1], out), at(a[j][0], a[j][1], out), at(b[j][0], b[j][1], out), at(b[i][0], b[i][1], out)], tone);
    if (joinery) {
      put([at(b[i][0], b[i][1], out), at(b[j][0], b[j][1], out), at(b[j][0], b[j][1]), at(b[i][0], b[i][1])], tone);
      put([at(a[j][0], a[j][1], out), at(a[i][0], a[i][1], out), at(a[i][0], a[i][1], 0), at(a[j][0], a[j][1], 0)], tone);
    }
  }
  if (closed) return;
  // A narrow dressed jamb carries the round.
  for (const s of [1, -1]) {
    const [u] = a[s > 0 ? 0 : n - 1],
      z = a[1][1],
      l = Math.min(u, u + s * 0.11),
      r = Math.max(u, u + s * 0.11);
    put([at(l, -0.05, 0.022), at(l, z, 0.022), at(r, z, 0.022), at(r, -0.05, 0.022)], look.trim[2]);
    put([at(l, z, 0.022), at(l, z), at(r, z), at(r, z, 0.022)], look.trim[2]);
    put([at(r, -0.05, 0.022), at(r, z, 0.022), at(r, z), at(r, -0.05)], look.trim[2]);
    put([at(l, -0.05), at(l, z), at(l, z, 0.022), at(l, -0.05, 0.022)], look.trim[2]);
  }
}

/** Chord of an opening at `u`: the heights between which a board of its leaf runs. */
function chord(o: BankOpening, du: number, k: number): [number, number] {
  const r = o.radius * k,
    h = Math.sqrt(Math.max(0, r * r - du * du));
  return [o.kind === 'door' ? 0.03 : o.centre - h, o.centre + h];
}

function doorLeaf(put: Put, o: BankOpening, at: OnWall, look: BankLook, sides: number, joinery: number): void {
  const back = -0.17,
    half = o.radius * Math.cos(0.3),
    n = joinery > 1 ? 7 : 3;
  for (let i = 0; i < n; i++) {
    const u0 = -half + (2 * half * i) / n,
      u1 = -half + (2 * half * (i + 1)) / n,
      gap = joinery > 1 ? 0.008 : 0,
      m = (u0 + u1) / 2,
      tone = i % 2 && joinery > 1 ? look.doorDark : look.door;
    const ring: [number, number][] = [
      [u0 + gap, 0.03],
      [u0 + gap, chord(o, u0, 1)[1]],
      [m, chord(o, m, 1)[1]],
      [u1 - gap, chord(o, u1, 1)[1]],
      [u1 - gap, 0.03],
    ];
    put(
      ring.map(([u, z]) => at(o.at + u, z, back)),
      tone,
    );
  }
  const dark = outline(o, sides);
  put(dark.map(([u, z]) => at(u, z, back - 0.02)).reverse(), look.iron);
  if (joinery < 1) return;
  // A small ring in the middle of the door; two straps hold the boards.
  boss(put, o.at, o.centre * 0.96, 0.035, back, 0.045, at, look.iron);
  if (joinery < 2) return;
  for (const z of [o.centre - o.radius * 0.5, o.centre + o.radius * 0.5]) {
    const w = Math.sqrt(Math.max(0, o.radius ** 2 - (z - o.centre) ** 2)) * 0.96;
    strip(put, o.at - w, o.at + w * 0.45, z - 0.02, z + 0.02, back + 0.012, at, look.iron);
  }
}

function strip(put: Put, a: number, b: number, z0: number, z1: number, out: number, at: OnWall, material: string, back = out - 0.03): void {
  put([at(a, z0, out), at(a, z1, out), at(b, z1, out), at(b, z0, out)], material);
  put([at(a, z1, out), at(a, z1, back), at(b, z1, back), at(b, z1, out)], material);
  put([at(b, z0, out), at(b, z1, out), at(b, z1, back), at(b, z0, back)], material);
  put([at(a, z0, back), at(a, z1, back), at(a, z1, out), at(a, z0, out)], material);
  put([at(a, z0, back), at(a, z0, out), at(b, z0, out), at(b, z0, back)], material);
}

function boss(put: Put, u: number, z: number, r: number, back: number, out: number, at: OnWall, material: string): void {
  const n = 6,
    p = (i: number): [number, number] => [u + Math.cos((i / n) * 2 * Math.PI) * r, z + Math.sin((i / n) * 2 * Math.PI) * r];
  for (let i = 0; i < n; i++) {
    const a = p(i),
      b = p(i + 1);
    put([at(b[0], b[1], back), at(a[0], a[1], back), at(u, z, back + out)], material);
  }
}

function windowLight(put: Put, o: BankOpening, at: OnWall, look: BankLook, sides: number, joinery: number): void {
  const back = -0.16,
    pane = outline(o, sides, 0.97);
  put(pane.map(([u, z]) => at(u, z, back)).reverse(), look.glass);
  if (joinery < 1) return;
  const ring = outline(o, sides),
    inside = outline(o, sides, 1 - 0.05 / o.radius),
    n = ring.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    put([at(...inside[i], back + 0.05), at(...inside[j], back + 0.05), at(...ring[j], back + 0.05), at(...ring[i], back + 0.05)], look.frame);
    put([at(...inside[j], back + 0.05), at(...inside[i], back + 0.05), at(...inside[i], back), at(...inside[j], back)], look.frame);
  }
  const r = o.radius * 0.97,
    bars = joinery > 1 && o.radius > 0.42 ? [-0.36, 0.36] : [0];
  for (const k of bars) {
    const h = Math.sqrt(r * r - (k * r) ** 2);
    strip(put, o.at + k * r - 0.014, o.at + k * r + 0.014, o.centre - h, o.centre + h, back + 0.04, at, look.frame);
    strip(put, o.at - h, o.at + h, o.centre + k * r - 0.014, o.centre + k * r + 0.014, back + 0.036, at, look.frame);
  }
  // A sill stone throws the rain off the wall.
  strip(put, o.at - r * 0.6, o.at + r * 0.6, o.centre - o.radius - 0.13, o.centre - o.radius - 0.075, 0.07, at, look.trim[2], 0);
}

function chimney(sink: ShapeSink, bank: EarthBank, c: BankPlan['chimneys'][number], look: BankLook, joinery: number): void {
  const foot = bank.surface(c.at, c.across < 0 ? -1 : 1, Math.abs(c.across)),
    ahead = bank.surface(c.at + 0.2, c.across < 0 ? -1 : 1, Math.abs(c.across)),
    l = Math.hypot(ahead.x - foot.x, ahead.y - foot.y) || 1,
    [ux, uy] = [(ahead.x - foot.x) / l, (ahead.y - foot.y) / l];
  sink.stack?.(foot);
  const ring = (w: number, d: number, z: number): Vertex3[] =>
    [
      [-w, -d],
      [w, -d],
      [w, d],
      [-w, d],
    ].map(([a, b]) => ({ x: foot.x + ux * a - uy * b, y: foot.y + uy * a + ux * b, z: foot.z + z }));
  const h = c.height,
    body = [ring(0.36, 0.29, -0.7), ring(0.35, 0.28, h * 0.3), ring(0.26, 0.22, h * 0.42), ring(0.25, 0.21, h)];
  for (let i = 1; i < body.length; i++) loft(sink, body[i - 1], body[i], look.brick);
  const lip = ring(0.31, 0.27, h),
    cap = ring(0.31, 0.27, h + 0.11);
  sink.face([...lip].reverse(), look.trim[2]);
  loft(sink, lip, cap, look.trim[2]);
  sink.face(cap, look.trim[2]);
  if (!joinery) return;
  const n = joinery > 1 ? 10 : 6,
    pot = (r: number, z: number): Vertex3[] => Array.from({ length: n }, (_, i) => ({ x: foot.x + Math.cos((i / n) * 2 * Math.PI) * r, y: foot.y + Math.sin((i / n) * 2 * Math.PI) * r, z: foot.z + h + z }));
  const pots = [pot(0.15, 0.11), pot(0.12, 0.36), pot(0.15, 0.42)];
  loft(sink, pots[0], pots[1], look.pot);
  loft(sink, pots[1], pots[2], look.pot);
  sink.face(pot(0.12, 0.41), look.iron);
}

export function earthBank(sink: ShapeSink, plan: BankPlan, look: BankLook, detail: BankDetail): EarthBank {
  const bank = new EarthBank(plan);
  turfBack(sink, bank, look, detail);
  for (const f of plan.fronts) frontWall(sink, bank, f, look, detail);
  if (sink.room && plan.fronts.length) sink.room(bank.room(), 0, 2.4);
  for (const c of plan.chimneys) chimney(sink, bank, c, look, BANK_DETAIL[detail].joinery);
  return bank;
}
