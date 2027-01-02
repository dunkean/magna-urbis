/**
 * The home that is a yard: roofs of one room (hutRound.ts, hutLong.ts), what shuts the ground, and the things of each
 * people that stand on it, the sledge, the drying rack, the cart, the pole with the story of the house.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { longHut } from './hutLong';
import { roundHut, type HearthLook, type HearthPeople, type Hut } from './hutRound';
import { draw, pick } from './modernCells';
import { block, loft, type ShapeSink } from './shapeSink';
import { rod } from './shell';
import { turned } from './steepGear';

export type FenceKind = 'reeds' | 'thorn' | 'drystone' | 'bank' | 'wattle' | 'snow' | 'pales';
export interface HearthPlan {
  people: HearthPeople;
  huts: Hut[];
  fences: { kind: FenceKind; tall: number; path: [number, number][] }[];
  goods: [string, number, number, number][];
  rank: number;
  seed: number;
}
export const HEARTH_DETAIL = { minimal: 0, flat: 1, v2: 2, crafted: 3, ultra: 4 } as const;

/** Points each `step` along a path, with the direction there. */
export function paced(path: readonly [number, number][], step: number): { x: number; y: number; a: number }[] {
  const out: { x: number; y: number; a: number }[] = [];
  let left = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const [p, q] = [path[i], path[i + 1]],
      l = Math.hypot(q[0] - p[0], q[1] - p[1]),
      a = Math.atan2(q[1] - p[1], q[0] - p[0]);
    let t = left;
    for (; t < l; t += step) out.push({ x: p[0] + Math.cos(a) * t, y: p[1] + Math.sin(a) * t, a });
    left = t - l;
  }
  return out;
}
/** A wall carried along a path: thickness at its foot and its head. */
export function ribbon(sink: ShapeSink, path: readonly [number, number][], foot: number, head: number, tall: number, skin: (i: number, level: number) => string, top: string, courses = 1): void {
  const n = path.length,
    side = path.map((p, i) => {
      const a = path[Math.max(0, i - 1)],
        b = path[Math.min(n - 1, i + 1)],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    }),
    at = (i: number, s: number, k: number): Vertex3 => {
      const w = (foot + (head - foot) * k) / 2;
      return { x: path[i][0] + side[i][0] * s * w, y: path[i][1] + side[i][1] * s * w, z: tall * k };
    };
  for (let i = 0; i + 1 < n; i++) {
    for (let j = 0; j < courses; j++) {
      const [a, b] = [j / courses, (j + 1) / courses];
      sink.face([at(i, 1, a), at(i + 1, 1, a), at(i + 1, 1, b), at(i, 1, b)], skin(i, j));
      sink.face([at(i + 1, -1, a), at(i, -1, a), at(i, -1, b), at(i + 1, -1, b)], skin(i + 1, j));
    }
    sink.face([at(i, 1, 1), at(i + 1, 1, 1), at(i + 1, -1, 1), at(i, -1, 1)], top);
  }
  for (const [i, s] of [
    [0, -1],
    [n - 1, 1],
  ])
    sink.face([at(i, s, 0), at(i, -s, 0), at(i, -s, 1), at(i, s, 1)], skin(i, 0));
}

function fence(sink: ShapeSink, f: HearthPlan['fences'][number], plan: HearthPlan, look: HearthLook, fine: number): void {
  const { kind, tall, path } = f,
    k = (i: number, j = 0): number => draw(plan.seed, i, j + 60);
  if (kind === 'drystone') {
    const great = tall > 2;
    ribbon(sink, path, great ? 1.15 : 0.6, great ? 0.8 : 0.45, tall, (i, j) => pick([look.stone, ...look.walls.slice(0, 1).map(() => look.stone), look.second], k(i, j)), look.stone, fine > 2 ? 3 : 1);
    if (fine < 3) return;
    if (great && plan.people === 'shona') {
      // Two bands of chevrons under the crest, on the side of the guests.
      for (const p of paced(path.slice(Math.floor(path.length * 0.55)), 0.44))
        for (const s of [-1, 1]) {
          const m = { x: p.x + Math.sin(p.a) * 0.44, y: p.y - Math.cos(p.a) * 0.44 };
          rod(
            sink,
            [
              { x: m.x + Math.cos(p.a) * 0.22 * s, y: m.y + Math.sin(p.a) * 0.22 * s, z: tall - 0.62 },
              { ...m, z: tall - 0.34 },
            ],
            0.05,
            0.05,
            4,
            look.second,
          );
        }
    } else for (const [i, p] of paced(path, 0.75).entries()) block(sink, p.x, p.y, tall - 0.05, 0.5 + 0.2 * k(i), 0.36, 0.1 + 0.12 * k(i, 2), p.a, look.stone);
    return;
  }
  if (kind === 'snow') return ribbon(sink, path, 0.35, 0.3, tall, i => pick(look.walls, k(i)), look.walls[0], fine > 2 ? 2 : 1);
  if (kind === 'bank') ribbon(sink, path, 1.5, 0.45, 0.75, () => look.earth, look.earth);
  const low = kind === 'bank' ? 0.7 : 0,
    high = kind === 'bank' ? 1.0 : tall;
  if (fine < 2) {
    for (const p of paced(path, 1.4)) block(sink, p.x, p.y, low, 1.4, 0.08, high, p.a, kind === 'reeds' ? look.skins[0] : look.post);
    return;
  }
  if (kind === 'thorn') {
    // Boughs cut and heaped, points outwards.
    for (const [i, p] of paced(path, fine > 2 ? 0.34 : 0.7).entries()) {
      const a = p.a + Math.PI / 2 + (k(i) - 0.5) * 2.4,
        r = 0.5 + 0.35 * k(i, 1);
      for (const s of [-1, 1])
        rod(
          sink,
          [
            { x: p.x - Math.cos(a) * s * r * 0.5, y: p.y - Math.sin(a) * s * r * 0.5, z: 0.05 },
            { x: p.x + Math.cos(a) * s * r * 0.5, y: p.y + Math.sin(a) * s * r * 0.5, z: tall * (0.6 + 0.5 * k(i, 2 + s)) },
          ],
          0.045,
          0.02,
          3,
          look.post,
        );
    }
    return;
  }
  if (kind === 'pales') {
    for (const [i, p] of paced(path, fine > 2 ? 0.3 : 0.6).entries()) {
      const main = i % 9 === 0,
        z = tall * (main ? 1.35 : 0.85 + 0.2 * k(i));
      rod(
        sink,
        [
          { x: p.x, y: p.y, z: 0 },
          { x: p.x, y: p.y, z },
        ],
        main ? 0.1 : 0.055,
        main ? 0.1 : 0.03,
        4,
        look.post,
      );
      // The great posts end in a knob, reddened for the houses of rank.
      if (main && fine > 2)
        turned(
          sink,
          { x: p.x, y: p.y, z: 0 },
          [
            [0.06, z],
            [0.15, z + 0.12],
            [0.12, z + 0.3],
            [0.03, z + 0.4],
          ],
          6,
          look.post,
        );
    }
  } else {
    const step = fine > 2 ? 0.55 : 1.1;
    for (const [i, p] of paced(path, step).entries()) {
      const skin = kind === 'reeds' ? pick(look.skins, k(i)) : look.walls[0];
      block(sink, p.x + (Math.cos(p.a) * step) / 2, p.y + (Math.sin(p.a) * step) / 2, low, step * 1.02, 0.05, high * (kind === 'reeds' ? 0.95 + 0.12 * k(i, 3) : 0.95), p.a, skin);
      rod(
        sink,
        [
          { x: p.x, y: p.y, z: low },
          { x: p.x, y: p.y, z: low + high * (1.05 + 0.1 * k(i, 1)) },
        ],
        0.045,
        0.035,
        4,
        look.post,
      );
    }
  }
  if (fine > 2)
    for (const z of kind === 'pales' ? [0.3, 0.75] : [0.25, 0.6, 0.92])
      for (let i = 0; i + 1 < path.length; i++)
        rod(
          sink,
          [
            { x: path[i][0], y: path[i][1], z: low + high * z },
            { x: path[i + 1][0], y: path[i + 1][1], z: low + high * z },
          ],
          0.03,
          0.03,
          3,
          look.trim,
        );
}

/** Things of a yard. Each stands on its point, turned by `a`. */
function thing(sink: ShapeSink, [kind, x, y, a]: HearthPlan['goods'][number], plan: HearthPlan, look: HearthLook, fine: number): void {
  const [c, s] = [Math.cos(a), Math.sin(a)],
    at = (u: number, v: number, z: number): Vertex3 => ({ x: x + c * u - s * v, y: y + s * u + c * v, z }),
    here = { x, y, z: 0 },
    pole = (p: [number, number, number], q: [number, number, number], r: number, material = look.post): void => rod(sink, [at(...p), at(...q)], r, r * 0.8, fine > 2 ? 5 : 3, material),
    sheet = (p: Vertex3[], material: string): void => {
      sink.face(p, material);
      sink.face([...p].reverse(), material);
    },
    k = (i: number): number => draw(plan.seed, i, 80),
    round = fine > 2 ? 10 : 6;
  switch (kind) {
    case 'pole': {
      // Beings one over the other: each a swelling of the trunk, with its brow, its beak or its paws.
      const tall = 7.5 + 4.5 * plan.rank,
        n = 4 + Math.round(plan.rank * 2),
        r = 0.55,
        part = tall / n;
      for (let i = 0; i < n; i++) {
        const z = i * part,
          m = r * (1 - 0.05 * i);
        turned(
          sink,
          here,
          [
            [m * 0.84, z],
            [m, z + part * 0.2],
            [m * 0.96, z + part * 0.55],
            [m * 0.8, z + part * 0.66],
            [m * 0.94, z + part * 0.84],
            [m * 0.78, z + part],
          ],
          fine > 2 ? 12 : 7,
          look.post,
        );
        if (fine < 2) continue;
        const f = -m;
        for (const q of [-1, 1]) {
          block(sink, x + q * m * 0.42, y + f * 0.86, z + part * 0.78, 0.2, 0.16, 0.1, 0, look.dark);
          block(sink, x + q * m * 0.62, y + f * 0.72, z + part * 0.12, 0.17, 0.3, part * 0.42, q * 0.5, i % 3 === 1 ? look.paint : look.post);
        }
        if (i % 2)
          rod(
            sink,
            [
              { x, y: y + f * 0.8, z: z + part * 0.72 },
              { x, y: y + f * 1.9, z: z + part * 0.66 },
            ],
            0.15,
            0.05,
            5,
            look.second,
          );
        else block(sink, x, y + f * 0.92, z + part * 0.62, 0.52, 0.2, 0.1, 0, look.dark);
      }
      // The way in goes through the lowest of them.
      sheet([at(-0.3, -r - 0.05, 0.1), at(0.3, -r - 0.05, 0.1), at(0.26, -r - 0.05, 1.25), at(-0.26, -r - 0.05, 1.25)], look.dark);
      return;
    }
    case 'figure':
      turned(
        sink,
        here,
        [
          [0.3, 0],
          [0.32, 0.9],
          [0.22, 1.25],
          [0.3, 1.5],
          [0.24, 2],
        ],
        round,
        look.post,
      );
      return;
    case 'canoe': {
      const n = 8,
        rim = (q: number, i: number): Vertex3 => {
          const t = (2 * i) / n - 1;
          return at(t * 3.1, q * 0.48 * (1 - t * t) ** 0.7, 0.45 + 0.5 * t ** 4);
        };
      for (let i = 0; i < n; i++)
        for (const q of [-1, 1]) {
          const keel = (j: number): Vertex3 => at(((2 * j) / n - 1) * 2.7, 0, 0.02 + 0.3 * ((2 * j) / n - 1) ** 4);
          sheet([rim(q, i), rim(q, i + 1), keel(i + 1), keel(i)], i === 0 || i === n - 1 ? look.paint : look.post);
        }
      return;
    }
    case 'sled':
      for (const q of [-1, 1]) {
        rod(sink, [at(-1, q * 0.3, 0.06), at(0.8, q * 0.3, 0.06), at(1.25, q * 0.28, 0.4)], 0.04, 0.03, 4, look.post);
        for (const u of [-0.7, 0.1]) pole([u, q * 0.3, 0.06], [u - 0.1, q * 0.22, 0.42], 0.025);
        // The rails its slats are lashed to.
        pole([-1, q * 0.22, 0.42], [0.7, q * 0.22, 0.42], 0.025);
      }
      for (let i = 0; i < 5; i++) pole([-0.95 + i * 0.4, -0.3, 0.42], [-0.95 + i * 0.4, 0.3, 0.42], 0.035);
      block(sink, at(-0.35, 0, 0).x, at(-0.35, 0, 0).y, 0.44, 1, 0.5, 0.34, a, look.door);
      return;
    case 'rack': {
      for (const u of [-1.1, 1.1]) for (const q of [-1, 1]) pole([u, q * 0.55, 0], [u, -q * 0.1, 1.95], 0.045);
      pole([-1.4, 0, 1.75], [1.4, 0, 1.75], 0.04);
      if (fine > 1)
        for (let i = 0; i < 7; i++) {
          const u = -1 + i * 0.31,
            l = 0.45 + 0.4 * k(i);
          sheet([at(u, 0.02, 1.74), at(u + 0.2, 0.02, 1.74), at(u + 0.17, 0.03, 1.74 - l), at(u + 0.03, 0.03, 1.74 - l)], i % 3 ? look.paint : look.cloth);
        }
      return;
    }
    case 'travois':
      for (const q of [-1, 1]) pole([-1.4, q * 0.55, 0.04], [1.5, q * 0.08, 1.15], 0.035);
      sheet([at(-1, -0.45, 0.24), at(-0.1, -0.3, 0.58), at(-0.1, 0.3, 0.58), at(-1, 0.45, 0.24)], look.skins[0]);
      return;
    case 'shield':
      for (let i = 0; i < 3; i++)
        rod(
          sink,
          [
            { x: x + 0.45 * Math.cos(i * 2.1), y: y + 0.45 * Math.sin(i * 2.1), z: 0 },
            { x, y, z: 1.6 },
          ],
          0.025,
          0.02,
          3,
          look.post,
        );
      sheet(
        Array.from({ length: 10 }, (_, i) => ({ x: x + 0.28 * Math.cos((i / 10) * 6.283), y: y - 0.22, z: 1.15 + 0.28 * Math.sin((i / 10) * 6.283) })),
        look.paint,
      );
      return;
    case 'cart': {
      for (const q of [-1, 1])
        for (const [p, z] of [[0, 0]] as const) {
          const wheel = (r: number, w: number): Vertex3[] => Array.from({ length: fine > 2 ? 14 : 8 }, (_, i, all = fine > 2 ? 14 : 8) => at(p + Math.cos((i / all) * 6.283) * r, q * (0.68 + w), 0.62 + z + Math.sin((i / all) * 6.283) * r));
          sheet(wheel(0.62, 0), look.post);
          sheet(wheel(0.46, 0.02), look.dark);
          if (fine > 1) for (let i = 0; i < 4; i++) rod(sink, [at(Math.cos(i * 0.785) * 0.6, q * 0.72, 0.62 + Math.sin(i * 0.785) * 0.6), at(-Math.cos(i * 0.785) * 0.6, q * 0.72, 0.62 - Math.sin(i * 0.785) * 0.6)], 0.035, 0.035, 3, look.post);
          pole([-1, q * 0.5, 0.72], [1.9, q * 0.4, 0.55], 0.05);
        }
      pole([0, -0.74, 0.62], [0, 0.74, 0.62], 0.06);
      const o = at(-0.1, 0, 0);
      block(sink, o.x, o.y, 0.66, 1.9, 1, 0.5, a, look.door);
      // A tilt of felt over the chest.
      for (let i = 0; i < 5; i++) {
        const [p, q] = [(i / 5) * Math.PI, ((i + 1) / 5) * Math.PI];
        sheet([at(-1, Math.cos(p) * 0.52, 1.15 + Math.sin(p) * 0.5), at(0.8, Math.cos(p) * 0.52, 1.15 + Math.sin(p) * 0.5), at(0.8, Math.cos(q) * 0.52, 1.15 + Math.sin(q) * 0.5), at(-1, Math.cos(q) * 0.52, 1.15 + Math.sin(q) * 0.5)], look.skins[0]);
      }
      return;
    }
    case 'horses':
      for (const u of [-1.8, 0, 1.8]) pole([u, 0, 0], [u, 0, 1.75], 0.055);
      pole([-1.9, 0, 1.65], [1.9, 0, 1.65], 0.018, look.trim);
      return;
    case 'banner':
      pole([0, 0, 0], [0, 0, 4.2], 0.05);
      turned(
        sink,
        here,
        [
          [0.05, 3.3],
          [0.24, 3.45],
          [0.2, 3.85],
          [0.06, 4],
        ],
        round,
        look.dark,
      );
      return;
    case 'bin':
      for (let i = 0; i < 4; i++) block(sink, x + 0.5 * Math.cos(i * 1.57 + 0.7), y + 0.5 * Math.sin(i * 1.57 + 0.7), 0, 0.3, 0.3, 0.38, i, look.stone);
      turned(
        sink,
        here,
        [
          [0.72, 0.38],
          [0.76, 1.2],
          [0.7, 1.6],
        ],
        round,
        look.walls[0],
      );
      turned(
        sink,
        here,
        [
          [0.98, 1.5],
          [0.5, 2.05],
          [0.06, 2.5],
        ],
        round,
        look.skins[0],
      );
      return;
    case 'turret':
      turned(
        sink,
        here,
        [
          [1.3, 0],
          [1.1, 2.6],
          [0.85, 4.6],
          [0.62, 5.4],
        ],
        fine > 2 ? 18 : 9,
        look.stone,
      );
      return;
    case 'granary': {
      for (const u of [-0.8, 0.8]) for (const v of [-0.8, 0.8]) pole([u, v, 0], [u, v, 0.9], 0.09);
      block(sink, x, y, 0.85, 2.1, 2.1, 1.35, a, look.walls[0]);
      const roof = [at(-1.4, -1.4, 2.05), at(1.4, -1.4, 2.05), at(1.4, 1.4, 2.05), at(-1.4, 1.4, 2.05)];
      for (let i = 0; i < 4; i++) sink.face([roof[i], roof[(i + 1) % 4], at(0, 0, 3.7)], look.skins[0]);
      sink.face([...roof].reverse(), look.dark);
      return;
    }
    case 'stack':
      // Firewood between two stakes.
      for (let j = 0; j < 4; j++) for (let i = 0; i < 6 - (j % 2); i++) pole([-0.65 + i * 0.25 + (j % 2) * 0.12, -0.45, 0.12 + j * 0.21], [-0.65 + i * 0.25 + (j % 2) * 0.12, 0.45, 0.12 + j * 0.21], 0.11);
      return;
    case 'fire':
      for (let i = 0; i < 8; i++) block(sink, x + 0.42 * Math.cos(i * 0.785), y + 0.42 * Math.sin(i * 0.785), 0, 0.2, 0.24, 0.13 + 0.06 * k(i), i, look.stone);
      sink.face(
        Array.from({ length: 8 }, (_, i) => ({ x: x + 0.34 * Math.cos(i * 0.785), y: y + 0.34 * Math.sin(i * 0.785), z: 0.04 })),
        look.dark,
      );
      for (let i = 0; i < 3; i++) pole([-0.28 * Math.cos(i * 2.1), -0.28 * Math.sin(i * 2.1), 0.06], [0.28 * Math.cos(i * 2.1), 0.28 * Math.sin(i * 2.1), 0.2], 0.05);
      return;
    case 'pit':
      turned(
        sink,
        here,
        [
          [0.75, 0],
          [0.7, 0.16],
          [0.42, 0.32],
        ],
        round,
        look.earth,
      );
      block(sink, x, y, 0.3, 0.7, 0.55, 0.06, a + 0.3, look.post);
      return;
    case 'pots':
      for (let i = 0; i < 3; i++) {
        const r = 0.17 + 0.09 * k(i);
        turned(
          sink,
          at(0.45 * (i - 1), 0.25 * (k(i + 4) - 0.5), 0),
          [
            [r * 0.55, 0],
            [r, r * 0.9],
            [r * 0.85, r * 1.6],
            [r * 0.45, r * 1.95],
            [r * 0.6, r * 2.2],
          ],
          round,
          look.paint,
        );
      }
      return;
    case 'mats':
      for (let i = 0; i < 2; i++) sink.face([at(-0.8 + i * 0.95, -0.6, 0.03), at(0.05 + i * 0.95, -0.6, 0.03), at(0.05 + i * 0.95, 0.6, 0.03), at(-0.8 + i * 0.95, 0.6, 0.03)], look.skins[i % look.skins.length]);
      return;
    case 'eelpot':
      // A long basket for the weir, its mouth wide.
      loft(
        sink,
        Array.from({ length: 8 }, (_, i) => at(0.8, Math.cos((i / 8) * 6.283) * 0.3, 0.3 + Math.sin((i / 8) * 6.283) * 0.3)),
        Array.from({ length: 8 }, (_, i) => at(-0.8, Math.cos((i / 8) * 6.283) * 0.09, 0.12 + Math.sin((i / 8) * 6.283) * 0.09)),
        look.trim,
      );
      return;
    case 'shade': {
      for (const u of [-1.3, 1.3]) for (const v of [-1.7, 1.7]) pole([u, v, 0], [u, v, 2.05], 0.06);
      for (const q of [-1, 1]) sheet([at(q * 1.7, -2.1, 1.95), at(q * 1.7, 2.1, 1.95), at(0, 2.1, 2.75), at(0, -2.1, 2.75)], look.skins[0]);
      // A hammock between two posts.
      for (let i = 0; i < 6; i++) {
        const v = (t: number): number => -1.6 + (3.2 * t) / 6,
          z = (t: number): number => 0.75 + 0.8 * ((2 * t) / 6 - 1) ** 2;
        sheet([at(0.95, v(i), z(i) + 0.1), at(0.95, v(i + 1), z(i + 1) + 0.1), at(1.35, v(i + 1), z(i + 1)), at(1.35, v(i), z(i))], look.cloth);
      }
      return;
    }
  }
}

export function hearthHouse(sink: ShapeSink, plan: HearthPlan, look: HearthLook, detail: keyof typeof HEARTH_DETAIL): void {
  const fine = HEARTH_DETAIL[detail];
  for (const hut of plan.huts) (['gable', 'barrel', 'hull', 'bowed', 'store'].includes(hut.form) ? longHut : roundHut)(sink, hut, plan.people, look, fine);
  for (const f of plan.fences) if (fine > 0 || f.kind === 'drystone') fence(sink, f, plan, look, fine);
  if (fine > 0) for (const g of plan.goods) if (fine > 1 || g[0] === 'pole' || g[0] === 'turret') thing(sink, g, plan, look, fine);
}
