/**
 * Round homes of one room: the grass dome of the Zulu, the thatched cone on a wall of earth, stone or rods, the snow
 * house, the hood of bark over a ring of basalt, and the tents. Each is a skin turned about its middle, then what its
 * people add to it: a net of ropes, smoke flaps, a crown, a pot on the tip.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { draw, pick } from './modernCells';
import { doorway } from './roundHouse';
import { block, loft, type ShapeSink } from './shapeSink';
import { rod } from './shell';
import { turned } from './steepGear';

export interface Hut {
  form: 'dome' | 'cone' | 'snow' | 'sod' | 'stone' | 'chum' | 'tipi' | 'ger' | 'gable' | 'barrel' | 'hull' | 'bowed' | 'store';
  at: [number, number];
  /** Where its door looks, or the front end of a long one. */
  turn: number;
  /** Across it, and along. */
  half: [number, number];
  wall: number;
  rise: number;
  floors: number;
  rank: number;
  seed: number;
}
export type HearthPeople = 'zulu' | 'shona' | 'amhara' | 'celtic' | 'inuit' | 'gunditjmara' | 'nenets' | 'plains' | 'nomad' | 'ordu' | 'maori' | 'haida' | 'iroquois' | 'guarani' | 'norse';
export interface HearthLook {
  walls: string[];
  skins: string[];
  /** Ropes, seams and ridge caps; posts and poles; its one pigment, and a second. */
  trim: string;
  post: string;
  paint: string;
  second: string;
  door: string;
  dark: string;
  stone: string;
  lit: string;
  earth: string;
  cloth: string;
}
const SIDES = [9, 14, 20, 28, 36] as const;
/** How far a hand-built ring strays from its circle. */
const stray = (seed: number, a: number, much: number): number => 1 + much * (Math.sin(2 * a + seed) * 0.5 + Math.sin(3 * a + 1.7 * seed) * 0.3 + Math.sin(5 * a + 2.3 * seed) * 0.2);

class Round {
  readonly n: number;
  constructor(
    readonly sink: ShapeSink,
    readonly hut: Hut,
    readonly fine: number,
    private readonly much: number,
  ) {
    this.n = SIDES[fine];
  }
  /** A point `t` round from the door, `r` from the middle. */
  on(t: number, r: number, z: number): Vertex3 {
    const a = this.hut.turn + t,
      k = r * stray(this.hut.seed, a, this.much);
    return { x: this.hut.at[0] + Math.cos(a) * k, y: this.hut.at[1] + Math.sin(a) * k, z };
  }
  ring(r: number, z: number, n = this.n): Vertex3[] {
    return Array.from({ length: n }, (_, i) => this.on(((i + 0.5) / n) * 2 * Math.PI, r, z));
  }
  skin(profile: readonly (readonly [number, number])[], material: (side: number, level: number) => string, close = true): void {
    const all = profile.map(([r, z]) => this.ring(r, z));
    for (let j = 0; j + 1 < all.length; j++) loft(this.sink, all[j], all[j + 1], side => material(side, j));
    if (close) this.sink.face(all[all.length - 1], material(0, all.length - 1));
  }
  hoop(r: number, z: number, size: number, material: string): void {
    const n = this.n;
    rod(
      this.sink,
      Array.from({ length: n + 1 }, (_, i) => this.on((i / n) * 2 * Math.PI, r, z)),
      size,
      size,
      3,
      material,
    );
  }
  door(out: number, z: number, wide: number, tall: number, look: { frame: string; dark: string; door?: string }, batter = 0): void {
    doorway(this.sink, this.hut, this.hut.turn, out, z, wide, tall, look, this.fine, batter);
  }
  /** Thatch in courses from the eave to the tip; each course hangs a little over the one below. */
  thatch(r: number, eave: number, tip: number, look: HearthLook, hollow = 0.05): void {
    const { fine, sink } = this,
      rows = [1, 2, 4, 6, 8][fine],
      at = (t: number): [number, number] => [r * (1 - t) + 0.07 * t, eave + (tip - eave) * (t - hollow * Math.sin(Math.PI * t))],
      thick = 0.2;
    // The cut edge of the straw, and its dark underside.
    sink.face([...this.ring(r - 0.05, eave - thick)].reverse(), look.dark);
    loft(sink, this.ring(r - 0.05, eave - thick), this.ring(r, eave), look.trim);
    let low = at(0);
    for (let j = 0; j < rows; j++) {
      const high = at((j + 1) / rows),
        lap = fine > 2 && j + 1 < rows ? 0.05 : 0,
        under: [number, number] = [high[0] - lap * 0.3, high[1] - lap];
      this.skin([low, under], side => pick(look.skins, draw(this.hut.seed, Math.floor(side / 3), j)), j + 1 === rows);
      if (lap) loft(sink, this.ring(...under), this.ring(...high), look.trim);
      low = high;
    }
  }
}

/** A net of plaited rope over the straw. */
function net(b: Round, at: (t: number) => [number, number], look: HearthLook): void {
  const hoops = b.fine > 3 ? 5 : 3,
    lines = b.fine > 3 ? 12 : 8;
  for (let j = 1; j <= hoops; j++) {
    const [r, z] = at(j / (hoops + 1));
    b.hoop(r + 0.015, z, 0.018, look.trim);
  }
  for (let i = 0; i < lines; i++) {
    const a = ((i + 0.5) / lines) * 2 * Math.PI;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.3) continue;
    rod(
      b.sink,
      Array.from({ length: 7 }, (_, j) => b.on(a, at(j / 6.4)[0] + 0.015, at(j / 6.4)[1])),
      0.016,
      0.016,
      3,
      look.trim,
    );
  }
}

function grassDome(b: Round, look: HearthLook): void {
  const R = b.hut.half[0],
    H = b.hut.wall + b.hut.rise,
    at = (t: number): [number, number] => [R * Math.cos((t * Math.PI) / 2) ** 0.72, H * Math.sin((t * Math.PI) / 2) ** 0.92],
    rows = [3, 4, 6, 8, 10][b.fine];
  b.skin(
    Array.from({ length: rows + 1 }, (_, j) => {
      const [r, z] = at(j / rows);
      return [Math.max(r, 0.08), z];
    }),
    (side, j) => pick(look.skins, draw(b.hut.seed, Math.floor(side / 2) + (j % 2), j)),
  );
  if (b.fine > 2) net(b, at, look);
  if (b.fine > 0)
    turned(
      b.sink,
      { ...b.on(0, 0, 0), z: 0 },
      [
        [0.16, H - 0.05],
        [0.13, H + 0.12],
        [0.05, H + 0.34],
      ],
      6,
      look.trim,
    );
  // One enters on one's knees, under a plaited hood.
  const [wide, tall] = [0.72, 0.95];
  if (b.fine < 1) return;
  hood(b, R * 0.9, R + 0.28, wide, tall, look.trim, look.dark);
}
/** A low arched passage before the door: outside skin, its edge and the dark within. */
function hood(b: Round, from: number, to: number, wide: number, tall: number, skin: string, dark: string, n = b.fine > 2 ? 8 : 5): void {
  const { hut, sink } = b,
    [c, s] = [Math.cos(hut.turn), Math.sin(hut.turn)],
    p = (out: number, u: number, z: number): Vertex3 => ({ x: hut.at[0] + c * out - s * u, y: hut.at[1] + s * out + c * u, z }),
    arch = (out: number, k: number): Vertex3[] =>
      Array.from({ length: n + 1 }, (_, i) => {
        const a = (i / n) * Math.PI;
        return p(out, Math.cos(a) * (wide / 2 + k), Math.sin(a) ** 0.8 * (tall + k));
      });
  sink.opening?.('door', p(hut.half[0], -wide / 2, 0), p(hut.half[0], wide / 2, 0), tall);
  const [inner, outer, back] = [arch(to, 0), arch(to, 0.16), arch(from, 0.2)];
  for (let i = 0; i < n; i++) {
    sink.face([outer[i], back[i], back[i + 1], outer[i + 1]].reverse(), skin);
    sink.face([outer[i], outer[i + 1], inner[i + 1], inner[i]], skin);
  }
  const deep = arch(to - 0.12, 0);
  for (let i = 0; i < n; i++) sink.face([inner[i], inner[i + 1], deep[i + 1], deep[i]], dark);
  sink.face(deep, dark);
}

/** Height of the living floor of a house of two. */
const UPPER = 2.3;
function coneHouse(b: Round, people: HearthPeople, look: HearthLook): void {
  const { hut, fine, sink } = b,
    R = hut.half[0],
    wall = pick(look.walls, draw(hut.seed, 2)),
    lean = people === 'amhara' ? 0.97 : 1,
    over = people === 'celtic' ? 0.55 : 0.62,
    two = hut.floors > 1,
    eave = hut.wall - 0.08;
  b.skin(
    [
      [R * 1.015, 0],
      [R * 1.005, 0.35],
      [R * lean, hut.wall + 0.15],
    ],
    (_, j) => (j === 0 && people !== 'celtic' ? look.stone : wall),
    false,
  );
  b.thatch(R + over, eave - 0.2, hut.wall + hut.rise, look);
  const tip = { ...b.on(0, 0, 0), z: 0 },
    top = hut.wall + hut.rise;
  if (people === 'amhara')
    turned(
      sink,
      tip,
      [
        [0.17, top - 0.14],
        [0.2, top + 0.08],
        [0.11, top + 0.26],
        [0.13, top + 0.33],
        [0.05, top + 0.5],
      ],
      fine > 2 ? 9 : 5,
      look.paint,
    );
  else
    turned(
      sink,
      tip,
      [
        [0.3, top - 0.28],
        [0.18, top + 0.02],
        [0.09, top + 0.24],
      ],
      fine > 2 ? 9 : 5,
      look.trim,
    );
  if (fine < 1) return;
  const frame = { frame: look.post, dark: look.dark, door: look.door };
  b.door(R * 1.0, 0, people === 'celtic' ? 0.85 : 0.9, Math.min(1.75, eave - 0.1), frame);
  if (two) {
    // The living floor: its door at the head of the stair, a few small lights.
    const turnTo = 2.2,
      up = UPPER;
    sink.room?.(b.ring(R, 0, 20), up, hut.wall + hut.rise, { single: true });
    doorway(sink, hut, hut.turn + turnTo, R * 0.985, up, 0.85, 1.65, frame, fine);
    if (fine > 1) for (const t of [-0.55, 0.55, 3.6, 4.6]) doorway(sink, hut, hut.turn + t, R * 0.985, up + 0.6, 0.42, 0.6, { frame: look.post, dark: look.dark }, Math.min(fine, 2));
    const steps = fine > 1 ? 12 : 6;
    for (let i = 0; i < steps; i++) {
      const t = turnTo - 0.25 - (steps - 1 - i) * (1.45 / steps),
        h = (up * (i + 1)) / steps,
        q = b.on(t, R + 0.42, 0);
      block(sink, q.x, q.y, 0, 0.8, (1.55 / steps) * (R + 0.5), h, hut.turn + t, look.stone);
    }
  }
  if (fine < 2) return;
  const posts = people === 'celtic' ? Math.round(R * 7) : people === 'shona' && hut.rank > 0.9 ? Math.round(R * 4) : 0;
  for (let i = 0; i < posts; i++) {
    const t = 0.3 + ((i + 0.5) / posts) * (2 * Math.PI - 0.6),
      r = people === 'celtic' ? R * 1.01 : R + 0.5;
    rod(sink, [b.on(t, r, 0), b.on(t, r, eave)], people === 'celtic' ? 0.05 : 0.065, 0.05, 4, look.post);
  }
  // Rods woven between the stakes.
  if (people === 'celtic' && fine > 2) for (let z = 0.25; z < hut.wall - 0.3; z += fine > 3 ? 0.22 : 0.45) b.hoop(R * 1.012, z, 0.03, look.trim);
  if (people === 'shona' && fine > 2) b.hoop(R * 1.02, 0.36, 0.06, wall);
}

function snowHouse(b: Round, look: HearthLook): void {
  const { hut, fine, sink } = b,
    R = hut.half[0],
    H = hut.wall + hut.rise,
    sod = hut.form === 'sod',
    at = (t: number): [number, number] => [R * Math.cos((t * Math.PI) / 2) ** 0.85, H * Math.sin((t * Math.PI) / 2)];
  const rows = [3, 4, 5, 7, 8][fine];
  if (sod || fine < 2)
    b.skin(
      Array.from({ length: rows + 1 }, (_, j) => [Math.max(0.12, at(j / rows)[0]), at(j / rows)[1]]),
      (side, j) => pick(sod ? look.skins : look.walls, draw(hut.seed, Math.floor(side / 3), j)),
    );
  else
    // Blocks cut from the drift, laid in a rising spiral; no two in one plane.
    for (let j = 0; j < rows; j++) {
      const [r0, z0] = at(j / rows),
        [r1, z1] = at((j + 1) / rows),
        n = Math.max(5, Math.round((2 * Math.PI * r0) / 0.72));
      for (let i = 0; i < n; i++) {
        const [t0, t1] = [((i + 0.5 * (j % 2)) / n) * 2 * Math.PI, ((i + 1 + 0.5 * (j % 2)) / n) * 2 * Math.PI],
          k = 1 + 0.018 * (draw(hut.seed, i, j) - 0.5),
          lift = (t: number): number => (fine > 2 && j && j + 1 < rows ? (0.1 * t) / (2 * Math.PI) : 0),
          q = [b.on(t0, r0 * k, z0 + lift(t0)), b.on(t1, r0 * k, z0 + lift(t1)), b.on(t1, Math.max(r1, 0.02) * k, z1 + lift(t1)), b.on(t0, Math.max(r1, 0.02) * k, z1 + lift(t0))];
        sink.face(q, pick(look.walls, draw(hut.seed, i + 7, j)));
      }
    }
  if (hut.rank < 0.9 || fine < 1) return;
  // The passage, lower than the floor; the wind does not turn into it.
  const long = R + (sod ? 1.5 : 1.7);
  hood(b, R * 0.75, long, 0.75, 0.85, sod ? look.skins[0] : look.walls[0], look.dark);
  if (sod) {
    // Jawbones of a whale hold the door.
    for (const s of [-1, 1]) {
      const p = b.on(s * 0.17, long + 0.1, 0),
        q = b.on(s * 0.16, long + 0.05, 0.9),
        m = b.on(s * 0.02, long, 1.75);
      rod(sink, [p, q, m], 0.1, 0.05, 5, look.cloth);
    }
    for (let i = 0; i < (fine > 2 ? 9 : 5); i++) {
      const q = b.on(0.7 + i * 0.62, R * 1.02, 0);
      block(sink, q.x, q.y, 0, 0.5, 0.4, 0.28 + 0.15 * draw(hut.seed, i), i, look.stone);
    }
  } else {
    const q = b.on(0, at(0.42)[0] + 0.02, at(0.42)[1]);
    block(sink, q.x, q.y, q.z, 0.08, 0.5, 0.42, hut.turn, look.lit);
  }
}

function barkHood(b: Round, look: HearthLook): void {
  const { hut, fine, sink } = b,
    R = hut.half[0],
    base = hut.wall,
    at = (t: number): [number, number] => [R * 0.96 * Math.cos((t * Math.PI) / 2) ** 0.9, base - 0.1 + (hut.rise + 0.1) * Math.sin((t * Math.PI) / 2)];
  const rows = [3, 3, 4, 5, 6][fine];
  b.skin(
    Array.from({ length: rows + 1 }, (_, j) => [Math.max(0.1, at(j / rows)[0]), at(j / rows)[1]]),
    (side, j) => pick(look.skins, draw(hut.seed, side >> 1, j)),
  );
  // Basalt gathered from the flow, two stones thick, open at the door.
  const n = Math.round(R * (fine > 1 ? 9 : 5)),
    courses = fine > 1 ? 3 : 1;
  for (let j = 0; j < courses; j++)
    for (let i = 0; i < n; i++) {
      const t = 0.34 + ((i + 0.5 * (j % 2)) / n) * (2 * Math.PI - 0.68),
        q = b.on(t, R * (1.03 - 0.02 * j), 0),
        k = draw(hut.seed, i, j);
      block(sink, q.x, q.y, (base / courses) * j - 0.03, 0.42 + 0.12 * k, ((2 * Math.PI * R) / n) * (0.85 + 0.25 * k), base / courses + 0.08 * k, hut.turn + t + 0.2 * (k - 0.5), pick(look.walls, k));
    }
  if (fine < 1) return;
  hood(b, R * 0.7, R + 0.18, 0.62, 0.85, look.skins[0], look.dark);
  if (fine < 2) return;
  // Sheets of bark and boughs laid over the turf.
  for (let i = 0; i < (fine > 2 ? 16 : 8); i++) {
    const t = 0.5 + i * ((2 * Math.PI - 1) / (fine > 2 ? 16 : 8)),
      k = draw(hut.seed, i, 9);
    rod(sink, [b.on(t, at(0.05)[0] + 0.08, base), b.on(t + 0.06, at(0.45)[0] + 0.07, at(0.45)[1]), b.on(t + 0.1, at(0.8 + 0.1 * k)[0], at(0.8 + 0.1 * k)[1] + 0.1)], 0.04, 0.025, 4, look.post);
  }
}

function tent(b: Round, look: HearthLook): void {
  const { hut, fine, sink } = b,
    R = hut.half[0],
    H = hut.rise,
    tipi = hut.form === 'tipi',
    top = tipi ? 0.16 : 0.24,
    // A tipi leans back: steep behind, long before.
    lean = tipi ? 0.13 * R : 0,
    c = [Math.cos(hut.turn), Math.sin(hut.turn)],
    at = (t: number, k: number, r = R): Vertex3 => {
      const p = b.on(t, r + (top - r) * k, H * k);
      return { x: p.x - c[0] * lean * k, y: p.y - c[1] * lean * k, z: p.z };
    };
  const n = b.n,
    rows = [1, 3, 4, 5, 6][fine],
    ring = (k: number): Vertex3[] => Array.from({ length: n }, (_, i) => at(((i + 0.5) / n) * 2 * Math.PI, k, R * (1 + (fine > 1 ? 0.012 * Math.cos(i * Math.PI) * (1 - k) : 0))));
  for (let j = 0; j < rows; j++) {
    const painted = tipi && hut.seed % 3 === 0,
      skin = (side: number): string => (painted && j === 0 ? look.paint : tipi && j === rows - 1 ? look.second : pick(look.skins, draw(hut.seed, tipi ? Math.floor(side / 5) : Math.floor(side / 3), j)));
    loft(sink, ring(j / rows), ring((j + 1) / rows), skin);
  }
  sink.face(ring(1), look.dark);
  // The poles cross and go on.
  const poles = [0, 6, 9, 12, 16][fine];
  for (let i = 0; i < poles; i++) {
    const t = ((i + 0.3) / poles) * 2 * Math.PI,
      far = (tipi ? 0.28 : 0.14) + 0.06 * draw(hut.seed, i);
    rod(sink, [at(t, 0.97), at(t, 1 + far)], 0.035, 0.022, 4, look.post);
  }
  if (fine < 1) return;
  // The door: a flap of hide on two sticks.
  const wide = 0.42 / R,
    tall = 1.35 / H,
    out = (t: number, k: number): Vertex3 => at(t, k, R + 0.05);
  sink.opening?.('door', at(-wide, 0), at(wide, 0), 1.35);
  sink.face([out(-wide, 0.02), out(wide, 0.02), out(wide * 0.8, tall), out(-wide * 0.8, tall)], draw(hut.seed, 5) < 0.45 ? look.dark : look.door);
  if (fine < 2) return;
  if (tipi) {
    // Smoke flaps on their two long poles, and the lacing under them.
    for (const s of [-1, 1]) {
      const a = at(s * 0.14, 0.76, R + 0.06),
        e = at(s * 0.25, 1, R + 0.1),
        w = { x: e.x + c[0] * 0.3 - c[1] * s * 0.5, y: e.y + c[1] * 0.3 + c[0] * s * 0.5, z: e.z + 0.1 },
        f = [a, w, e];
      sink.face(f, look.second);
      sink.face([...f].reverse(), look.second);
      rod(sink, [at(s * 1.2, 0, R + 0.35), w], 0.03, 0.02, 4, look.post);
    }
    if (fine > 2) for (let k = tall + 0.05; k < 0.74; k += 0.05) rod(sink, [out(-0.07 / (1 - k), k), out(0.07 / (1 - k), k)], 0.016, 0.016, 3, look.post);
  } else {
    // Ropes hold the sewn hides, poles lean on them against the wind.
    for (let i = 0; i < 7; i++) {
      const t = 0.7 + i * 0.82;
      rod(sink, [b.on(t, R + 0.28, 0), at(t + 0.1, 0.72, R + 0.04)], 0.035, 0.025, 4, look.post);
    }
    if (fine > 2)
      for (const k of [0.34, 0.66])
        rod(
          sink,
          Array.from({ length: n + 1 }, (_, i) => at((i / n) * 2 * Math.PI, k, R + 0.03)),
          0.02,
          0.02,
          3,
          look.trim,
        );
  }
  // Stones or snow along the skirt.
  if (fine > 2)
    for (let i = 0; i < 14; i++) {
      const t = 0.3 + (i / 14) * (2 * Math.PI - 0.5),
        q = b.on(t, R + 0.12, 0);
      block(sink, q.x, q.y, 0, 0.26, 0.3, 0.13 + 0.08 * draw(hut.seed, i, 4), i, look.stone);
    }
}

function ger(b: Round, people: HearthPeople, look: HearthLook): void {
  const { hut, fine, sink } = b,
    R = hut.half[0],
    W = hut.wall,
    crown = 0.25 * R,
    top = W + hut.rise,
    felt = (i: number, j: number): string => pick(look.skins, draw(hut.seed, Math.floor(i / 6), j));
  b.skin(
    [
      [R * 1.01, 0],
      [R * 1.015, 0.55 * W],
      [R, W],
    ],
    i => felt(i, 0),
    false,
  );
  b.skin(
    [
      [R * 1.015, W - 0.1],
      [R * 1.02, W],
      [R * 0.66, W + 0.47 * hut.rise],
      [crown, top],
    ],
    (i, j) => (j === 0 ? look.trim : felt(i, j + 1)),
  );
  if (fine < 1) return;
  // The crown, half shut by its flap.
  const mid = { ...b.on(0, 0, 0), z: 0 };
  turned(
    sink,
    mid,
    [
      [crown * 1.06, top - 0.03],
      [crown * 1.06, top + 0.09],
      [crown * 0.86, top + 0.13],
    ],
    fine > 2 ? 16 : 8,
    look.post,
  );
  sink.face(b.ring(crown * 0.82, top + 0.135), look.dark);
  if (fine > 1) {
    for (let i = 0; i < 4; i++) {
      const t = (i * Math.PI) / 4;
      rod(sink, [b.on(t, crown, top + 0.13), { ...mid, z: top + 0.24 }, b.on(t + Math.PI, crown, top + 0.13)], 0.022, 0.022, 4, look.post);
    }
    const flap = Array.from({ length: 9 }, (_, i) => b.on(Math.PI / 2 + (i / 8) * Math.PI, crown * 1.3, top + 0.0));
    for (let i = 0; i < 8; i++) sink.face([flap[i], flap[i + 1], { ...mid, z: top + 0.27 }], look.skins[0]);
    for (const k of fine > 2 ? [0.25, 0.55, 0.85] : [0.55]) b.hoop(R * 1.03, W * k, 0.02, look.second);
    // Ropes cross the roof from wall to wall.
    for (let i = 0; i < (fine > 2 ? 12 : 6); i++) {
      const t = ((i + 0.5) / (fine > 2 ? 12 : 6)) * 2 * Math.PI;
      if (Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) < 0.25) continue;
      rod(sink, [b.on(t, R * 1.04, 0.5 * W), b.on(t, R * 1.045, W), b.on(t + 0.12, R * 0.67, W + 0.5 * hut.rise), b.on(t + 0.2, crown * 1.1, top + 0.03)], 0.014, 0.014, 3, look.second);
    }
  }
  b.door(R * 1.0, 0, 0.95, 1.45, { frame: look.post, dark: look.dark, door: people === 'ordu' && hut.rank > 0.9 ? look.paint : look.door });
}

export function roundHut(sink: ShapeSink, hut: Hut, people: HearthPeople, look: HearthLook, fine: number): void {
  const b = new Round(sink, hut, fine, { stone: 0.07, sod: 0.05, ger: 0.006, chum: 0.02, tipi: 0.01 }[hut.form as string] ?? 0.018);
  sink.room?.(b.ring(hut.half[0], 0, 20), 0, hut.floors > 1 ? UPPER : hut.wall + hut.rise, { single: true });
  switch (hut.form) {
    case 'dome':
      return grassDome(b, look);
    case 'snow':
    case 'sod':
      return snowHouse(b, look);
    case 'stone':
      return barkHood(b, look);
    case 'chum':
    case 'tipi':
      return tent(b, look);
    case 'ger':
      return ger(b, people, look);
    default:
      return coneHouse(b, people, look);
  }
}
