/**
 * Long homes under one roof: the carved porch of the Māori, the wide low gable of the Haida, the barrel of bark of the
 * Iroquois, the hull of palm of the Guaraní, the bowed hall of the Norse. Each is a section carried along its length.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import type { HearthLook, HearthPeople, Hut } from './hutRound';
import { draw, pick } from './modernCells';
import type { ShapeSink } from './shapeSink';
import { rod } from './shell';

/** The frame of a long home: `u` across it, `v` along it towards its front, z up. */
export class Hall<H extends Pick<Hut, 'at' | 'turn' | 'seed'> = Hut> {
  private readonly c: number;
  private readonly s: number;
  constructor(
    readonly sink: ShapeSink,
    readonly hut: H,
    readonly fine: number,
  ) {
    this.c = Math.cos(hut.turn);
    this.s = Math.sin(hut.turn);
  }
  at(u: number, v: number, z: number): Vertex3 {
    const { at } = this.hut;
    return { x: at[0] + this.c * v - this.s * u, y: at[1] + this.s * v + this.c * u, z };
  }
  /** The walls of its one storey, given across and along. */
  room(walls: readonly (readonly [number, number])[], top: number, single = true): void {
    this.sink.room?.(
      walls.map(([u, v]) => this.at(u, v, 0)),
      0,
      top,
      { single },
    );
  }
  box4(w: number, v0: number, v1: number): [number, number][] {
    return [
      [-w, v0],
      [w, v0],
      [w, v1],
      [-w, v1],
    ];
  }
  /** A face that looks away from a point inside. */
  out(points: readonly (readonly [number, number, number])[], from: readonly [number, number, number], material: string): void {
    const [a, b, c] = [points[0], points[1], points[2]],
      e = [0, 1, 2].map(i => b[i] - a[i]),
      f = [0, 1, 2].map(i => c[i] - b[i]),
      // (u, v, z) is left-handed in the yard's frame.
      n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]],
      m = [0, 1, 2].map(i => points.reduce((t, p) => t + p[i], 0) / points.length - from[i]),
      q = points.map(p => this.at(...(p as [number, number, number])));
    this.sink.face(n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0 ? q : q.reverse(), material);
  }
  /** A beam with square edges between two opposite corners. */
  box(u0: number, v0: number, z0: number, u1: number, v1: number, z1: number, material: string): void {
    const m: [number, number, number] = [(u0 + u1) / 2, (v0 + v1) / 2, (z0 + z1) / 2],
      p = (i: number, j: number, k: number): [number, number, number] => [i ? u1 : u0, j ? v1 : v0, k ? z1 : z0];
    for (const k of [0, 1]) {
      this.out([p(0, 0, k), p(1, 0, k), p(1, 1, k), p(0, 1, k)], m, material);
      this.out([p(0, k, 0), p(1, k, 0), p(1, k, 1), p(0, k, 1)], m, material);
      this.out([p(k, 0, 0), p(k, 1, 0), p(k, 1, 1), p(k, 0, 1)], m, material);
    }
  }
  /** A board of some width and thickness from one point of a front to another. */
  board(v: number, a: [number, number], b: [number, number], wide: number, thick: number, material: string): void {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
      [p, q] = [(-(b[1] - a[1]) / l) * wide, ((b[0] - a[0]) / l) * wide],
      ring: [number, number][] = [a, b, [b[0] + p, b[1] + q], [a[0] + p, a[1] + q]],
      mid: [number, number, number] = [(a[0] + b[0] + p) / 2, v, (a[1] + b[1] + q) / 2];
    for (const s of [-1, 1])
      this.out(
        ring.map(([u, z]) => [u, v + (s * thick) / 2, z] as const),
        mid,
        material,
      );
    for (let i = 0; i < 4; i++) {
      const [c, d] = [ring[i], ring[(i + 1) % 4]];
      this.out(
        [
          [c[0], v - thick / 2, c[1]],
          [d[0], v - thick / 2, d[1]],
          [d[0], v + thick / 2, d[1]],
          [c[0], v + thick / 2, c[1]],
        ],
        mid,
        material,
      );
    }
  }
  pole(a: [number, number, number], b: [number, number, number], r: number, material: string, r1 = r * 0.8): void {
    rod(this.sink, [this.at(...a), this.at(...b)], r, r1, this.fine > 2 ? 6 : 4, material);
  }
  /** A dark way in with its frame, in a front at `v`. */
  door(u: number, v: number, wide: number, tall: number, look: HearthLook, size = 0.12, frame = look.post): void {
    const h = wide / 2,
      s = Math.sign(v) || 1;
    this.sink.opening?.('door', this.at(u - h, v, 0), this.at(u + h, v, 0), tall);
    this.out(
      [
        [u - h, v + s * 0.02, 0.05],
        [u + h, v + s * 0.02, 0.05],
        [u + h, v + s * 0.02, tall],
        [u - h, v + s * 0.02, tall],
      ],
      [u, v - s, 1],
      look.dark,
    );
    if (this.fine < 2) return;
    for (const k of [-1, 1]) this.box(u + k * h, v - s * 0.05, 0, u + k * (h + size), v + s * 0.08, tall, frame);
    this.box(u - h - size, v - s * 0.05, tall, u + h + size, v + s * 0.1, tall + size, frame);
  }
}

/** A gabled body: long walls, both gables, two slopes with their thickness. */
interface Gable {
  half: [number, number];
  wall: number;
  ridge: number;
  /** Past the walls: at the eaves, at the front, at the back. */
  over: [number, number, number];
  thick: number;
  /** How far the front wall stands back under the roof. */
  porch: number;
}
function gable(h: Hall, g: Gable, look: HearthLook, skin: (row: number, bay: number) => string, rows: number): void {
  const [w, l] = g.half,
    { wall, ridge, thick } = g,
    pitch = (ridge - wall) / w,
    [side, front, back] = g.over,
    mat = pick(look.walls, draw(h.hut.seed, 2)),
    inner: [number, number, number] = [0, 0, wall / 2];
  for (const s of [-1, 1])
    h.out(
      [
        [s * w, -l, 0],
        [s * w, l, 0],
        [s * w, l, wall],
        [s * w, -l, wall],
      ],
      inner,
      mat,
    );
  for (const v of [l - g.porch, -l])
    h.out(
      [
        [-w, v, 0],
        [w, v, 0],
        [w, v, wall],
        [0, v, ridge],
        [-w, v, wall],
      ],
      inner,
      mat,
    );
  if (g.porch)
    for (const s of [-1, 1])
      h.out(
        [
          [s * w, l - g.porch, 0],
          [s * w, l, 0],
          [s * w, l, wall],
          [s * w, l - g.porch, wall],
        ],
        [s * 2 * w, l, 1],
        mat,
      );
  const [v0, v1] = [-l - back, l + front],
    bays = h.fine > 2 ? Math.max(1, Math.round((v1 - v0) / 1.5)) : 1;
  for (const s of [-1, 1]) {
    const at = (k: number, lift = 0): [number, number] => [s * (w + side) * (1 - k), wall - side * pitch + (ridge - wall + side * pitch) * k + lift];
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < bays; i++) {
        const [a, b] = [at(j / rows, thick), at((j + 1) / rows, thick - (h.fine > 2 && j + 1 < rows ? 0.03 : 0))],
          [p, q] = [v0 + ((v1 - v0) * i) / bays, v0 + ((v1 - v0) * (i + 1)) / bays];
        h.out(
          [
            [a[0], p, a[1]],
            [a[0], q, a[1]],
            [b[0], q, b[1]],
            [b[0], p, b[1]],
          ],
          inner,
          skin(j, i),
        );
      }
    const [low, top] = [at(0), at(1)],
      [low2, top2] = [at(0, thick), at(1, thick)];
    h.out(
      [
        [low[0], v0, low[1]],
        [low[0], v1, low[1]],
        [low2[0], v1, low2[1]],
        [low2[0], v0, low2[1]],
      ],
      inner,
      look.trim,
    );
    h.out(
      [
        [low[0], v0, low[1]],
        [low[0], v1, low[1]],
        [top[0], v1, top[1]],
        [top[0], v0, top[1]],
      ],
      [0, 0, ridge + 9],
      look.dark,
    );
    for (const v of [v0, v1])
      h.out(
        [
          [low[0], v, low[1]],
          [top[0], v, top[1]],
          [top2[0], v, top2[1]],
          [low2[0], v, low2[1]],
        ],
        inner,
        look.trim,
      );
  }
}

function maori(h: Hall, look: HearthLook): void {
  const { hut, fine } = h,
    [w, l] = hut.half,
    ridge = hut.wall + hut.rise,
    porch = 0.55 + 1.3 * Math.max(0, hut.rank > 0.9 ? l / 2.3 - 1 : 0) * 0.6,
    grand = l > 3.4 && hut.rank > 0.9;
  gable(h, { half: [w, l], wall: hut.wall, ridge, over: [0.28, 0.12, 0.15], thick: 0.16, porch: Math.min(porch, 1.9) }, look, (j, i) => pick(look.skins, draw(hut.seed, i, j)), fine > 2 ? 4 : 2);
  if (fine < 1) return;
  const v = l + 0.12,
    f = l - Math.min(porch, 1.9);
  h.room(h.box4(w, -l, f), ridge);
  h.sink.opening?.('window', h.at(0.34 * w, f, 0.55), h.at(0.34 * w + 0.6, f, 0.55), 0.95);
  h.door(-0.16 * w, f, 0.62, Math.min(1.25, hut.wall + 0.3), look, 0.1, look.paint);
  h.out(
    [
      [0.34 * w, f + 0.02, 0.55],
      [0.34 * w + 0.6, f + 0.02, 0.55],
      [0.34 * w + 0.6, f + 0.02, 0.95],
      [0.34 * w, f + 0.02, 0.95],
    ],
    [0, 0, 1],
    look.dark,
  );
  // Gable boards, their arms reaching past the eaves, on two uprights.
  const over = 0.45,
    pitch = hut.rise / w;
  for (const s of [-1, 1]) {
    h.board(v + 0.04, s > 0 ? [w + over, hut.wall - over * pitch] : [0, ridge], s > 0 ? [0, ridge] : [-w - over, hut.wall - over * pitch], -0.26, 0.07, look.paint);
    h.box(s * (w - 0.02), v - 0.02, 0, s * (w + 0.18), v + 0.08, hut.wall + 0.02, look.paint);
    if (fine > 2) {
      // Carving, as the eye reads it from the yard: notches along the boards.
      const n = grand ? 9 : 5;
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n,
          u = s * (w + over) * (1 - k),
          z = hut.wall - over * pitch + (hut.rise + over * pitch) * k + 0.13;
        h.box(u - 0.05, v + 0.07, z - 0.06, u + 0.05, v + 0.1, z + 0.06, i % 2 ? look.second : look.trim);
      }
      for (let i = 0; i < 4; i++) h.box(s * (w + 0.02), v + 0.08, 0.15 + i * 0.25 * hut.wall, s * (w + 0.14), v + 0.11, 0.3 + i * 0.25 * hut.wall, i % 2 ? look.second : look.trim);
    }
  }
  if (!grand) return;
  // The mask at the meeting of the boards, the ancestor above it, the post that carries the ridge.
  h.box(-0.16, v - 0.05, ridge - 0.12, 0.16, v + 0.14, ridge + 0.34, look.paint);
  h.pole([0, v, ridge + 0.3], [0, v + 0.05, ridge + 0.95], 0.1, look.paint, 0.07);
  if (fine > 2) {
    for (const s of [-1, 1]) h.pole([s * 0.1, v + 0.08, ridge + 0.72], [s * 0.2, v + 0.1, ridge + 0.5], 0.035, look.paint);
    h.pole([0, f + 0.35, 0], [0, f + 0.35, ridge - 0.1], 0.1, look.paint);
    h.box(-w, v - 0.16, 0, w, v - 0.06, 0.22, look.post);
  }
}

/** The raised store: a small carved gable on four posts no rat can climb. */
function store(h: Hall, look: HearthLook): void {
  const { hut, fine } = h,
    [w, l] = hut.half,
    low = hut.wall - 1.05;
  for (const u of [-0.7, 0.7]) for (const v of [-0.7, 0.7]) h.pole([u * w, v * l, 0], [u * w, v * l, low], 0.1, look.post, 0.14);
  h.box(-w - 0.15, -l - 0.1, low, w + 0.15, l + 0.45, low + 0.12, look.post);
  const z = low + 0.12,
    mat = look.walls[0],
    ridge = hut.wall + hut.rise;
  for (const s of [-1, 1])
    h.out(
      [
        [s * w, -l, z],
        [s * w, l, z],
        [s * w, l, hut.wall],
        [s * w, -l, hut.wall],
      ],
      [0, 0, z + 0.4],
      mat,
    );
  for (const v of [-l, l])
    h.out(
      [
        [-w, v, z],
        [w, v, z],
        [w, v, hut.wall],
        [0, v, ridge],
        [-w, v, hut.wall],
      ],
      [0, 0, z + 0.4],
      v > 0 ? look.paint : mat,
    );
  for (const s of [-1, 1]) {
    const k = hut.rise / w;
    for (const [lift, from] of [
      [0.12, 0],
      [0, 99],
    ] as const)
      h.out(
        [
          [s * (w + 0.3), -l - 0.15, hut.wall - 0.3 * k + lift],
          [s * (w + 0.3), l + 0.35, hut.wall - 0.3 * k + lift],
          [0, l + 0.35, ridge + lift],
          [0, -l - 0.15, ridge + lift],
        ],
        [0, 0, from],
        from ? look.dark : look.skins[0],
      );
    if (fine > 1) h.board(l + 0.38, s > 0 ? [w + 0.42, hut.wall - 0.42 * k] : [0, ridge], s > 0 ? [0, ridge] : [-w - 0.42, hut.wall - 0.42 * k], -0.17, 0.05, look.paint);
  }
  if (fine > 1)
    h.out(
      [
        [-0.2, l + 0.02, z + 0.1],
        [0.2, l + 0.02, z + 0.1],
        [0.2, l + 0.02, z + 0.62],
        [-0.2, l + 0.02, z + 0.62],
      ],
      [0, 0, z],
      look.dark,
    );
}

function haida(h: Hall, look: HearthLook): void {
  const { hut, fine } = h,
    [w, l] = hut.half,
    ridge = hut.wall + hut.rise,
    pitch = hut.rise / w;
  gable(h, { half: [w, l], wall: hut.wall, ridge, over: [0.55, 0.45, 0.45], thick: 0.14, porch: 0 }, look, (j, i) => pick(look.skins, draw(hut.seed, i, j)), fine > 2 ? 3 : 1);
  if (fine < 1) return;
  h.room(h.box4(w, -l, l), ridge);
  const roofAt = (u: number): number => ridge - Math.abs(u) * pitch + 0.14;
  for (const v of [l, -l]) {
    const s = Math.sign(v);
    // Corner posts as thick as a man, the long plates that cross them, planks of the whole height.
    for (const u of [-1, 1]) h.box(u * (w - 0.16), v - s * 0.1, 0, u * (w + 0.3), v + s * 0.3, hut.wall + 0.05, look.post);
    for (const u of [-1, 1]) h.board(v + s * 0.3, u > 0 ? [w + 0.55, hut.wall - 0.55 * pitch] : [0, ridge], u > 0 ? [0, ridge] : [-w - 0.55, hut.wall - 0.55 * pitch], -0.34, 0.1, look.post);
    if (fine < 2) continue;
    const n = Math.round((2 * w) / (fine > 2 ? 0.62 : 1.2));
    for (let i = 0; i < n; i++) {
      const u0 = -w + (2 * w * i) / n + 0.02,
        u1 = -w + (2 * w * (i + 1)) / n - 0.02,
        mid = (u0 + u1) / 2;
      if (v > 0 && Math.abs(mid) < 0.55) continue;
      h.out(
        [
          [u0, v + s * (0.05 + 0.03 * (i % 2)), 0],
          [u1, v + s * (0.05 + 0.03 * (i % 2)), 0],
          [u1, v + s * (0.05 + 0.03 * (i % 2)), roofAt(u1) - 0.3],
          [u0, v + s * (0.05 + 0.03 * (i % 2)), roofAt(u0) - 0.3],
        ],
        [0, 0, 1],
        pick(look.walls, draw(hut.seed, i, 4)),
      );
    }
  }
  h.door(0, l + 0.1, 0.95, 1.6, look, 0.14);
  if (fine < 2) return;
  // Loose planks on the roof, held by poles and stones; the shutter over the smoke hole.
  for (const s of [-1, 1])
    for (const k of [0.34, 0.74]) {
      const u = s * w * k;
      h.pole([u, -l - 0.3, roofAt(u) + 0.07], [u, l + 0.3, roofAt(u) + 0.07], 0.07, look.post);
      if (fine > 2)
        for (let i = 0; i < 5; i++) {
          const v = -l + (2 * l * (i + 0.5 + 0.4 * (draw(hut.seed, i, s + k * 9) - 0.5))) / 5;
          h.box(u - 0.16, v - 0.2, roofAt(u) + 0.02, u + 0.14, v + 0.18, roofAt(u) + 0.26, look.stone);
        }
    }
  h.out(
    [
      [-0.7, -0.7, ridge + 0.17],
      [0.7, -0.7, ridge + 0.17],
      [0.7, 0.7, ridge + 0.17],
      [-0.7, 0.7, ridge + 0.17],
    ],
    [0, 0, 0],
    look.dark,
  );
  h.out(
    [
      [-0.95, 0.75, ridge + 0.15],
      [0.95, 0.75, ridge + 0.15],
      [0.95, 0.35, ridge + 1.05],
      [-0.95, 0.35, ridge + 1.05],
    ],
    [0, 0, 0],
    look.walls[0],
  );
  h.out(
    [
      [-0.95, 0.75, ridge + 0.15],
      [0.95, 0.75, ridge + 0.15],
      [0.95, 0.35, ridge + 1.05],
      [-0.95, 0.35, ridge + 1.05],
    ],
    [0, 9, ridge],
    look.walls[0],
  );
}

/** A section carried along the hall: points across it at each station. */
type Section = (v: number) => [number, number][];
function carry(h: Hall, stations: number[], section: Section, skin: (i: number, j: number) => string): void {
  for (let i = 0; i + 1 < stations.length; i++) {
    const [v, w] = [stations[i], stations[i + 1]],
      [p, q] = [section(v), section(w)];
    for (let j = 0; j + 1 < p.length; j++)
      h.out(
        [
          [p[j][0], v, p[j][1]],
          [q[j][0], w, q[j][1]],
          [q[j + 1][0], w, q[j + 1][1]],
          [p[j + 1][0], v, p[j + 1][1]],
        ],
        [0, (v + w) / 2, 0.3],
        skin(i, j),
      );
  }
}
const even = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);

function barrel(h: Hall, look: HearthLook): void {
  const { hut, fine } = h,
    [w, l] = hut.half,
    arcs = [3, 5, 6, 8, 10][fine],
    grow = (k: number): [number, number][] => [
      [-w - k, 0],
      [-w - k, hut.wall],
      ...Array.from({ length: arcs - 1 }, (_, i): [number, number] => {
        const a = Math.PI * (1 - (i + 1) / arcs);
        return [Math.cos(a) * (w + k), hut.wall + Math.sin(a) ** 0.9 * (hut.rise + k)];
      }),
      [w + k, hut.wall],
      [w + k, 0],
    ],
    bays = fine > 1 ? Math.round((2 * l) / 1.25) : 1,
    stations = even(-l, l, bays);
  carry(
    h,
    stations,
    () => grow(0),
    (i, j) => pick(look.skins, draw(hut.seed, i, j)),
  );
  for (const v of [-l, l]) {
    h.out(
      grow(0).map(([u, z]) => [u, v, z] as const),
      [0, 0, 1],
      look.skins[1],
    );
    if (fine < 2) continue;
    // Sheets of bark on the end wall, lashed between poles.
    const s = Math.sign(v) * 0.03,
      head = (u: number): number => hut.wall + Math.sqrt(Math.max(0, 1 - (u / w) ** 2)) ** 0.9 * hut.rise;
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 3; j++) {
        const [a, b] = [-w + (w * i) / 3 + 0.02, -w + (w * (i + 1)) / 3 - 0.02],
          z = (u: number, k: number): number => 2.1 + (head(u) - 2.1) * k;
        h.out(
          [
            [a, v + s, z(a, j / 3)],
            [b, v + s, z(b, j / 3)],
            [b, v + s, z(b, (j + 1) / 3)],
            [a, v + s, z(a, (j + 1) / 3)],
          ],
          [0, 0, 1],
          pick(look.skins, draw(hut.seed, i + 40, j)),
        );
      }
    for (let i = 1; i < 6; i++) h.pole([-w + (w * i) / 3, v + 2 * s, 0], [-w + (w * i) / 3, v + 2 * s, head(-w + (w * i) / 3)], 0.035, look.post);
  }
  if (fine < 1) return;
  h.room(h.box4(w, -l, l), hut.wall + hut.rise);
  // The porch at each end, flat-roofed, where the maize hangs and the wood is kept.
  for (const s of [-1, 1]) {
    const v = s * l,
      q = s * (l + 1.5);
    h.out(
      [
        [-w * 0.72, v, 2.15],
        [w * 0.72, v, 2.15],
        [w * 0.72, q, 1.85],
        [-w * 0.72, q, 1.85],
      ],
      [0, v, 0],
      look.skins[0],
    );
    h.out(
      [
        [-w * 0.72, v, 2.15],
        [w * 0.72, v, 2.15],
        [w * 0.72, q, 1.85],
        [-w * 0.72, q, 1.85],
      ],
      [0, v, 9],
      look.dark,
    );
    for (const u of [-1, 0.28, -0.28, 1]) h.pole([u * w * 0.7, q - s * 0.08, 0], [u * w * 0.7, q - s * 0.08, 1.9], 0.05, look.post);
    for (const u of [-1, 1])
      h.out(
        [
          [u * w * 0.72, v, 0],
          [u * w * 0.72, q, 0],
          [u * w * 0.72, q, 1.85],
          [u * w * 0.72, v, 2.15],
        ],
        [0, v, 1],
        pick(look.skins, draw(hut.seed, u + 3)),
      );
    h.door(0, v, 1.25, 1.75, look, 0.08);
  }
  if (fine < 2) return;
  // Saplings outside hold the bark against those within.
  const posts = even(-l + 0.3, l - 0.3, Math.round(bays / (fine > 2 ? 1 : 2)));
  for (const v of posts) {
    const s = grow(0.05).slice(0, -1);
    rod(
      h.sink,
      [...s, grow(0.05)[arcs + 2]].map(([u, z]) => h.at(u, v, z)),
      0.035,
      0.035,
      fine > 2 ? 4 : 3,
      look.post,
    );
  }
  if (fine > 2)
    for (const j of [1, 3, arcs - 1, arcs + 1]) {
      const [u, z] = grow(0.07)[j];
      h.pole([u, -l, z], [u, l, z], 0.03, look.post, 0.03);
    }
  for (const s of [-1, 1]) h.pole([s * (w + 0.07), -l, 1.1], [s * (w + 0.07), l, 1.1], 0.035, look.post, 0.035);
  // One smoke hole for each pair of families, its sheet of bark pushed up by a pole.
  const top = hut.wall + hut.rise,
    fires = Math.max(1, Math.round((2 * l) / 6.5));
  for (let i = 0; i < fires; i++) {
    const v = -l + (2 * l * (i + 0.5)) / fires;
    h.sink.stack?.(h.at(0, v, 0));
    h.box(-0.45, v - 0.5, top - 0.1, 0.45, v + 0.5, top + 0.06, look.dark);
    for (const s of [-1, 1]) {
      h.pole([s * 0.5, v - 0.55, top - 0.15], [s * 0.5, v - 0.55, top + 0.5], 0.03, look.post, 0.03);
      h.pole([s * 0.5, v + 0.58, top - 0.15], [s * 0.5, v + 0.58, top + 0.13], 0.03, look.post, 0.03);
    }
    for (const from of [0, 99])
      h.out(
        [
          [-0.6, v - 0.6, top + 0.5],
          [0.6, v - 0.6, top + 0.5],
          [0.6, v + 0.65, top + 0.1],
          [-0.6, v + 0.65, top + 0.1],
        ],
        [0, v, from],
        look.skins[2 % look.skins.length],
      );
  }
}

function hull(h: Hall, look: HearthLook): void {
  const { hut, fine } = h,
    [w, l] = hut.half,
    top = hut.rise,
    arcs = [4, 6, 8, 12, 14][fine],
    // Full along the middle, closing round at both ends; the ridge sinks with them.
    near = (v: number): number => Math.max(0, (Math.abs(v) - (l - w)) / w),
    section: Section = v => {
      const k = near(v),
        [a, z] = [w * Math.sqrt(Math.max(0, 1 - k * k)), top * (1 - 0.3 * k ** 2) * Math.sqrt(Math.max(0, 1 - k ** 4))];
      return Array.from({ length: arcs + 1 }, (_, i): [number, number] => {
        const t = (2 * i) / arcs - 1;
        return [a * t * (1.12 - 0.12 * t * t), z * (1 - Math.abs(t) ** 2.1) ** 0.82];
      });
    },
    ends = even(0, 1, [2, 3, 5, 7, 8][fine]),
    stations = [...ends.map(t => -l + w * (1 - Math.cos((t * Math.PI) / 2))), ...even(-l + w, l - w, fine > 1 ? Math.round((2 * (l - w)) / 1.3) : 1).slice(1, -1), ...[...ends].reverse().map(t => l - w * (1 - Math.cos((t * Math.PI) / 2)))];
  carry(h, stations, section, (i, j) => pick(look.skins, draw(hut.seed, i >> 1, j)));
  if (fine < 1) return;
  const foot = (v: number): number => section(v)[arcs][0];
  h.room([...stations.map((v): [number, number] => [foot(v), v]), ...[...stations].reverse().map((v): [number, number] => [-foot(v), v])], top);
  // The mat that covers the ridge, pinned by crossed sticks.
  const long = l - 0.75 * w;
  for (const s of [-1, 1])
    h.out(
      [
        [0, -long, top + 0.16],
        [0, long, top + 0.16],
        [s * 0.55, long, top - 0.08],
        [s * 0.55, -long, top - 0.08],
      ],
      [0, 0, 0],
      look.trim,
    );
  if (fine > 1)
    for (const v of even(-long + 0.4, long - 0.4, Math.round(long * (fine > 2 ? 1.5 : 0.8)))) {
      h.pole([-0.5, v, top - 0.16], [0.28, v, top + 0.5], 0.03, look.post);
      h.pole([0.5, v, top - 0.16], [-0.28, v, top + 0.5], 0.03, look.post);
    }
  // Three low doors: one at each end for all, one in the side for the head of the lineage.
  const mouth = (u: number, v: number, along: boolean, s: number): void => {
    const [a, b, z] = [0.48, 0.85, 1.05];
    const p = (x: number, y: number, k: number): [number, number, number] => (along ? [u + x, v + s * y, k] : [u + s * y, v + x, k]);
    h.sink.opening?.('door', h.at(...p(-a, 0, 0)), h.at(...p(a, 0, 0)), z);
    h.out([p(-a, 0.02, 0), p(a, 0.02, 0), p(a * 0.85, 0.02, z), p(-a * 0.85, 0.02, z)], [0, 0, 0], look.dark);
    for (const q of [-1, 1]) h.out([p(q * (a + 0.12), 0.06, 0), p(q * (a + 0.16), -b, 0), p(q * a, -b, z + 0.5), p(q * a * 0.9, 0.06, z)], [u, v, 0.2], look.skins[0]);
    h.out([p(-a - 0.1, 0.14, z - 0.05), p(a + 0.1, 0.14, z - 0.05), p(a, -b, z + 0.75), p(-a, -b, z + 0.75)], [u, v, 0], look.trim);
    if (fine > 1) for (const q of [-1, 1]) h.pole(p(q * (a + 0.04), 0.1, 0), p(q * a * 0.9, 0.1, z), 0.05, look.post);
  };
  mouth(0, l - 0.02, true, 1);
  mouth(0, -l + 0.02, true, -1);
  mouth(w * 1.0, 0.15 * l, false, 1);
}

function bowed(h: Hall, look: HearthLook): void {
  const { hut, fine } = h,
    [w, l] = hut.half,
    bow = (v: number): number => w * (1 - 0.24 * (v / l) ** 2),
    ridge = (v: number): number => hut.wall + hut.rise * (1 - 0.17 * (v / l) ** 2),
    eave = (v: number): number => hut.wall * (1 - 0.06 * (v / l) ** 2),
    bays = [2, 4, 8, 10, 12][fine],
    stations = even(-l, l, bays),
    rows = [1, 2, 4, 6, 8][fine],
    over = 0.35;
  carry(
    h,
    stations,
    v => [
      [-bow(v), 0],
      [-bow(v), eave(v)],
    ],
    i => pick(look.walls, draw(hut.seed, i)),
  );
  carry(
    h,
    stations,
    v => [
      [bow(v), 0],
      [bow(v), eave(v)],
    ],
    i => pick(look.walls, draw(hut.seed, i, 1)),
  );
  h.room([...stations.map((v): [number, number] => [bow(v), v]), ...[...stations].reverse().map((v): [number, number] => [-bow(v), v])], hut.wall + hut.rise, false);
  const slope = (v: number, s: number, k: number, lift = 0.14): [number, number] => {
    const p = (ridge(v) - eave(v)) / bow(v);
    return [s * (bow(v) + over) * (1 - k), eave(v) - over * p + (ridge(v) - eave(v) + over * p) * k + lift];
  };
  const past = [-l - 0.3, ...stations.slice(1, -1), l + 0.3];
  for (const s of [-1, 1]) {
    for (let j = 0; j < rows; j++)
      carry(
        h,
        past,
        v => [slope(v, s, j / rows), slope(v, s, (j + 1) / rows, 0.14 - (fine > 2 && j + 1 < rows ? 0.035 : 0))],
        i => pick(look.skins, draw(hut.seed, i, j)),
      );
    for (let i = 0; i + 1 < past.length; i++) {
      const [a, b] = [past[i], past[i + 1]],
        [p, q, r, t] = [slope(a, s, 0, 0), slope(b, s, 0, 0), slope(b, s, 1, 0), slope(a, s, 1, 0)];
      h.out(
        [
          [p[0], a, p[1]],
          [q[0], b, q[1]],
          [r[0], b, r[1]],
          [t[0], a, t[1]],
        ],
        [0, a, 99],
        look.dark,
      );
      h.out(
        [
          [p[0], a, p[1]],
          [q[0], b, q[1]],
          [q[0], b, q[1] + 0.14],
          [p[0], a, p[1] + 0.14],
        ],
        [0, a, 1],
        look.trim,
      );
    }
  }
  for (const v of [-l, l]) {
    const s = Math.sign(v);
    h.out(
      [
        [-bow(v), v, 0],
        [bow(v), v, 0],
        [bow(v), v, eave(v)],
        [0, v, ridge(v)],
        [-bow(v), v, eave(v)],
      ],
      [0, 0, 1],
      look.walls[0],
    );
    if (fine < 1) continue;
    const e = v + s * 0.32;
    for (const u of [-1, 1]) {
      const [p, q] = [slope(e, 1, 0, 0.14), slope(e, 1, 1, 0.14)];
      // Barge boards that cross and go on above the ridge.
      const tip: [number, number] = [-0.32, q[1] + 0.42];
      h.board(e, u > 0 ? [p[0], p[1]] : [-tip[0], tip[1]], u > 0 ? [tip[0], tip[1]] : [-p[0], p[1]], -0.24, 0.07, look.post);
    }
    h.door(0, v, 1.05, 1.85, look, 0.14);
    if (fine > 2) for (let u = -bow(v) + 0.3; u < bow(v); u += 0.42) if (Math.abs(u) > 0.75) h.box(u - 0.02, v, 0, u + 0.02, v + s * 0.035, eave(v) + (1 - Math.abs(u) / bow(v)) * (ridge(v) - eave(v)) - 0.1, look.post);
  }
  if (fine < 2) return;
  // Posts that lean on the walls from outside, one for each bay.
  const posts = even(-l + 0.5, l - 0.5, Math.round((2 * l) / (fine > 2 ? 1.5 : 2.6)));
  for (const s of [-1, 1])
    for (const v of posts) {
      if (Math.abs(v - s * 0.22 * l) < 0.95) continue;
      h.pole([s * (bow(v) + 0.95), v, 0], [s * (bow(v) + 0.04), v, eave(v) - 0.12], 0.09, look.post);
      if (fine > 2) h.box(s * (bow(v) - 0.02), v - 0.07, 0, s * (bow(v) + 0.07), v + 0.07, eave(v), look.post);
    }
  // Two side doors under small porches, across from one another.
  for (const s of [-1, 1]) {
    const v = s * 0.22 * l,
      u = s * bow(v),
      o = u + s * 0.95;
    h.sink.opening?.('door', h.at(u, v - 0.5, 0), h.at(u, v + 0.5, 0), 1.8);
    h.out(
      [
        [u + s * 0.02, v - 0.5, 0],
        [u + s * 0.02, v + 0.5, 0],
        [u + s * 0.02, v + 0.5, 1.8],
        [u + s * 0.02, v - 0.5, 1.8],
      ],
      [0, v, 1],
      look.dark,
    );
    for (const k of [-1, 1]) {
      h.pole([o, v + k * 0.62, 0], [o, v + k * 0.62, 1.75], 0.07, look.post);
      for (const from of [0, 9])
        h.out(
          [
            [u, v + k * 0.85, 1.72],
            [o + s * 0.2, v + k * 0.85, 1.72],
            [o + s * 0.2, v, 2.3],
            [u, v, 2.3],
          ],
          [u, v, from],
          from ? look.dark : look.skins[0],
        );
    }
    h.out(
      [
        [o + s * 0.18, v - 0.8, 1.72],
        [o + s * 0.18, v + 0.8, 1.72],
        [o + s * 0.18, v, 2.26],
      ],
      [u, v, 1.8],
      look.walls[0],
    );
  }
  // The louvre over the hearth.
  const top = ridge(0) + 0.14;
  h.box(-0.32, -0.7, top - 0.2, 0.32, 0.7, top + 0.22, look.dark);
  for (const s of [-1, 1]) for (const e of [-1, 1]) h.pole([s * 0.36, e * 0.74, top - 0.35], [s * 0.36, e * 0.74, top + 0.3], 0.045, look.post, 0.045);
  for (const s of [-1, 1])
    for (const from of [0, 99])
      h.out(
        [
          [s * 0.62, -0.95, top + 0.1],
          [s * 0.62, 0.95, top + 0.1],
          [0, 0.95, top + 0.55],
          [0, -0.95, top + 0.55],
        ],
        [0, 0, from],
        look.skins[0],
      );
}

export function longHut(sink: ShapeSink, hut: Hut, people: HearthPeople, look: HearthLook, fine: number): void {
  const h = new Hall(sink, hut, fine);
  if (hut.form === 'store') store(h, look);
  else if (hut.form === 'barrel') barrel(h, look);
  else if (hut.form === 'hull') hull(h, look);
  else if (hut.form === 'bowed') bowed(h, look);
  else if (people === 'haida') haida(h, look);
  else maori(h, look);
}
