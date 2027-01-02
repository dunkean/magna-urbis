/**
 * Walls of the modern and future towns, storey by storey: a letter says what each storey of a wall is made of, and a
 * cell of that kind fills every bay. Shadow does most of the work: openings are real recesses.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { block, loft, type ShapeSink } from './shapeSink';

export interface ModernLook {
  /** Walls, by the tone of a part. */
  walls: string[];
  /** Bare frame round an infill, and the infill. */
  frame: string;
  infill: string[];
  base: string;
  roof: string;
  /** Roofs that slope or bend. */
  cover: string;
  glass: string;
  lit: string;
  dark: string;
  /** Doors, back walls of galleries and balconies. */
  panel: string[];
  metal: string;
  sheet: string[];
  plants: string[];
  wood: string;
  signs: string[];
}
export const MODERN_DETAIL = { minimal: { cells: 0, joinery: 0 }, flat: { cells: 1, joinery: 0 }, v2: { cells: 2, joinery: 0 }, crafted: { cells: 2, joinery: 1 }, ultra: { cells: 2, joinery: 2 } } as const;
export type ModernDetail = (typeof MODERN_DETAIL)[keyof typeof MODERN_DETAIL];

export const draw = (seed: number, i: number, j = 0): number => {
  const x = Math.sin(seed * 12.9898 + i * 78.233 + j * 37.719) * 43758.5453;
  return x - Math.floor(x);
};
export const pick = <T>(list: readonly T[], k: number): T => list[Math.min(list.length - 1, Math.floor(k * list.length))];

/** A wall from a to b, its outside to the right of the way. */
export class Wall {
  readonly length: number;
  readonly angle: number;
  private readonly ux: number;
  private readonly uy: number;
  constructor(
    readonly sink: ShapeSink,
    private readonly a: readonly [number, number],
    b: readonly [number, number],
  ) {
    this.length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.ux = (b[0] - a[0]) / this.length;
    this.uy = (b[1] - a[1]) / this.length;
    this.angle = Math.atan2(this.uy, this.ux);
  }
  at(u: number, z: number, out = 0): Vertex3 {
    return { x: this.a[0] + this.ux * u + this.uy * out, y: this.a[1] + this.uy * u - this.ux * out, z };
  }
  quad(u0: number, u1: number, z0: number, z1: number, out: number, material: string): void {
    if (u1 - u0 > 1e-3 && z1 - z0 > 1e-3) this.sink.face([this.at(u0, z0, out), this.at(u1, z0, out), this.at(u1, z1, out), this.at(u0, z1, out)], material);
  }
  /** A box standing out from the wall, from `out0` to `out1`. */
  box(u0: number, u1: number, z0: number, z1: number, out0: number, out1: number, material: string): void {
    const p = this.at((u0 + u1) / 2, z0, (out0 + out1) / 2);
    block(this.sink, p.x, p.y, z0, u1 - u0, out1 - out0, z1 - z0, this.angle, material);
  }
  /** A bar drawn across two corners of the wall. */
  strip(u0: number, za: number, u1: number, zb: number, size: number, out: number, material: string): void {
    this.sink.face([this.at(u0, za - size / 2, out), this.at(u1, zb - size / 2, out), this.at(u1, zb + size / 2, out), this.at(u0, za + size / 2, out)], material);
  }
  reveal(u0: number, u1: number, z0: number, z1: number, deep: number, material: string, back: string | null): void {
    const ring = (out: number): Vertex3[] => [this.at(u0, z0, out), this.at(u1, z0, out), this.at(u1, z1, out), this.at(u0, z1, out)];
    loft(this.sink, ring(0), ring(-deep), material);
    if (back) this.sink.face(ring(-deep), back);
  }
}

/** Share of the bay left at each side, height of the sill, gap under the next floor, depth. */
const OPENINGS: Record<string, [side: number, sill: number, over: number, deep: number]> = {
  w: [0.11, 0.85, 0.36, 0.45],
  n: [0.27, 0.9, 0.55, 0.22],
  b: [0.05, 0.95, 0.32, 1.35],
  i: [0.38, 0, 0, 0.7],
  g: [0.015, 0.14, 0.14, 0.08],
  f: [0.045, 0, 0.3, 0.1],
  s: [0.04, 0.3, 0.3, 0.35],
  t: [0.02, 0.06, 0.3, 0.9],
  p: [0.05, 0.04, 0.55, 0.4],
  c: [0.14, 0.9, 0.45, 0.2],
  r: [0.05, 0.02, 0.25, 2.4],
  h: [0.13, 0.85, 0.5, 0.35],
  m: [0.13, 0.85, 0.5, 0.35],
};

export interface Storeys {
  from: [number, number];
  to: [number, number];
  z: number;
  storey: number;
  /** A letter for each storey, the lowest first. */
  rows: string;
  bay: number;
  wall: string;
  seed: number;
  /** Wall left at each end of the storey, where a mass was broken: height of what stands over each bay, in storeys. */
  skyline?: (share: number) => number;
}

/** What one bay of a storey is. R is a ruin: whole, boarded, holed or gone. */
function cellOf(letter: string, floor: number, bay: number, bays: number, s: Storeys): string {
  if (s.skyline && floor >= s.skyline((bay + 0.5) / bays)) return '_';
  const k = draw(s.seed, floor * 31 + bay, 3);
  if (letter === 'R') return k < 0.34 ? 'h' : k < 0.58 ? 'm' : k < 0.7 ? 'r' : k < 0.8 ? 'x' : 'h';
  // One way in: a door in the middle, or one to each stair of a long slab.
  const middle = bay === bays >> 1;
  if (letter === 'e') return middle ? 'd' : 'n';
  if (letter === 'D') return middle ? 'd' : 'w';
  if (letter === 'G') return middle ? 'd' : 'g';
  if (letter === 'E') return middle ? 'd' : 'f';
  if (letter === 'X') return bay % 5 === 2 ? 'd' : 'x';
  // A frame never finished: walls where somebody bought bricks.
  if (letter === 'Q') return k < 0.4 ? 'r' : k < 0.62 ? 'x' : k < 0.8 ? 'h' : k < 0.9 ? 'm' : 'n';
  if (letter === 'B') return bay % 4 === 3 ? 'b' : 'w';
  // Kowloon: no two bays alike.
  if (letter === 'K') return k < 0.5 ? 'c' : k < 0.72 ? 'w' : k < 0.82 ? 'n' : k < 0.93 ? 'b' : 'x';
  return letter;
}

export function storeys(sink: ShapeSink, s: Storeys, look: ModernLook, detail: ModernDetail): void {
  const wall = new Wall(sink, s.from, s.to),
    bays = Math.max(1, Math.round(wall.length / s.bay)),
    w = wall.length / bays,
    h = s.storey;
  for (let i = 0; i < s.rows.length; i++) {
    const z = s.z + h * i,
      // Forty metres up nobody sees a window bar.
      d = z > 40 && detail.joinery ? { ...detail, joinery: 0 as const } : detail,
      cells = Array.from({ length: bays }, (_, j) => cellOf(s.rows[i], i, j, bays, s));
    for (let j = 0; j < bays;) {
      let end = j + 1;
      while (end < bays && cells[end] === cells[j]) end++;
      const kind = cells[j],
        [u0, u1] = [w * j, w * end];
      if (kind === 'x') wall.quad(u0, u1, z, z + h, 0, s.wall);
      else if (kind === 'k') gallery(sink, wall, u0, u1, z, h, w, s, i, look, d);
      else if (kind === 'd') for (let q = j; q < end; q++) doorstep(wall, w * q, w, z, h, s, q, look, d);
      else if (OPENINGS[kind]) openings(sink, wall, kind, u0, end - j, w, z, h, s, i * 53 + j, look, d);
      j = end;
    }
  }
}

/** How deep a gallery is. */
export const GALLERY = 1.7;
/** The street in the air: an open gallery along the whole front. */
function gallery(sink: ShapeSink, wall: Wall, u0: number, u1: number, z: number, h: number, w: number, s: Storeys, floor: number, look: ModernLook, d: ModernDetail): void {
  wall.quad(u0, u1, z, z + 1.1, 0, s.wall);
  wall.quad(u0, u1, z + h - 0.28, z + h, 0, s.wall);
  if (!d.cells) return wall.quad(u0, u1, z + 1.1, z + h - 0.28, -0.05, look.dark);
  wall.reveal(u0, u1, z + 1.1, z + h - 0.28, 1.7, s.wall, look.panel[0]);
  if (d.cells < 2) return;
  for (let k = 0; w * (k + 0.5) < u1 - u0; k++) {
    const c = u0 + w * (k + 0.5) + 0.5 * (draw(s.seed, k, floor) - 0.5);
    sink.opening?.('door', wall.at(c - 0.45, z, -GALLERY), wall.at(c + 0.45, z, -GALLERY), z + 2.1);
    sink.opening?.('window', wall.at(c + 0.75, z + 1, -GALLERY), wall.at(c + 1.4, z + 1, -GALLERY), z + 2.1);
    wall.quad(c - 0.45, c + 0.45, z + 0.02, z + 2.1, -1.66, pick(look.panel.slice(1), draw(s.seed, k, floor + 50)));
    if (d.joinery) wall.quad(c + 0.75, c + 1.4, z + 1, z + 2.1, -1.66, draw(s.seed, k, floor + 70) > 0.9 ? look.lit : look.glass);
    if (d.joinery > 1 && k % 3 === 1) wall.box(u0 + w * k - 0.14, u0 + w * k + 0.14, z, z + h - 0.2, -1.7, -0.02, s.wall);
  }
}

/** A home at the level of its garden: a door, a step, a window. */
function doorstep(wall: Wall, u: number, w: number, z: number, h: number, s: Storeys, j: number, look: ModernLook, d: ModernDetail): void {
  const turn = draw(s.seed, j, 9) < 0.5,
    at = (k: number): number => u + w * (turn ? 1 - k : k),
    span = (a: number, b: number): [number, number] => [Math.min(at(a), at(b)), Math.max(at(a), at(b))],
    door = span(0.1, 0.1 + Math.min(0.32, 1 / w)),
    pane = span(0.52, 0.92),
    top = z + Math.min(2.15, h - 0.3);
  wall.quad(u, u + w, top, z + h, 0, s.wall);
  const [first, second] = turn ? [pane, door] : [door, pane];
  wall.quad(u, first[0], z, top, 0, s.wall);
  wall.quad(first[1], second[0], z, top, 0, s.wall);
  wall.quad(second[1], u + w, z, top, 0, s.wall);
  wall.quad(pane[0], pane[1], z, z + 0.85, 0, s.wall);
  wall.sink.opening?.('door', wall.at(door[0], z), wall.at(door[1], z), top);
  wall.sink.opening?.('window', wall.at(pane[0], z + 0.85), wall.at(pane[1], z + 0.85), top);
  if (!d.cells) return (wall.quad(...door, z, top, -0.02, look.panel[0]), wall.quad(...pane, z + 0.85, top, -0.02, look.glass));
  wall.reveal(...door, z, top, 0.18, s.wall, pick(look.panel, draw(s.seed, j, 13)));
  wall.reveal(...pane, z + 0.85, top, 0.18, s.wall, look.glass);
  if (!d.joinery) return;
  wall.box(door[0] - 0.15, door[1] + 0.15, z, z + 0.16, 0, 0.5, look.base);
  wall.box(door[0] - 0.2, door[1] + 0.2, top + 0.05, top + 0.17, 0, 0.85, look.frame);
  bars(wall, pane[0], pane[1], z + 0.85, top, -0.15, 2, 1, look.frame, d);
}

/** Bars of a window: `n` lights across and `m` up. */
function bars(wall: Wall, u0: number, u1: number, z0: number, z1: number, out: number, n: number, m: number, material: string, d: ModernDetail, size = 0.06): void {
  if (!d.joinery) return;
  for (let k = d.joinery > 1 ? 0 : 1; k <= (d.joinery > 1 ? n : n - 1); k++) {
    const u = u0 + ((u1 - u0) * k) / n;
    wall.quad(Math.max(u0, u - size / 2), Math.min(u1, u + size / 2), z0, z1, out, material);
  }
  if (d.joinery > 1)
    for (let k = 0; k <= m; k++) {
      const z = z0 + ((z1 - z0) * k) / m;
      wall.quad(u0, u1, Math.max(z0, z - size / 2), Math.min(z1, z + size / 2), out + 0.005, material);
    }
}

function openings(sink: ShapeSink, wall: Wall, kind: string, from: number, count: number, w: number, z: number, h: number, s: Storeys, id: number, look: ModernLook, d: ModernDetail): void {
  const [side, sill, over, deep] = OPENINGS[kind],
    [z0, z1, e] = [z + sill, z + h - over, w * side],
    skin = kind === 'f' || kind === 'r' ? look.frame : s.wall,
    to = from + count * w;
  wall.quad(from, to, z, z0, 0, skin);
  wall.quad(from, to, z1, z + h, 0, skin);
  if (!d.cells) return wall.quad(from, to, z0, z1, -0.03, kind === 'f' ? look.infill[0] : kind === 'r' ? look.dark : look.glass);
  for (let k = 0; k <= count; k++) wall.quad(from + w * k - (k ? e : 0), from + w * k + (k < count ? e : 0), z0, z1, 0, skin);
  for (let k = 0; k < count; k++) {
    const u0 = from + w * k + e,
      u1 = from + w * (k + 1) - e,
      home = draw(s.seed, id + k, 7),
      pane = home > 0.94 ? look.lit : look.glass,
      wide = u1 - u0,
      foot = kind === 'f' ? z0 + Math.min(1, h * 0.32) : z0;
    sink.opening?.(kind === 'r' ? 'open' : 'window', wall.at(u0, foot), wall.at(u1, foot), z1);
    if (kind === 'f') {
      // Brick up to the sill, steel window above, both within the frame.
      const rest = z0 + Math.min(1, h * 0.32);
      if (d.joinery) wall.reveal(u0, u1, z0, z1, deep, look.frame, null);
      wall.quad(u0, u1, z0, rest, -deep, pick(look.infill, draw(s.seed, k, id)));
      wall.quad(u0, u1, rest, z1, -deep - 0.02, pane);
      bars(wall, u0, u1, rest, z1, -deep, Math.max(2, Math.round(wide / 1)), 3, look.metal, d, 0.07);
      continue;
    }
    wall.reveal(u0, u1, z0, z1, deep, kind === 'r' ? look.dark : s.wall, d.cells > 1 && 'bt'.includes(kind) ? look.panel[0] : 'rp'.includes(kind) ? look.dark : pane);
    if (d.cells < 2) continue;
    const back = -deep + 0.03;
    if (kind === 'w' || kind === 'c') {
      const split = home < 0.5 ? 0.36 : 0.64;
      if (d.joinery) bars(wall, u0, u1, z0, z1, back, 1, 1, look.metal, d);
      if (d.joinery) wall.quad(u0 + wide * split - 0.035, u0 + wide * split + 0.035, z0, z1, back, look.metal);
      // A deep sill throws its line of shadow.
      if (d.joinery > 1 && kind === 'w') wall.box(u0, u1, z0 - 0.1, z0, 0, 0.13, look.base);
    } else if (kind === 'n') bars(wall, u0, u1, z0, z1, back, 2, 2, look.panel[0], d);
    else if (kind === 'g') bars(wall, u0, u1, z0, z1, back, Math.max(1, Math.round(wide / 1.5)), 2, look.metal, d, 0.05);
    else if (kind === 'b') {
      const m = u0 + wide * (home < 0.5 ? 0.4 : 0.6);
      wall.quad(u0 + 0.06, m - 0.05, z0, z1 - 0.1, back, pane);
      wall.quad(m + 0.05, u1 - 0.06, z0, z1 - 0.1, back, look.glass);
      if (d.joinery && home < 0.4) tuft(sink, wall.at(u0 + wide * (0.3 + home), z0 - 0.15, -0.3), 0.35 + 0.5 * home, pick(look.plants, home * 2.5), d);
      if (d.joinery > 1 && home > 0.7) wall.quad(u0 + wide * 0.2, u0 + wide * 0.6, z0 - 0.5, z0 + 0.25, 0.03, pick(look.signs, home * 3 - 2));
    } else if (kind === 't') {
      wall.quad(u0 + 0.05, u1 - 0.05, z0 + 0.05, z1 - 0.05, back, pane);
      bars(wall, u0 + 0.05, u1 - 0.05, z0 + 0.05, z1 - 0.05, back + 0.02, Math.max(2, Math.round(wide / 1.5)), 1, look.metal, d, 0.07);
    } else if (kind === 's') {
      // Boards against the high sun.
      bars(wall, u0, u1, z0, z1, back, Math.max(2, Math.round(wide / 1.2)), 1, look.wood, d, 0.08);
      if (d.joinery) for (let q = 0; q < 3; q++) wall.box(u0, u1, z1 - 0.1 - q * 0.22, z1 - 0.06 - q * 0.22, -0.1, 0.35, look.wood);
    } else if (kind === 'h') {
      // Frames long gone; here and there one bar holds.
      wall.quad(u0, u1, z0, z1, back, look.dark);
      if (d.joinery && home < 0.35) wall.strip(u0, z0 + 0.2, u1, z0 + 0.5 + home, 0.07, back + 0.1, look.metal);
    } else if (kind === 'm') {
      wall.quad(u0, u1, z0, z1, back, look.dark);
      if (home < 0.4) wall.quad(u0 - 0.15, u1 + 0.1, z0 - 0.12, z1 + 0.05, 0.03, pick(look.sheet, home * 2.4));
      else for (let q = 0; q < (d.joinery ? 4 : 2); q++) wall.strip(u0 - 0.15, z0 + 0.18 + q * 0.34, u1 + 0.15, z0 + 0.18 + q * 0.34 + 0.24 * (draw(s.seed, q, id + k) - 0.5), 0.24, 0.03 + q * 0.01, look.wood);
    } else if (kind === 'p') {
      if (home < 0.3) wall.quad(u0, u1, z0, z1, -0.12, look.sheet[0]);
      else {
        wall.quad(u0 + 0.05, u1 - 0.05, z0 + 0.55, z1 - 0.1, back, home > 0.6 ? look.lit : look.glass);
        wall.quad(u0 + 0.05, u1 - 0.05, z0, z0 + 0.5, back, look.panel[0]);
        // Goods against the glass, and the bars that hold it.
        if (d.joinery > 1)
          for (let q = 0; q < 6; q++) {
            const g = u0 + 0.15 + (wide - 0.7) * draw(s.seed, q, id + k);
            wall.quad(g, g + 0.25 + 0.5 * draw(s.seed, q, id + k + 9), z0 + 0.55, z0 + 0.8 + 0.8 * draw(s.seed, q, id + k + 19), back + 0.01, pick([...look.panel, look.dark], draw(s.seed, q, id + 29)));
          }
        bars(wall, u0 + 0.05, u1 - 0.05, z0 + 0.55, z1 - 0.1, back + 0.02, Math.max(2, Math.round(wide / 1.3)), 1, look.metal, d);
      }
      if (!d.joinery) continue;
      wall.box(u0, u1, z1 + 0.06, z1 + 0.46, 0.01, 0.12, pick(look.signs, draw(s.seed, id, k)));
      if (home > 0.25) sink.face([wall.at(u0, z1 - 0.25, 1.1), wall.at(u1, z1 - 0.25, 1.1), wall.at(u1, z1 + 0.05, 0.02), wall.at(u0, z1 + 0.05, 0.02)], pick(look.sheet, draw(s.seed, k, id + 5)));
    }
    if (kind === 'c' && d.joinery) cage(wall, u0 - 0.1, u1 + 0.1, z0 - 0.35, z1, s.seed + id + k, look, d);
  }
}

/** A balcony caged by its tenant, full of what the room cannot hold. */
function cage(wall: Wall, u0: number, u1: number, z0: number, z1: number, seed: number, look: ModernLook, d: ModernDetail): void {
  const out = 0.5 + 0.3 * draw(seed, 1),
    iron = pick(look.sheet, draw(seed, 2));
  wall.box(u0, u1, z0 - 0.06, z0, 0, out, iron);
  wall.box(u0, u1, z1, z1 + 0.05, 0, out + 0.12, iron);
  if (draw(seed, 3) < 0.3) wall.box(u0, u1, z0, z0 + 0.75, 0, out - 0.02, pick(look.sheet, draw(seed, 4)));
  else if (d.joinery > 1) wall.box(u0 + 0.1, u0 + 0.1 + (u1 - u0) * 0.45, z0, z0 + 0.3 + 0.5 * draw(seed, 5), 0, out - 0.15, pick([...look.panel, ...look.signs], draw(seed, 6)));
  const n = d.joinery > 1 ? 6 : 3;
  for (let k = 0; k <= n; k++) {
    const u = u0 + ((u1 - u0) * k) / n;
    wall.quad(u - 0.02, u + 0.02, z0, z1, out, look.metal);
  }
  wall.quad(u0, u1, z0 + 0.85, z0 + 0.9, out + 0.005, look.metal);
}

/** A bush: a low dome of uneven leaves. */
export function tuft(sink: ShapeSink, at: Vertex3, size: number, material: string, d: ModernDetail): void {
  const n = d.joinery > 1 ? 7 : 5,
    seed = at.x * 3.1 + at.y * 1.7 + at.z,
    ring = (r: number, z: number, j: number): Vertex3[] =>
      Array.from({ length: n }, (_, i) => {
        const a = ((i + j * 0.5) / n) * 2 * Math.PI,
          k = size * r * (0.75 + 0.5 * draw(seed, i, j));
        return { x: at.x + Math.cos(a) * k, y: at.y + Math.sin(a) * k, z: at.z + size * z * (0.85 + 0.3 * draw(seed, i, j + 9)) };
      }),
    [low, mid, high] = [ring(0.8, 0, 0), ring(1, 0.55, 0), ring(0.5, 1.15, 0)];
  loft(sink, low, mid, material);
  loft(sink, mid, high, material);
  sink.face(high, material);
}
