/**
 * A hall of East Asia: a stone base, posts on it, screens of wood between the posts, and the great curved roof that the
 * posts carry. Walls only close what is not a front: white with stepped gables in the south of China, grey brick in the
 * north, lime between dark posts in Korea and Japan. Halls of a compound, shops, temples and gates are the same solid.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { course, curvedRoof, type CurvedRoof, type RoofLook, type RoofSkin } from './curvedRoof';
import { block, loft, type ShapeSink } from './shapeSink';

/** What stands between two posts: a screen down to the floor, a screen over a low wall, open slats, an open shop, a wall. */
export type Bay = 'screen' | 'window' | 'slats' | 'shop' | 'wall' | 'gate';
export interface EasternPlan {
  roof: CurvedRoof;
  /** Height of the stone base; the walls stand on it. */
  base: number;
  /** What carries it: 0 the ground, else the storey under it. */
  from: number;
  /** Walls carried over the roof in steps (southern China), at the two ends. */
  stepped: boolean;
  /** Depth of the open gallery along the front, 0 for none. */
  gallery: number;
  /** Bays along each side: front (-y), right, back, left. An empty list is a blind wall. */
  sides: [Bay[], Bay[], Bay[], Bay[]];
  /** Height of the floor above, 0 when there is none, and its bays. */
  upper: number;
  upperSides: [Bay[], Bay[], Bay[], Bay[]];
  /** Walls of brick hide their posts (China); elsewhere the frame shows. */
  masonry?: boolean;
  /** A tiled ledge over the ground floor on the front, its depth. */
  ledge: number;
  /** Brackets under the eaves: temples and halls of state. */
  brackets: boolean;
  /** A roof of straw: no rows of tiles, a thick edge. */
  thatch?: boolean;
  seed: number;
}
export interface EasternLook extends RoofLook {
  wall: string;
  coping: string;
  post: string;
  wood: string;
  paper: string;
  dark: string;
  gate: string;
  base: string;
  cloth: string;
}
export const EASTERN_DETAIL = { minimal: { fine: 0 }, flat: { fine: 1 }, v2: { fine: 2 }, crafted: { fine: 3 }, ultra: { fine: 4 } } as const;

type At = (u: number, z: number, out?: number) => Vertex3;

function panel(sink: ShapeSink, at: At, u0: number, u1: number, z0: number, z1: number, out: number, material: string): void {
  if (u1 - u0 > 1e-3 && z1 - z0 > 1e-3) sink.face([at(u0, z0, out), at(u1, z0, out), at(u1, z1, out), at(u0, z1, out)], material);
}
/** A board standing out of the wall, with the edges that catch the light. */
function bar(sink: ShapeSink, at: At, u0: number, u1: number, z0: number, z1: number, from: number, to: number, material: string): void {
  panel(sink, at, u0, u1, z0, z1, to, material);
  sink.face([at(u0, z1, to), at(u1, z1, to), at(u1, z1, from), at(u0, z1, from)], material);
  sink.face([at(u0, z0, from), at(u1, z0, from), at(u1, z0, to), at(u0, z0, to)], material);
  sink.face([at(u1, z0, to), at(u1, z0, from), at(u1, z1, from), at(u1, z1, to)], material);
  sink.face([at(u0, z0, from), at(u0, z0, to), at(u0, z1, to), at(u0, z1, from)], material);
}

/** A leaf of lattice: paper or dark behind, a frame, thin bars. */
function lattice(sink: ShapeSink, at: At, u0: number, u1: number, z0: number, z1: number, back: string, look: EasternLook, fine: number, upright: boolean): void {
  panel(sink, at, u0, u1, z0, z1, -0.05, back);
  if (fine < 2) return;
  const f = 0.055,
    w = 0.012;
  panel(sink, at, u0, u0 + f, z0, z1, 0, look.wood);
  panel(sink, at, u1 - f, u1, z0, z1, 0, look.wood);
  panel(sink, at, u0, u1, z0, z0 + f, 0, look.wood);
  panel(sink, at, u0, u1, z1 - f, z1, 0, look.wood);
  if (fine < 3) return;
  const gap = upright ? 0.12 : 0.2,
    n = Math.min(9, Math.round((u1 - u0 - 2 * f) / gap)),
    m = upright ? 2 : Math.min(7, Math.round((z1 - z0) / 0.24));
  for (let i = 1; i < n; i++) {
    const u = u0 + f + ((u1 - u0 - 2 * f) * i) / n;
    panel(sink, at, u - w, u + w, z0 + f, z1 - f, -0.01, look.wood);
  }
  for (let j = 1; j < m; j++) {
    const z = z0 + f + ((z1 - z0 - 2 * f) * j) / m;
    panel(sink, at, u0 + f, u1 - f, z - w, z + w, -0.012, look.wood);
  }
}

function bay(sink: ShapeSink, at: At, kind: Bay, u0: number, u1: number, z0: number, z1: number, look: EasternLook, fine: number, seed: number): void {
  const head = z1 - Math.min(0.42, 0.16 * (z1 - z0)),
    wide = u1 - u0;
  if (kind === 'wall') {
    panel(sink, at, u0, u1, z0, z1, 0, look.wall);
    return;
  }
  if (kind === 'gate') {
    // Two painted leaves in a frame, set into the wall.
    const half = Math.min(0.85, 0.4 * wide),
      c = (u0 + u1) / 2,
      top = Math.min(head, z0 + 2.35);
    panel(sink, at, u0, c - half, z0, z1, 0, look.wall);
    panel(sink, at, c + half, u1, z0, z1, 0, look.wall);
    panel(sink, at, c - half, c + half, top, z1, 0, look.wall);
    panel(sink, at, c - half, c + half, z0, top, -0.28, look.gate);
    for (const [u, turn] of [
      [c - half, 1],
      [c + half, -1],
    ]) {
      const p = [at(u, z0, -0.28), at(u, z0, 0), at(u, top, 0), at(u, top, -0.28)];
      sink.face(turn > 0 ? p : p.reverse(), look.wall);
    }
    sink.face([at(c - half, top, 0), at(c + half, top, 0), at(c + half, top, -0.28), at(c - half, top, -0.28)].reverse(), look.wood);
    if (fine < 2) return;
    sink.opening?.('door', at(c - half, z0), at(c + half, z0), top);
    bar(sink, at, c - half - 0.16, c - half, z0, top + 0.16, 0, 0.06, look.wood);
    bar(sink, at, c + half, c + half + 0.16, z0, top + 0.16, 0, 0.06, look.wood);
    bar(sink, at, c - half, c + half, top, top + 0.16, 0, 0.06, look.wood);
    if (fine > 2) bar(sink, at, c - 0.02, c + 0.02, z0, top, -0.28, -0.26, look.wood);
    return;
  }
  // A narrow light or a board over every opening, under the beam.
  panel(sink, at, u0, u1, head, z1, 0, kind === 'slats' || kind === 'shop' ? look.wood : look.wall);
  if (kind === 'shop') {
    panel(sink, at, u0, u1, z0, head, -0.7, look.dark);
    // Its sides stand behind the posts: on the corner of the house they would share the plane of the next wall.
    for (const [u, turn] of [
      [u0 + 0.1, 1],
      [u1 - 0.1, -1],
    ]) {
      const p = [at(u, z0, -0.7), at(u, z0, 0), at(u, head, 0), at(u, head, -0.7)];
      sink.face(turn > 0 ? p : p.reverse(), look.wood);
    }
    sink.face([at(u0, z0 + 0.02, 0), at(u1, z0 + 0.02, 0), at(u1, z0 + 0.02, -0.7), at(u0, z0 + 0.02, -0.7)], look.wood);
    if (fine < 2) return;
    sink.opening?.('open', at(u0 + 0.1, z0), at(u1 - 0.1, z0), head);
    bar(sink, at, u0 + 0.05 * wide, u0 + 0.62 * wide, z0, z0 + 0.62, -0.4, -0.05, look.wood);
    // A half curtain of plain cloth.
    const cloths = Math.max(2, Math.round(wide / 0.6));
    for (let i = 0; i < cloths; i++) panel(sink, at, u0 + (wide * i) / cloths + 0.015, u0 + (wide * (i + 1)) / cloths - 0.015, head - 0.5, head, 0.02, look.cloth);
    return;
  }
  const sill = kind === 'window' ? z0 + 0.38 * (head - z0) : z0,
    leaves = Math.max(kind === 'slats' ? 1 : 2, Math.round(wide / (kind === 'slats' ? 1.1 : 0.72))),
    back = kind === 'slats' ? look.dark : look.paper;
  // Between its posts.
  sink.opening?.('window', at(u0 + 0.1, sill), at(u1 - 0.1, sill), head);
  if (kind === 'window') {
    panel(sink, at, u0, u1, z0, sill, 0, look.wall);
    if (fine > 1) bar(sink, at, u0, u1, sill - 0.06, sill, 0, 0.05, look.wood);
  }
  for (let i = 0; i < leaves; i++) {
    const [a, b] = [u0 + (wide * i) / leaves, u0 + (wide * (i + 1)) / leaves],
      // The leaves of a screen have a board at their foot.
      foot = kind === 'screen' ? z0 + 0.3 * (head - z0) : sill;
    if (kind === 'screen') {
      panel(sink, at, a, b, z0, foot, 0, look.wood);
      if (fine > 2) bar(sink, at, a + 0.09, b - 0.09, z0 + 0.12, foot - 0.08, 0, 0.012, look.wood);
    }
    lattice(sink, at, a, b, foot, head, back, look, fine, kind === 'slats' || (seed + i) % 7 === 3);
  }
}

/** A round post on its stone. */
function post(sink: ShapeSink, x: number, y: number, z0: number, z1: number, r: number, look: EasternLook, fine: number): void {
  const n = fine > 2 ? 10 : 6,
    ring = (k: number, z: number): Vertex3[] => Array.from({ length: n }, (_, i) => ({ x: x + Math.cos((i / n) * 2 * Math.PI) * r * k, y: y + Math.sin((i / n) * 2 * Math.PI) * r * k, z }));
  if (fine > 2) loft(sink, ring(1.5, z0), ring(1.25, z0 + 0.14), look.base);
  loft(sink, ring(1, z0), ring(0.94, z1), look.post);
}

function wallsOf(sink: ShapeSink, plan: EasternPlan, skin: RoofSkin, look: EasternLook, fine: number): void {
  const {
      half: [hx, hy],
      eave,
    } = plan.roof,
    ends = plan.roof.hips === 0,
    room = [
      { x: -hx, y: -hy + plan.gallery },
      { x: hx, y: -hy + plan.gallery },
      { x: hx, y: hy },
      { x: -hx, y: hy },
    ];
  sink.room?.(room, plan.base, plan.upper || eave);
  if (plan.upper) sink.room?.(room, plan.upper, eave);
  for (let side = 0; side < 4; side++) {
    const along = side % 2 ? hy : hx,
      inn = side === 0 ? plan.gallery : 0,
      at: At = (u, z, out = 0) => (side === 0 ? { x: u, y: -hy + inn - out, z } : side === 1 ? { x: hx + out, y: u, z } : side === 2 ? { x: -u, y: hy + out, z } : { x: -hx - out, y: -u, z }),
      shift = side === 1 ? plan.gallery / 2 : side === 3 ? -plan.gallery / 2 : 0,
      [u0, u1] = side % 2 ? [-along + plan.gallery / 2 + shift, along - plan.gallery / 2 + shift] : [-along, along];
    for (const [bays, z0, z1] of plan.upper
      ? ([
          [plan.sides[side], plan.base, plan.upper],
          [plan.upperSides[side], plan.upper, eave],
        ] as const)
      : ([[plan.sides[side], plan.base, eave]] as const)) {
      const kinds = bays.length ? bays : (['wall'] as const),
        size = (u1 - u0) / kinds.length;
      kinds.forEach((kind, i) => bay(sink, at, kind, u0 + size * i, u0 + size * (i + 1), z0, z1, look, fine, plan.seed + i));
      if (!bays.length || fine < 2 || (plan.masonry && kinds.every(kind => kind === 'wall' || kind === 'gate'))) continue;
      // Posts stand a little out of the screens, a beam lies on them.
      for (let i = 0; i <= kinds.length; i++) {
        const u = Math.max(u0 + 0.08, Math.min(u1 - 0.08, u0 + size * i));
        bar(sink, at, u - 0.085, u + 0.085, z0, z1, -0.02, 0.05, look.post);
      }
      bar(sink, at, u0, u1, z1 - 0.2, z1 - 0.02, -0.02, 0.06, look.post);
      if (fine > 2) bar(sink, at, u0, u1, z0, z0 + 0.1, -0.02, 0.05, look.post);
    }
    if (!(side % 2) || !ends) continue;
    // The gable, up to the hanging line of the roof.
    const levels = 6,
      over = plan.roof.over[0] / skin.y;
    for (let i = 0; i < levels; i++) {
      const [t0, t1] = [over + ((1 - over) * i) / levels, over + ((1 - over) * (i + 1)) / levels],
        [y0, y1] = [skin.y * (1 - t0), skin.y * (1 - t1)],
        z = (t: number): number => skin.z(t, hx / skin.x) - 0.1;
      if (!i) panel(sink, at, -hy, hy, eave - 0.01, Math.max(eave, z(t0)), 0, look.wall);
      sink.face([at(-y0, z(t0)), at(y0, z(t0)), at(y1, z(t1)), at(-y1, z(t1))], look.wall);
    }
  }
}

/** The fire wall of the south: white, rising over the roof in level steps, each with its own small tiled coping. */
function steppedWall(sink: ShapeSink, plan: EasternPlan, skin: RoofSkin, end: number, look: EasternLook, fine: number): void {
  const [hx, hy] = plan.roof.half,
    thick = 0.3,
    x = end * (hx + 0.02),
    reach = hy + Math.min(0.55, plan.roof.over[0]),
    steps = hy > 3.4 ? 3 : 2,
    top = skin.z(1, 1) + 0.55,
    low = skin.z(0, 1) + 0.5,
    box = (y0: number, y1: number, z0: number, z1: number, out: number, m: string): void => {
      const ring = (z: number): Vertex3[] => [
        { x: x + (end < 0 ? -thick - out : -out), y: y0, z },
        { x: x + (end < 0 ? out : thick + out), y: y0, z },
        { x: x + (end < 0 ? out : thick + out), y: y1, z },
        { x: x + (end < 0 ? -thick - out : -out), y: y1, z },
      ];
      loft(sink, ring(z0), ring(z1), m);
      sink.face(ring(z1), m);
      sink.face(ring(z0).reverse(), m);
    };
  for (let i = 0; i < steps; i++) {
    // The middle step is the widest; the others share what is left.
    const y1 = reach * (1 - i / (steps + 0.35)),
      y0 = i + 1 < steps ? reach * (1 - (i + 1) / (steps + 0.35)) : 0,
      z = low + ((top - low) * i) / Math.max(1, steps - 1);
    for (const s of i + 1 < steps ? [-1, 1] : [0]) {
      const [a, b] = s ? [Math.min(s * y0, s * y1), Math.max(s * y0, s * y1)] : [-y1, y1];
      box(a, b, i || Math.abs(a) < hy ? plan.base : plan.base, z, 0, look.wall);
      if (fine < 1) continue;
      // Coping: two slopes of dark tiles, its outer end lifted.
      const over = 0.2,
        lift = fine > 1 ? 0.14 : 0,
        path = (k: number): Vertex3 => {
          const y = a - 0.12 + (b - a + 0.24) * k,
            outer = s ? (s > 0 ? k : 1 - k) : Math.abs(2 * k - 1);
          return { x: x + end * (thick / 2), y, z: z + 0.02 + lift * outer ** 4 };
        };
      const n = fine > 2 ? 6 : 3;
      for (let j = 0; j < n; j++) {
        const [p, q] = [path(j / n), path((j + 1) / n)],
          e = thick / 2 + over;
        sink.face(
          [
            { ...p, x: p.x + e },
            { ...q, x: q.x + e },
            { ...q, z: q.z + 0.26 },
            { ...p, z: p.z + 0.26 },
          ],
          look.tile,
        );
        sink.face(
          [
            { ...q, x: q.x - e },
            { ...p, x: p.x - e },
            { ...p, z: p.z + 0.26 },
            { ...q, z: q.z + 0.26 },
          ],
          look.tile,
        );
        sink.face(
          [
            { ...p, x: p.x - e },
            { ...q, x: q.x - e },
            { ...q, x: q.x + e },
            { ...p, x: p.x + e },
          ],
          look.coping,
        );
      }
      for (const [k, turn] of [
        [0, 1],
        [1, -1],
      ]) {
        const p = path(k),
          e = thick / 2 + over,
          f = [
            { ...p, x: p.x - e },
            { ...p, x: p.x + e },
            { ...p, z: p.z + 0.26 },
          ];
        sink.face(turn > 0 ? f : f.reverse(), look.coping);
      }
      if (fine > 1)
        course(
          sink,
          Array.from({ length: n + 1 }, (_, j) => ({ ...path(j / n), z: path(j / n).z + 0.24 })),
          0.16,
          0.1,
          look.ridge,
        );
    }
  }
}

/** Brackets in two tiers between the beam and the eave, the mark of temples and halls of state. */
function brackets(sink: ShapeSink, plan: EasternPlan, look: EasternLook, fine: number): void {
  const [hx, hy] = plan.roof.half,
    z = plan.roof.eave - 0.62;
  for (let side = 0; side < 4; side++) {
    const along = side % 2 ? hy : hx,
      n = Math.max(2, Math.round((2 * along) / (fine > 2 ? 0.95 : 1.9)));
    for (let i = 0; i <= n; i++) {
      const u = -along + (2 * along * i) / n,
        put = (out: number, z0: number, w: number, d: number, h: number): void => {
          const [x, y] = side === 0 ? [u, -hy - out] : side === 1 ? [hx + out, u] : side === 2 ? [u, hy + out] : [-hx - out, u];
          block(sink, x, y, z0, side % 2 ? d : w, side % 2 ? w : d, h, 0, look.wood);
        };
      put(0.1, z, 0.22, 0.22, 0.16);
      put(0.2, z + 0.18, 0.5, 0.42, 0.13);
      put(0.34, z + 0.33, 0.7, 0.62, 0.13);
    }
  }
}

export function easternHall(sink: ShapeSink, plan: EasternPlan, look: EasternLook, detail: keyof typeof EASTERN_DETAIL): void {
  const { fine } = EASTERN_DETAIL[detail],
    [hx, hy] = plan.roof.half,
    skin = curvedRoof(sink, plan.roof, look, plan.thatch ? Math.min(1, fine) : fine, plan.thatch ? 0.32 : 0.13),
    lip = plan.stepped ? 0 : 0.28,
    foot = (z: number, k: number): Vertex3[] => [
      { x: -hx - k, y: -hy - k, z },
      { x: hx + k, y: -hy - k, z },
      { x: hx + k, y: hy + k, z },
      { x: -hx - k, y: hy + k, z },
    ];
  if (plan.base > plan.from) {
    loft(sink, foot(plan.from ? plan.from : -1, lip), foot(plan.base, lip), look.base);
    sink.face(foot(plan.base, lip), look.base);
    const front = plan.sides[0].length;
    if (fine > 1 && front && plan.base > 0.25 && !plan.from) {
      // Steps before the middle bay.
      const n = Math.round(plan.base / 0.17),
        wide = (2 * hx) / front;
      for (let i = 1; i < n; i++) block(sink, 0, -hy - lip - 0.15 * (n - i) + 0.02, 0, wide, 0.3 * (n - i), (plan.base * i) / n, 0, look.base);
    }
  }
  wallsOf(sink, plan, skin, look, fine);
  if (plan.gallery && plan.sides[0].length) {
    const n = plan.sides[0].length;
    for (let i = 0; i <= n; i++) post(sink, -hx + 0.16 + ((2 * hx - 0.32) * i) / n, -hy + 0.14, plan.base, plan.roof.eave, 0.13, look, fine);
    const at: At = (u, z, out = 0) => ({ x: u, y: -hy + 0.14 - out, z });
    if (fine > 1) bar(sink, at, -hx, hx, plan.roof.eave - 0.3, plan.roof.eave - 0.06, -0.06, 0.06, look.post);
    // The ceiling of the gallery.
    sink.face(
      [
        { x: -hx, y: -hy + plan.gallery, z: plan.roof.eave - 0.03 },
        { x: hx, y: -hy + plan.gallery, z: plan.roof.eave - 0.03 },
        { x: hx, y: -hy, z: plan.roof.eave - 0.03 },
        { x: -hx, y: -hy, z: plan.roof.eave - 0.03 },
      ],
      look.under,
    );
  }
  if (plan.ledge && plan.upper) {
    const z = plan.upper,
      n = fine > 2 ? 4 : 2,
      line = (t: number): [number, number] => [-hy + plan.gallery - plan.ledge * (1 - t), z - 0.16 + 0.42 * plan.ledge * (0.75 * t + 0.25 * t * t)];
    for (let i = 0; i < n; i++) {
      const [y0, z0] = line(i / n),
        [y1, z1] = line((i + 1) / n);
      sink.face(
        [
          { x: -hx - 0.05, y: y0, z: z0 },
          { x: hx + 0.05, y: y0, z: z0 },
          { x: hx + 0.05, y: y1, z: z1 },
          { x: -hx - 0.05, y: y1, z: z1 },
        ],
        look.tile,
      );
    }
    const [y0, z0] = line(0),
      [y1] = line(1),
      p = (x: number, y: number, h: number): Vertex3 => ({ x, y, z: h });
    sink.face([p(-hx - 0.05, y0, z0 - 0.1), p(hx + 0.05, y0, z0 - 0.1), p(hx + 0.05, y0, z0), p(-hx - 0.05, y0, z0)], look.edge);
    sink.face([p(-hx - 0.05, y1, z0 - 0.1), p(hx + 0.05, y1, z0 - 0.1), p(hx + 0.05, y0, z0 - 0.1), p(-hx - 0.05, y0, z0 - 0.1)], look.under);
  }
  if (plan.brackets && fine > 1) brackets(sink, plan, look, fine);
  if (plan.stepped) for (const end of [-1, 1]) steppedWall(sink, plan, skin, end, look, fine);
}
