/**
 * Buildings of the modern and future towns: masses laid over and beside each other, each a ring of walls told storey by
 * storey (modernCells.ts), a roof, and the gear its people added. The engine draws the plan
 * (rust/crates/core/src/urban/forms/shapes/block.rs); this builds its solid.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { draw, GALLERY, MODERN_DETAIL, pick, storeys, tuft, Wall, type ModernDetail, type ModernLook } from './modernCells';
import { rod } from './shell';
import { block, loft, type ShapeSink } from './shapeSink';

export type ModernRoof = 'none' | 'flat' | 'garden' | 'solar' | 'huts' | 'broken' | 'gable' | 'slant' | 'vee' | 'vault' | 'fold';
export interface ModernPart {
  /** Corners counter-clockwise, the first side on the street. */
  ring: [number, number][];
  z: number;
  storey: number;
  /** A letter for each storey of each side, the lowest first (modernCells.ts). */
  sides: string[];
  bay: number;
  tone: number;
  top: ModernRoof;
  /** What a sloping roof rises, and how far it passes the walls. */
  rise: number;
  over: number;
}
export interface ModernPlan {
  parts: ModernPart[];
  /** Lift shafts standing apart: middle, turn, height. */
  shafts: [number, number, number, number][];
  /** Ways from one mass to another: ends, and height. */
  bridges: [number, number, number, number, number][];
  /** Posts: place, foot, head, half width. */
  posts: [number, number, number, number, number][];
  /** Capsules hung on a core: middle, turn, height of the floor. */
  capsules: [number, number, number, number][];
  /** Plates in the open, canopies and galleries: corners, height of the top, thickness. */
  slabs: [number, number, number, number, number, number][];
  /** Round chimneys: middle, radius, foot, head. */
  stacks: [number, number, number, number, number][];
  /** What the people added: pipes, signs, aerials, cowls, props, rubble, chimney, rail. */
  gear: string[];
  seed: number;
}

const outline = (sink: ShapeSink, ring: readonly { x: number; y: number }[], z0: number, z1: number, side: string, lid = side): void => {
  const at = (z: number): Vertex3[] => ring.map(p => ({ ...p, z }));
  loft(sink, at(z0), at(z1), side);
  sink.face(at(z1), lid);
};
const grown = (ring: ModernPart['ring'], by: number): { x: number; y: number }[] => {
  const n = ring.length,
    normal = (i: number): [number, number] => {
      const [a, b] = [ring[(i + n) % n], ring[(i + 1) % n]],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    };
  return ring.map(([x, y], i) => {
    const [a, b] = [normal(i - 1), normal(i)],
      k = by / Math.max(0.3, 1 + a[0] * b[0] + a[1] * b[1]);
    return { x: x + (a[0] + b[0]) * k, y: y + (a[1] + b[1]) * k };
  });
};

/** The ring with each of its sides drawn in by its own measure. */
const setBack = (ring: ModernPart['ring'], by: readonly number[]): { x: number; y: number }[] => {
  const n = ring.length,
    lines = ring.map(([x, y], i) => {
      const [p, q] = ring[(i + 1) % n],
        l = Math.hypot(p - x, q - y) || 1,
        [ux, uy] = [(p - x) / l, (q - y) / l];
      return { x: x - uy * by[i], y: y + ux * by[i], ux, uy };
    });
  return lines.map((b, i) => {
    const a = lines[(i + n - 1) % n],
      cross = a.ux * b.uy - a.uy * b.ux,
      t = Math.abs(cross) < 1e-6 ? 0 : ((b.x - a.x) * b.uy - (b.y - a.y) * b.ux) / cross;
    return Math.abs(cross) < 1e-6 ? { x: b.x, y: b.y } : { x: a.x + a.ux * t, y: a.y + a.uy * t };
  });
};

/** Height of a roof over the walls, u along the first side and v away from it, both 0 to 1. */
const SLOPES: Partial<Record<ModernRoof, { at: (u: number, v: number) => number; across: number; along: number }>> = {
  gable: { at: (_, v) => 1 - Math.abs(2 * v - 1), across: 2, along: 1 },
  slant: { at: (_, v) => 1 - v, across: 1, along: 1 },
  vee: { at: (_, v) => Math.abs((v - 0.42) / (v < 0.42 ? 0.42 : 0.58)) * (v < 0.42 ? 1 : 0.72), across: 2, along: 1 },
  vault: { at: (_, v) => Math.sin(Math.PI * v) ** 0.8, across: 10, along: 1 },
  fold: { at: u => Math.abs(((u * 5) % 1) * 2 - 1), across: 1, along: 10 },
};
function slopedRoof(sink: ShapeSink, p: ModernPart, top: number, wall: string, look: ModernLook, d: ModernDetail): void {
  const shape = SLOPES[p.top]!,
    [a, b, c, e] = p.ring,
    wide = Math.hypot(b[0] - a[0], b[1] - a[1]),
    deep = Math.hypot(e[0] - a[0], e[1] - a[1]),
    [ku, kv] = [p.over / wide, p.over / deep],
    // Folds of a vee meet away from the middle.
    breaks = (n: number): number[] => (p.top === 'vee' && n === 2 ? [0, 0.42, 1] : Array.from({ length: n + 1 }, (_, i) => i / n)),
    rows = breaks(d.cells < 2 && shape.across > 4 ? 4 : shape.across),
    cols = breaks(shape.along),
    at = (u: number, v: number, lift: number, reach: boolean): Vertex3 => {
      const z = top + p.rise * shape.at(Math.min(0.9999, u), v) + lift,
        uu = reach ? (u === 0 ? -ku : u === 1 ? 1 + ku : u) : u,
        vv = reach ? (v === 0 ? -kv : v === 1 ? 1 + kv : v) : v,
        // Past the walls the roof keeps its slope.
        slope = reach && vv !== v && p.top !== 'vault' ? ((shape.at(u, v) - shape.at(u, v ? 0.9 : 0.1)) / 0.1) * p.rise * kv : 0;
      return { x: a[0] + (b[0] - a[0]) * uu * (1 - vv) + (c[0] - e[0]) * uu * vv + (e[0] - a[0]) * vv, y: a[1] + (b[1] - a[1]) * uu * (1 - vv) + (c[1] - e[1]) * uu * vv + (e[1] - a[1]) * vv, z: z + slope };
    };
  for (let i = 0; i + 1 < cols.length; i++)
    for (let j = 0; j + 1 < rows.length; j++) {
      const ring = (lift: number): Vertex3[] => [at(cols[i], rows[j], lift, true), at(cols[i + 1], rows[j], lift, true), at(cols[i + 1], rows[j + 1], lift, true), at(cols[i], rows[j + 1], lift, true)];
      sink.face(ring(0.2), look.cover);
      if (p.over > 0) sink.face(ring(0).reverse(), look.frame);
    }
  // Edge of the roof, and the wall that closes the space under it.
  const along = (v: number, flip: boolean): void => {
    for (let i = 0; i + 1 < cols.length; i++) {
      const [q, r] = flip ? [cols[i + 1], cols[i]] : [cols[i], cols[i + 1]];
      sink.face([at(q, v, 0, true), at(r, v, 0, true), at(r, v, 0.2, true), at(q, v, 0.2, true)], look.frame);
      const [low, high] = [at(q, v, 0, false), at(r, v, 0, false)];
      if (low.z > top + 0.01 || high.z > top + 0.01) sink.face([{ ...low, z: top }, { ...high, z: top }, high, low], wall);
    }
  };
  along(0, false);
  along(1, true);
  for (const [u, flip] of [
    [1, false],
    [0, true],
  ] as const) {
    for (let j = 0; j + 1 < rows.length; j++) {
      const [q, r] = flip ? [rows[j + 1], rows[j]] : [rows[j], rows[j + 1]];
      sink.face([at(u, q, 0, true), at(u, r, 0, true), at(u, r, 0.2, true), at(u, q, 0.2, true)], look.frame);
      const [low, high] = [at(u, q, 0, false), at(u, r, 0, false)];
      sink.face([{ ...low, z: top }, { ...high, z: top }, high, low], wall);
    }
  }
}

/** What stands on a flat roof. */
function roofGear(sink: ShapeSink, p: ModernPart, top: number, seed: number, look: ModernLook, d: ModernDetail): void {
  const xs = p.ring.map(q => q[0]),
    ys = p.ring.map(q => q[1]),
    [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)],
    [w, h] = [x1 - x0, y1 - y0],
    spot = (i: number, edge: number): [number, number] => [x0 + edge + (w - 2 * edge) * draw(seed, i, 21), y0 + edge + (h - 2 * edge) * draw(seed, i, 22)];
  if (p.top === 'huts') {
    // Rooms the tenants built for themselves, a tank on its frame, aerials like reeds.
    const n = Math.min(d.cells ? 4 : 1, 1 + Math.round((w * h) / 45));
    for (let i = 0; i < n; i++) {
      const [x, y] = spot(i, 1.6),
        [a, b, t] = [1.8 + 1.8 * draw(seed, i, 1), 1.8 + 1.6 * draw(seed, i, 2), 2 + 0.7 * draw(seed, i, 3)];
      block(sink, x, y, top, a, b, t, 0, pick(look.sheet, draw(seed, i, 4)));
      if (d.cells > 1) block(sink, x, y, top + t, a + 0.5, b + 0.5, 0.07, 0, pick(look.sheet, draw(seed, i, 5)));
    }
    if (d.joinery)
      for (let i = 0; i < 2 + w / 4; i++) {
        const [x, y] = spot(i + 30, 0.5),
          t = 2.2 + 2.6 * draw(seed, i, 6);
        block(sink, x, y, top, 0.05, 0.05, t, 0, look.metal);
        for (let k = 0; k < 3; k++) block(sink, x, y, top + t - 0.25 * k - 0.1, 1.1 - 0.2 * k, 0.03, 0.03, draw(seed, i, 7), look.metal);
      }
  } else if (p.top === 'garden') {
    if (!d.cells) return;
    const ring = grown(p.ring, -0.55);
    outline(sink, ring, top + 0.02, top + 0.3, look.base, look.plants[0]);
    for (let i = 0; i < (d.joinery > 1 ? 0.14 : 0.06) * w * h; i++) {
      const [x, y] = spot(i + 60, 1);
      tuft(sink, { x, y, z: top + 0.25 }, 0.3 + 0.55 * draw(seed, i, 8), pick(look.plants, draw(seed, i, 9)), d);
    }
  } else if (p.top === 'solar') {
    if (!d.cells) return;
    for (let y = y0 + 1.2; y < y1 - 1.4; y += 2)
      for (let x = x0 + 1; x + 1.7 < x1 - 0.6; x += 1.8) {
        const q = [
          { x, y, z: top + 0.25 },
          { x: x + 1.7, y, z: top + 0.25 },
          { x: x + 1.7, y: y + 1, z: top + 0.75 },
          { x, y: y + 1, z: top + 0.75 },
        ];
        sink.face(q, look.glass);
        sink.face([...q].reverse(), look.metal);
      }
  } else if (w > 7 && h > 6 && d.cells && p.sides[0].length > 2) {
    // The head of the lift and the boxes of the air plant.
    block(sink, x0 + w * (0.35 + 0.3 * draw(seed, 1, 30)), y0 + h * 0.6, top, Math.min(4, w * 0.3), Math.min(3.4, h * 0.35), 2.6, 0, look.walls[p.tone % look.walls.length]);
    if (d.joinery) for (let i = 0; i < 3; i++) block(sink, x0 + w * (0.2 + 0.2 * i), y0 + h * 0.25, top, 1.3, 1, 0.9, 0, look.sheet[0]);
  }
}

function part(sink: ShapeSink, p: ModernPart, seed: number, look: ModernLook, d: ModernDetail): void {
  const n = p.ring.length,
    floors = Math.max(...p.sides.map(s => s.length)),
    top = p.z + floors * p.storey,
    wall = look.walls[p.tone % look.walls.length],
    broken = p.top === 'broken',
    rest = p.sides.map((_, i) => (s: number): number => {
      // What fire and rain left: two slopes and a few teeth, each side meeting the next.
      const corner = (k: number): number => 0.35 + 0.65 * draw(seed, k % n, 41),
        t = corner(i) * (1 - s) + corner(i + 1) * s;
      return floors * (t + 0.28 * (draw(seed, i * 9 + Math.floor(s * 7), 42) - 0.5));
    });
  p.ring.forEach((a, i) => storeys(sink, { from: a, to: p.ring[(i + 1) % n], z: p.z, storey: p.storey, rows: p.sides[i], bay: p.bay, wall, seed: seed + i * 7, skyline: broken ? rest[i] : undefined }, look, d));
  // A vault that springs from the ground has no storey of wall.
  if (!floors && p.rise > 1.8)
    sink.room?.(
      p.ring.map(([x, y]) => ({ x, y })),
      p.z,
      p.z + p.rise,
    );
  for (let f = 0; sink.room && f < (broken ? Math.max(1, Math.floor(Math.min(...rest.map(r => Math.min(r(0.1), r(0.5), r(0.9)))))) : floors); f++) {
    // The homes of a gallery stand back behind it.
    const back = p.sides.map(rows => (rows[f] === 'k' ? GALLERY : 0));
    sink.room(back.some(Boolean) ? setBack(p.ring, back) : p.ring.map(([x, y]) => ({ x, y })), p.z + f * p.storey, p.z + (f + 1) * p.storey);
  }
  if (p.z > 0.5) sink.face(p.ring.map(([x, y]) => ({ x, y, z: p.z })).reverse(), look.base);
  if (broken) return ruin(sink, p, floors, seed, rest, look, d);
  if (SLOPES[p.top] && n === 4) return slopedRoof(sink, p, top, wall, look, d);
  sink.face(
    p.ring.map(([x, y]) => ({ x, y, z: top })),
    look.roof,
  );
  if (p.top === 'none') return;
  if (d.cells) {
    // The parapet: one line of shadow along the whole roof.
    const out = grown(p.ring, 0.12),
      back = grown(p.ring, -0.22),
      at = (r: typeof out, z: number): Vertex3[] => r.map(q => ({ ...q, z })),
      tall = p.top === 'huts' ? 0.9 : 0.75;
    loft(sink, at(out, top - 0.1), at(out, top + tall), wall);
    loft(sink, at(out, top + tall), at(back, top + tall), look.frame);
    loft(sink, at(back, top + tall), at(back, top), wall);
  }
  roofGear(sink, p, top, seed, look, d);
}

/** Floors that hang in the open, the backs of walls with no house behind them, rubble at their foot. */
function ruin(sink: ShapeSink, p: ModernPart, floors: number, seed: number, rest: ((s: number) => number)[], look: ModernLook, d: ModernDetail): void {
  const whole = Math.max(1, Math.floor(Math.min(...rest.map(f => Math.min(f(0.1), f(0.5), f(0.9)))))),
    back = grown(p.ring, -0.3),
    n = back.length;
  for (let f = 1; f <= floors - 1; f++) {
    const z = p.z + f * p.storey;
    // Above the last whole floor only a corner of each still holds.
    const k = f <= whole ? 1 : 0.62 * 0.72 ** (f - whole),
      c = Math.floor(draw(seed, 5) * n),
      ring = f <= whole ? back : [back[c], ...[back[(c + 1) % n], back[(c + n - 1) % n]].map(q => ({ x: back[c].x + (q.x - back[c].x) * k, y: back[c].y + (q.y - back[c].y) * k }))];
    outline(sink, ring, z - 0.25, z, look.frame, f === whole ? look.base : look.frame);
    sink.face(ring.map(q => ({ ...q, z: z - 0.25 })).reverse(), look.dark);
  }
  if (d.cells)
    p.ring.forEach((a, i) => {
      const b = p.ring[(i + 1) % n],
        bays = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / p.bay)),
        inner = new Wall(sink, [back[(i + 1) % n].x, back[(i + 1) % n].y], [back[i].x, back[i].y]);
      // Inside of each standing bay, and the broken edge of the wall.
      for (let j = 0; j < bays; j++) {
        const t = Math.min(floors, Math.ceil(rest[i]((j + 0.5) / bays)));
        if (t <= whole) continue;
        const [u0, u1] = [inner.length * (1 - (j + 1) / bays), inner.length * (1 - j / bays)];
        for (let f = whole; f < t; f++) {
          const z = p.z + f * p.storey,
            e = (u1 - u0) * 0.16;
          inner.quad(u0, u1, z, z + 0.85, 0, look.infill[0]);
          inner.quad(u0, u1, z + p.storey - 0.5, z + p.storey, 0, look.infill[0]);
          inner.quad(u0, u0 + e, z + 0.85, z + p.storey - 0.5, 0, look.infill[0]);
          inner.quad(u1 - e, u1, z + 0.85, z + p.storey - 0.5, 0, look.infill[0]);
        }
        const teeth = 3,
          zt = p.z + t * p.storey;
        for (let q = 0; q < teeth; q++) inner.box(u0 + ((u1 - u0) * q) / teeth, u0 + ((u1 - u0) * (q + 1)) / teeth, zt - 0.02, zt + 0.7 * draw(seed, i * 50 + j, q), -0.3, 0, look.infill[1 % look.infill.length]);
      }
    });
}

const shaftRing = (x: number, y: number, angle: number, hx: number, hy: number, r: number, k: number): { x: number; y: number }[] => {
  const [c, s] = [Math.cos(angle), Math.sin(angle)],
    out: { x: number; y: number }[] = [];
  for (const [sx, sy, a0] of [
    [1, -1, -Math.PI / 2],
    [1, 1, 0],
    [-1, 1, Math.PI / 2],
    [-1, -1, Math.PI],
  ])
    for (let i = 0; i <= k; i++) {
      const a = a0 + (Math.PI / 2) * (i / k),
        u = sx * (hx - r) + Math.cos(a) * r,
        v = sy * (hy - r) + Math.sin(a) * r;
      out.push({ x: x + u * c - v * s, y: y + u * s + v * c });
    }
  return out;
};
/** The lift shaft standing apart: blind, slender, its machine room wider than itself. */
function shaft(sink: ShapeSink, [x, y, angle, tall]: ModernPlan['shafts'][number], look: ModernLook, d: ModernDetail): void {
  const k = d.cells > 1 ? 4 : 1;
  outline(sink, shaftRing(x, y, angle, 2.5, 2.2, 0.8, k), 0, tall - 4.6, look.walls[0]);
  outline(sink, shaftRing(x, y, angle, 2.1, 1.8, 0.6, k), tall - 4.7, tall - 3.9, look.dark);
  outline(sink, shaftRing(x, y, angle, 3.1, 2.7, 0.8, k), tall - 3.9, tall, look.walls[1 % look.walls.length], look.roof);
  if (d.cells < 2) return;
  // One slit from the ground to the top lights the stair.
  const [c, s] = [Math.cos(angle), Math.sin(angle)],
    at = (u: number, v: number, z: number): Vertex3 => ({ x: x + u * c - v * s, y: y + u * s + v * c, z });
  sink.face([at(-0.28, -2.23, 3), at(0.28, -2.23, 3), at(0.28, -2.23, tall - 6), at(-0.28, -2.23, tall - 6)], look.glass);
}
function bridge(sink: ShapeSink, [x0, y0, x1, y1, z]: ModernPlan['bridges'][number], look: ModernLook, d: ModernDetail): void {
  const l = Math.hypot(x1 - x0, y1 - y0) + 0.5,
    angle = Math.atan2(y1 - y0, x1 - x0),
    [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2],
    beside = (s: number): [number, number] => [mx - Math.sin(angle) * s, my + Math.cos(angle) * s];
  block(sink, mx, my, z - 0.35, l, 2.2, 0.35, angle, look.walls[0]);
  for (const s of [-1, 1]) block(sink, ...beside(s), z, l, 0.16, 1.1, angle, look.walls[1 % look.walls.length]);
  if (d.cells) block(sink, mx, my, z + 2.45, l, 2.2, 0.22, angle, look.walls[0]);
}

/** A capsule: a steel box with rounded edges and one round eye at its end. */
function capsule(sink: ShapeSink, [x, y, angle, z]: ModernPlan['capsules'][number], i: number, seed: number, look: ModernLook, d: ModernDetail): void {
  const [c, s] = [Math.cos(angle), Math.sin(angle)],
    at = (u: number, v: number, h: number): Vertex3 => ({ x: x + u * c - v * s, y: y + u * s + v * c, z: z + h }),
    shell = look.walls[1 + (i % Math.max(1, look.walls.length - 1))] ?? look.walls[0],
    face = (v: number, k: number): Vertex3[] => {
      const e = 0.18 + k;
      return [at(-1.25 + e, v, k), at(1.25 - e, v, k), at(1.25 - k, v, e), at(1.25 - k, v, 2.5 - e), at(1.25 - e, v, 2.5 - k), at(-1.25 + e, v, 2.5 - k), at(-1.25 + k, v, 2.5 - e), at(-1.25 + k, v, e)];
    };
  if (d.cells < 2) {
    block(sink, x, y, z, 2.5, 4, 2.5, angle, shell);
  } else {
    // The end is a little smaller than the body, as if pressed.
    loft(sink, face(-1.9, 0), face(1.9, 0), shell);
    loft(sink, face(-2.02, 0.12), face(-1.9, 0), shell);
    sink.face(face(-2.02, 0.12), shell);
    sink.face(face(1.9, 0).reverse(), shell);
  }
  if (!d.cells) return;
  const n = d.joinery ? 14 : 8,
    eye = (r: number, v: number): Vertex3[] => Array.from({ length: n }, (_, k) => at(Math.cos((k / n) * 2 * Math.PI) * r, v, 1.3 + Math.sin((k / n) * 2 * Math.PI) * r));
  if (d.joinery) {
    loft(sink, eye(0.78, -2.1), eye(0.8, -2.0), look.metal);
    sink.face(eye(0.78, -2.1), look.metal);
  }
  sink.face(eye(0.65, -2.12), draw(seed, i, 61) > 0.72 ? look.lit : look.glass);
}

function gear(sink: ShapeSink, plan: ModernPlan, look: ModernLook, d: ModernDetail): void {
  const has = (g: string): boolean => plan.gear.includes(g),
    { seed } = plan;
  plan.parts.forEach((p, i) => {
    const front = new Wall(sink, p.ring[0], p.ring[1]),
      tall = p.sides[0].length * p.storey,
      low = p.z < 4;
    if (has('pipes') && low && d.joinery)
      for (let k = 0; k < (d.joinery > 1 ? 3 : 1); k++) {
        // Drains and water run down the front, each tenant his own, with a knee somewhere.
        const u = front.length * (0.04 + 0.92 * draw(seed, i, k + 70)),
          knee = p.z + tall * (0.3 + 0.5 * draw(seed, i, k + 75)),
          to = Math.min(front.length - 0.2, Math.max(0.2, u + 1.6 * (draw(seed, i, k + 80) - 0.5)));
        rod(sink, [front.at(u, p.z + 0.1, 0.14), front.at(u, knee, 0.14), front.at(to, knee + 0.5, 0.14), front.at(to, p.z + tall, 0.14)], 0.07, 0.07, 5, pick(look.sheet, draw(seed, i, k + 85)));
      }
    if (has('signs') && p.z < 8 && d.cells > 1)
      for (let k = 0; k < Math.max(1, Math.round(front.length / 4)); k++) {
        // Signs hang over the lane up to the fourth floor.
        const u = front.length * (0.08 + 0.84 * draw(seed, i, k + 90)),
          z = Math.max(p.z, 3) + 0.4 + 6 * draw(seed, i, k + 95),
          t = 1.4 + 2.4 * draw(seed, i, k + 100),
          out = 0.7 + 0.7 * draw(seed, i, k + 105),
          m = pick(look.signs, draw(seed, i, k + 110));
        if (z + t > p.z + tall) continue;
        front.box(u - 0.09, u + 0.09, z, z + t, 0.25, 0.25 + out, m);
        if (d.joinery > 1) {
          front.box(u - 0.1, u + 0.1, z + 0.12, z + t - 0.12, 0.25 + out * 0.3, 0.25 + out * 0.7, look.lit);
          front.box(u - 0.03, u + 0.03, z + t - 0.3, z + t - 0.24, 0, 0.3, look.metal);
        }
      }
    if (has('cowls') && p.top !== 'none' && d.cells > 1) {
      // Wind cowls in the colours of their homes, turned with the wind.
      const top = p.z + tall,
        back = (k: number): number => p.ring[0][k] * 0.35 + p.ring[3][k] * 0.65,
        end = (k: number): number => p.ring[1][k] * 0.35 + p.ring[2][k] * 0.65,
        n = Math.max(1, Math.round(front.length / 5.4));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n,
          [x, y] = [back(0) * (1 - t) + end(0) * t, back(1) * (1 - t) + end(1) * t],
          m = pick(look.signs, draw(seed, i, k + 120)),
          z = top + p.rise * 0.8;
        rod(
          sink,
          [
            { x, y, z },
            { x, y, z: z + 1.3 },
          ],
          0.24,
          0.24,
          d.joinery ? 8 : 5,
          look.metal,
        );
        const a = 0.5 + 0.2 * draw(seed, 3),
          [c, s] = [Math.cos(a), Math.sin(a)],
          at = (u: number, v: number, w: number): Vertex3 => ({ x: x + u * c - v * s, y: y + u * s + v * c, z: z + 1.3 + w }),
          mouth = [at(-0.55, -0.3, 0), at(-0.55, 0.3, 0), at(-0.55, 0.3, 0.75), at(-0.55, -0.3, 0.75)],
          tail = [at(0.65, -0.1, 0.12), at(0.65, 0.1, 0.12), at(0.65, 0.1, 0.45), at(0.65, -0.1, 0.45)];
        loft(sink, mouth, tail, m);
        sink.face([...mouth].reverse(), look.dark);
        sink.face(tail, m);
      }
    }
    if (has('aerial') && i === plan.parts.length - 1 && d.cells) {
      const [x, y] = [0, 1].map(k => p.ring.reduce((t, q) => t + q[k], 0) / p.ring.length),
        z = p.z + tall;
      rod(
        sink,
        [
          { x, y, z },
          { x, y, z: z + 7 },
          { x, y, z: z + 15 },
        ],
        0.3,
        0.05,
        6,
        look.metal,
      );
    }
    if (has('fins') && i && d.cells) {
      // A wall between neighbours runs down every terrace.
      const n = Math.round(front.length / p.bay),
        step = plan.parts[i].ring[0][1] - plan.parts[i - 1].ring[0][1];
      for (let k = 0; k <= n; k++) {
        const u = Math.min(front.length - 0.1, Math.max(0.1, (front.length * k) / n)),
          q = (out: number, z: number, w: number): Vertex3 => front.at(u + w, z, out),
          side = (w: number): Vertex3[] => [q(0, p.z, w), q(step, p.z, w), q(step, p.z + 1, w), q(0, p.z + p.storey * 0.8, w)];
        sink.face(side(-0.1), look.walls[1]);
        sink.face(side(0.1).reverse(), look.walls[1]);
        sink.face([q(0, p.z + p.storey * 0.8, -0.1), q(step, p.z + 1, -0.1), q(step, p.z + 1, 0.1), q(0, p.z + p.storey * 0.8, 0.1)], look.frame);
      }
    }
    if (has('berm') && d.cells) {
      // Earth heaped against the three blind walls.
      const out = grown(p.ring, 2.1),
        near = p.ring.map(([x, y]) => ({ x, y, z: tall * 0.96 }));
      for (let k = 0; k < 4; k++) {
        if (p.sides[k] === 't' || p.sides[k] === 'd' || p.sides[k] === 'e') continue;
        const e = (k + 1) % 4;
        sink.face([{ ...out[k], z: -0.05 }, { ...out[e], z: -0.05 }, near[e], near[k]], look.cover);
      }
    }
    if (has('pylon') && i === plan.parts.length - 1 && d.cells) {
      // The sign by the road: three blades through one another, taller than the house.
      const at = front.at(front.length * 0.12, 0, 0.9);
      front.box(front.length * 0.12 - 0.12, front.length * 0.12 + 0.12, 0, 8.6, 0.7, 1.05, look.metal);
      const board = (z: number, t: number, a: number, m: string): void => front.box(front.length * 0.12 - a, front.length * 0.12 + a * 0.5, z, z + t, 0.78, 0.97, m);
      board(6.2, 1.5, 2.1, pick(look.signs, draw(seed, 7)));
      board(4.9, 1, 1.4, pick(look.signs, draw(seed, 8)));
      if (d.cells > 1)
        for (let k = 0; k < 6; k++) {
          const a = (k * Math.PI) / 6;
          rod(
            sink,
            [
              { x: at.x - Math.cos(a) * 1.05, y: at.y, z: 9.4 - Math.sin(a) * 1.05 },
              { x: at.x + Math.cos(a) * 1.05, y: at.y, z: 9.4 + Math.sin(a) * 1.05 },
            ],
            0.05,
            0.05,
            4,
            look.metal,
          );
        }
    }
    if (has('rubble') && low && d.cells)
      for (let k = 0; k < (d.joinery > 1 ? 26 : 9); k++) {
        const u = front.length * (1.1 * draw(seed, i, k + 130) - 0.05),
          q = front.at(u, 0, 0.3 + 2.2 * draw(seed, i, k + 160) ** 2),
          size = 0.12 + 0.42 * draw(seed, i, k + 190) ** 3;
        block(sink, q.x, q.y, -0.05, size * 1.6, size, size * 0.7, 6 * draw(seed, i, k + 220), pick([...look.infill, look.frame], draw(seed, i, k + 250)));
      }
  });
}

export function modernBlock(sink: ShapeSink, plan: ModernPlan, look: ModernLook, detail: keyof typeof MODERN_DETAIL): void {
  const d = MODERN_DETAIL[detail];
  plan.parts.forEach((p, i) => part(sink, p, plan.seed + i * 13, look, d));
  for (const s of plan.shafts) shaft(sink, s, look, d);
  for (const b of plan.bridges) bridge(sink, b, look, d);
  for (const [x, y, z0, z1, half] of plan.posts) block(sink, x, y, z0, half * 2, half * 2, z1 - z0, 0, look.frame);
  for (const [x0, y0, x1, y1, z, thick] of plan.slabs) block(sink, (x0 + x1) / 2, (y0 + y1) / 2, z - thick, x1 - x0, y1 - y0, thick, 0, look.frame);
  for (const [x, y, r, z0, z1] of plan.stacks) {
    const rod2 = (from: number, to: number, a: number, b: number, m: string): void =>
      rod(
        sink,
        [
          { x, y, z: from },
          { x, y, z: to },
        ],
        a,
        b,
        d.cells > 1 && r > 0.5 ? 14 : 7,
        m,
      );
    if (r < 0.5) rod2(z0, z1, r, r, look.metal);
    else {
      // A works chimney thins as it rises and ends in a collar.
      rod2(z0, z1 - 1.2, r, r * 0.66, look.infill[0]);
      rod2(z1 - 1.3, z1, r * 0.76, r * 0.74, look.frame);
    }
  }
  plan.capsules.forEach((c, i) => capsule(sink, c, i, plan.seed, look, d));
  gear(sink, plan, look, d);
}
