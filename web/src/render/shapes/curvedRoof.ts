/**
 * The roofs of East Asia: pans that hang like a cloth, eaves that lift towards their corners, a heavy ridge with its two
 * ends. One height field for the plain gable, the gable standing on a skirt of hips, and the full hip; `RoofSkin` is asked
 * by the walls, gables and ridges where the roof is.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { loft, type ShapeSink } from './shapeSink';

export interface CurvedRoof {
  /** Half length along the ridge and half width across it, at the walls. */
  half: [number, number];
  /** Height of the walls, and of the ridge over them. */
  eave: number;
  rise: number;
  /** Reach of the eaves beyond the walls: along the sides, and past the ends. */
  over: [number, number];
  /** How far the pans hang under a straight line (0 to 0.5), and how high a corner lifts (m). */
  hang: number;
  lift: number;
  /** Share of the slope turned into hips at the ends: 0 a plain gable, 1 a full hip. */
  hips: number;
  /** Height of the ridge course, and of its end pieces over it. */
  ridge: number;
  finial: number;
}
export interface RoofLook {
  tile: string;
  ridge: string;
  /** The small gable over a skirt of hips. */
  gable: string;
  /** Under the eaves, and the edge boards. */
  under: string;
  edge: string;
}
const clamp = (v: number): number => Math.max(0, Math.min(1, v));

export class RoofSkin {
  readonly x: number;
  readonly y: number;
  private readonly foot: number;
  private readonly height: number;
  private readonly hipped: number;
  constructor(readonly roof: CurvedRoof) {
    const { half, over, eave, rise, hips } = roof;
    this.x = half[0] + over[1];
    this.y = half[1] + over[0];
    // The line of the roof passes over the wall at the height of the eave.
    const drop = (rise * over[0]) / (half[1] + over[0]);
    this.foot = eave - 0.55 * drop + 0.04;
    this.height = rise + eave - this.foot;
    this.hipped = Math.min(hips, (this.x - 0.25) / this.y);
  }
  get ends(): number {
    return this.hipped;
  }
  /** Half length of the long pans at `t`, from the eave (0) to the ridge (1). */
  reach(t: number): number {
    const k = this.hipped;
    return k ? this.x - Math.min(t, k) * this.y + (t > k && k < 0.95 ? 0.22 : 0) : this.x;
  }
  /** Height at `t` up the slope; `w` runs along the pan, 1 at its edge. */
  z(t: number, w: number): number {
    const { hang, lift } = this.roof,
      free = this.hipped ? clamp(1 - t / Math.max(0.35, Math.min(this.hipped, 0.6))) : 1 - t;
    return this.foot + this.height * ((1 - hang) * t + hang * t * t) + lift * Math.abs(w) ** 3.2 * (this.hipped ? free * free : 0.35 + 0.65 * free);
  }
  /** Point of a long pan: side -1 to the front, 1 to the back; `w` from -1 to 1 along it. */
  pan(side: number, w: number, t: number, raise = 0): Vertex3 {
    const flare = this.hipped ? 1 + (0.22 * this.roof.lift * Math.abs(w) ** 5 * clamp(1 - 2.5 * t)) / this.y : 1;
    return { x: w * this.reach(t) * (this.hipped ? 1 + (flare - 1) * 0.8 : 1), y: side * this.y * (1 - t) * flare, z: this.z(t, w) + raise };
  }
  /** Point of a hip at the end -1 or 1; `w` from -1 to 1 across it. */
  hip(end: number, w: number, t: number, raise = 0): Vertex3 {
    const edge = this.pan(1, 1, t),
      side = Math.abs(edge.y) * w;
    return { x: end * (this.x - t * this.y + (edge.x - (this.x - t * this.y)) * Math.abs(w) ** 5), y: side, z: this.z(t, w) + raise };
  }
}

/** A square beam laid through points, as a course of tiles on a ridge. */
export function course(sink: ShapeSink, path: readonly Vertex3[], wide: number, tall: number, material: string): void {
  let low: Vertex3[] | undefined;
  const ring = (i: number): Vertex3[] => {
    const a = path[Math.max(0, i - 1)],
      b = path[Math.min(path.length - 1, i + 1)],
      l = Math.hypot(b.x - a.x, b.y - a.y) || 1,
      [nx, ny] = [(-(b.y - a.y) / l) * (wide / 2), ((b.x - a.x) / l) * (wide / 2)],
      p = path[i];
    return [
      { x: p.x + nx, y: p.y + ny, z: p.z - 0.06 },
      { x: p.x - nx, y: p.y - ny, z: p.z - 0.06 },
      { x: p.x - nx * 0.7, y: p.y - ny * 0.7, z: p.z + tall },
      { x: p.x + nx * 0.7, y: p.y + ny * 0.7, z: p.z + tall },
    ];
  };
  for (let i = 0; i < path.length; i++) {
    const high = ring(i);
    if (low) loft(sink, low, high, material);
    else sink.face([...high].reverse(), material);
    low = high;
  }
  if (low) sink.face(low, material);
}

/** `fine`: 0 and 1 the bare pans, 2 ridges and edges, 3 rafters, 4 the rows of tiles. */
export function curvedRoof(sink: ShapeSink, roof: CurvedRoof, look: RoofLook, fine: number, thick = 0.13): RoofSkin {
  const skin = new RoofSkin(roof),
    k = skin.ends,
    rows = fine > 2 ? 6 : fine > 1 ? 4 : fine ? 3 : 2,
    n = fine > 2 ? 12 : fine > 1 ? 8 : 4,
    steps = Array.from({ length: rows + 1 }, (_, i) => i / rows).concat(k && k < 0.95 ? [k, k + 0.0001] : []),
    levels = [...new Set(steps)].sort((a, b) => a - b),
    along = Array.from({ length: n + 1 }, (_, i) => -1 + (2 * i) / n).map(w => Math.sign(w) * Math.abs(w) ** 0.72);
  for (const s of [-1, 1]) {
    const put = (p: Vertex3[], m: string): void => sink.face(s < 0 ? p : p.reverse(), m);
    for (let i = 0; i < n; i++) {
      const [a, b] = [along[i], along[i + 1]];
      for (let j = 0; j + 1 < levels.length; j++) {
        const [t0, t1] = [levels[j], levels[j + 1]];
        if (t1 - t0 < 0.001) continue;
        put([skin.pan(s, a, t0), skin.pan(s, b, t0), skin.pan(s, b, t1), skin.pan(s, a, t1)], look.tile);
      }
      put([skin.pan(s, a, 0, -thick), skin.pan(s, b, 0, -thick), skin.pan(s, b, 0), skin.pan(s, a, 0)], look.edge);
      // In steps, for the pan hangs: one flat board would come out through the tiles.
      const inner = roof.over[0] / skin.y + 0.02,
        boards = fine > 1 ? 3 : 1;
      for (let j = 0; j < boards; j++) {
        const [t0, t1] = [(inner * j) / boards, (inner * (j + 1)) / boards];
        put([skin.pan(s, b, t0, -thick), skin.pan(s, a, t0, -thick), skin.pan(s, a, t1, -thick), skin.pan(s, b, t1, -thick)], look.under);
      }
    }
  }
  const low = levels.filter(t => t <= k + 1e-9);
  for (const e of k ? [-1, 1] : []) {
    const put = (p: Vertex3[], m: string): void => sink.face(e > 0 ? p : p.reverse(), m),
      m = Math.max(4, Math.round(n * 0.7)),
      across = Array.from({ length: m + 1 }, (_, i) => -1 + (2 * i) / m);
    for (let i = 0; i < m; i++) {
      const [a, b] = [across[i], across[i + 1]];
      for (let j = 0; j + 1 < low.length; j++) put([skin.hip(e, a, low[j]), skin.hip(e, b, low[j]), skin.hip(e, b, low[j + 1]), skin.hip(e, a, low[j + 1])], look.tile);
      put([skin.hip(e, a, 0, -thick), skin.hip(e, b, 0, -thick), skin.hip(e, b, 0), skin.hip(e, a, 0)], look.edge);
      const inner = roof.over[1] / skin.y + 0.02,
        boards = fine > 1 ? 3 : 1;
      for (let j = 0; j < boards; j++) {
        const [t0, t1] = [(inner * j) / boards, (inner * (j + 1)) / boards];
        put([skin.hip(e, b, t0, -thick), skin.hip(e, a, t0, -thick), skin.hip(e, a, t1, -thick), skin.hip(e, b, t1, -thick)], look.under);
      }
    }
  }
  if (k && k < 0.95)
    // The small gable over the hips, set back under the edge of the pans.
    for (const e of [-1, 1]) {
      const put = (p: Vertex3[], m: string): void => sink.face(e > 0 ? p : p.reverse(), m),
        x = e * (skin.reach(1) - 0.24),
        at = (t: number, s: number): Vertex3 => ({ x, y: s * skin.y * (1 - t), z: skin.z(t, 0) - 0.03 }),
        n = 4;
      for (let i = 0; i < n; i++) {
        const [t0, t1] = [k + ((1 - k) * i) / n, k + ((1 - k) * (i + 1)) / n];
        put([at(t0, -1), at(t0, 1), at(t1, 1), at(t1, -1)], look.gable);
        if (fine < 2) continue;
        for (const s of [-1, 1]) {
          const out = (t: number, drop: number): Vertex3 => ({ x: e * skin.reach(1), y: s * skin.y * (1 - t), z: skin.z(t, 0) - drop }),
            board = [out(t0, 0.24), out(t1, 0.24), out(t1, 0), out(t0, 0)];
          put(s < 0 ? board : board.reverse(), look.edge);
        }
      }
    }
  if (!k)
    // Edge boards of the plain gable, and the underside of what passes the wall.
    for (const e of [-1, 1])
      for (const s of [-1, 1])
        for (let j = 0; j + 1 < levels.length; j++) {
          const put = (p: Vertex3[], m: string): void => sink.face(e * s < 0 ? p : p.reverse(), m),
            [a, b] = [skin.pan(s, e, levels[j]), skin.pan(s, e, levels[j + 1])],
            down = (p: Vertex3, x = p.x): Vertex3 => ({ ...p, x, z: p.z - thick });
          put([down(a), a, b, down(b)].reverse(), look.edge);
          if (roof.over[1] > 0.05) put([down(a, e * roof.half[0]), down(a), down(b), down(b, e * roof.half[0])].reverse(), look.under);
        }
  if (fine < 2) return skin;
  ridges(sink, skin, look, fine);
  if (fine > 3) tiles(sink, skin, look);
  if (fine > 2) rafters(sink, skin, look);
  return skin;
}

function ridges(sink: ShapeSink, skin: RoofSkin, look: RoofLook, fine: number): void {
  const { ridge, finial } = skin.roof,
    k = skin.ends,
    n = fine > 2 ? 10 : 6,
    half = skin.reach(1),
    wide = 0.16 + 0.3 * ridge,
    top = (w: number): Vertex3 => ({ x: w * half, y: 0, z: skin.z(1, k ? 0 : w) - 0.02 });
  course(
    sink,
    Array.from({ length: n + 1 }, (_, i) => top(-1 + (2 * i) / n)),
    wide,
    ridge,
    look.ridge,
  );
  if (finial)
    for (const e of [-1, 1]) {
      // The end piece: a short tail that turns up and out.
      const p = top(e),
        tail = [
          [-2.2, 0.55],
          [-0.9, 0.62],
          [0, 0.95],
          [0.35, 1.5],
        ].map(([x, z]) => ({ x: p.x + e * x * finial * 0.5, y: 0, z: p.z + ridge * 0.55 + (z - 0.55) * finial }));
      course(sink, tail, wide * 0.85, ridge * 0.5, look.ridge);
    }
  for (const s of [-1, 1])
    for (const e of [-1, 1]) {
      if (!k) {
        if (ridge > 0.2)
          course(
            sink,
            Array.from({ length: 6 }, (_, i) => skin.pan(s, e * (1 - 0.16 / half), 0.06 + (0.9 * i) / 5)),
            wide * 0.8,
            ridge * 0.4,
            look.ridge,
          );
        continue;
      }
      course(
        sink,
        Array.from({ length: 6 }, (_, i) => skin.pan(s, e, (k * i) / 5)),
        wide * 0.85,
        ridge * 0.55,
        look.ridge,
      );
      if (k < 0.95)
        course(
          sink,
          Array.from({ length: 4 }, (_, i) => skin.pan(s, e * 0.985, k + 0.01 + ((0.97 - k) * i) / 3)),
          wide * 0.8,
          ridge * 0.5,
          look.ridge,
        );
    }
}

/** Rows of round tiles down the pans: the light catches them, whatever the texture of the map does. */
function tiles(sink: ShapeSink, skin: RoofSkin, look: RoofLook): void {
  const gap = Math.max(0.42, skin.x / 26),
    count = Math.floor((2 * skin.x) / gap),
    r = 0.055;
  for (const s of [-1, 1])
    for (let i = 0; i < count; i++) {
      const x = -skin.x + gap * (i + 0.5),
        path: Vertex3[] = [];
      for (let j = 0; j <= 5; j++) {
        const t = (0.985 * j) / 5,
          w = x / skin.reach(t);
        if (Math.abs(w) > 0.985) break;
        path.push(skin.pan(s, w, t));
      }
      for (let j = 0; j + 1 < path.length; j++) {
        const [a, b] = [path[j], path[j + 1]],
          side = (p: Vertex3, d: number, z: number): Vertex3 => ({ x: p.x + d * -s, y: p.y, z: p.z + z });
        sink.face([side(a, r, 0), side(b, r, 0), side(b, 0, r), side(a, 0, r)].reverse(), look.tile);
        sink.face([side(a, 0, r), side(b, 0, r), side(b, -r, 0), side(a, -r, 0)].reverse(), look.tile);
      }
    }
}

/** Rafter ends under the long eaves. */
function rafters(sink: ShapeSink, skin: RoofSkin, look: RoofLook): void {
  const gap = Math.max(0.4, skin.x / 24),
    count = Math.floor((2 * skin.x - 0.4) / gap),
    w = 0.045,
    inner = skin.roof.over[0] / skin.y;
  if (skin.roof.over[0] < 0.35) return;
  for (const s of [-1, 1])
    for (let i = 0; i <= count; i++) {
      const at = (-0.5 * count + i) * gap;
      if (skin.ends && Math.abs(at) > skin.reach(inner) - 0.1) continue;
      const end = skin.pan(s, at / skin.reach(0.02), 0.02, -0.13),
        root = skin.pan(s, at / skin.reach(inner), inner, -0.13),
        box = (p: Vertex3, x: number, z: number): Vertex3 => ({ x: p.x + x, y: p.y, z: p.z + z }),
        put = (p: Vertex3[]): void => sink.face(s < 0 ? p : p.reverse(), look.edge);
      put([box(end, -w, -0.1), box(end, w, -0.1), box(end, w, 0), box(end, -w, 0)]);
      put([box(root, -w, -0.1), box(root, w, -0.1), box(end, w, -0.1), box(end, -w, -0.1)]);
      put([box(end, w, -0.1), box(root, w, -0.1), box(root, w, 0), box(end, w, 0)]);
      put([box(root, -w, -0.1), box(end, -w, -0.1), box(end, -w, 0), box(root, -w, 0)]);
    }
}
