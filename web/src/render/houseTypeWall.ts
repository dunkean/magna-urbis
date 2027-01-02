/** The thickness of a street wall close up. The wall of the plan steps back behind its openings, and this skin stands in front
 * of it with a hole for each: the glass lies at the back of a reveal instead of on the face of the wall. */
import type { Point } from '../../../rust/bridge/housesContract';
import type { BuildingVector, OverviewVolume } from './urbanBuildingGeometry';
import type { ArchShape, HouseLayout, Opening } from './houseTypes';

/** Segments of an arch. */
export const ARCH = 8;
/** Rise of an arch for its width. */
export const RISE = { round: 0.5, low: 0.2, pointed: 0.66, ogee: 0.72, segment: 0.15 };
/** A point of an arch, `k` from 0 to `ARCH`: across it from -1 to 1, and its height from 0 to 1. */
export function arc(k: number, shape?: ArchShape): [number, number] {
  const t = (Math.PI * k) / ARCH,
    x = -Math.cos(t),
    off = Math.abs(x);
  if (shape === 'pointed') return [x, Math.sqrt(Math.max(0, 4 - (off + 1) ** 2) / 3)];
  if (shape === 'segment') return [x, 1 - off * off];
  // Round shoulders that turn up into a point.
  if (shape === 'ogee') return [x, 0.62 * Math.sqrt(1 - off * off) + 0.38 * Math.max(0, 1 - off * 2.6) ** 1.6];
  return [x, Math.sin(t)];
}
/** What is added to a house next to the camera: nothing in High, its trim in Extra (1), all it has in Ultra (2). */
export type Trim = 0 | 1 | 2;
const DEEPER = [1, 1.8, 2.5];
/** How far the glass stands behind the face of the wall (m): almost flush between posts, deep in brick and stone. */
export const revealOf = (wall: string, trim: Trim = 0): number => (/:(timber|wood|wattle|bamboo)/.test(wall) ? 0.07 : /:(stone|ashlar|earth|rubble)/.test(wall) ? 0.2 : 0.15) * DEEPER[trim];
export const arched = (o: Opening, layout: HouseLayout): boolean => (!!layout.style.arch && o.kind !== 'hatch' && !o.plain && !o.out) || o.kind === 'portal' || (!!layout.style.diele && o.floor === 0);
/** Where the arch of an opening springs. */
export const spring = (o: Opening): number => Math.max(o.bottom + 0.4, o.top - o.width * RISE[o.low ? 'low' : (o.arch ?? 'round')]);

/** The walls of a storey moved back from its streets by the reveal. `on`: whether a point stands in the face of a wall. A corner of the
 * street slides along the wall that leaves it: on a skewed lot that wall would turn otherwise, and cross its own timbers and windows. */
export function steppedBack(v: OverviewVolume, faces: readonly { on(x: number, y: number): boolean; nx: number; ny: number }[], trim: Trim): OverviewVolume['levels'] {
  const back = revealOf(v.materials.coating, trim) + 0.02;
  const ring = (outer: readonly Point[]): Point[] =>
    outer.map((p, i) => {
      const [face, second] = faces.filter(f => f.on(p.x, p.y));
      if (!face) return p;
      const aside = [outer[(i + 1) % outer.length], outer[(i + outer.length - 1) % outer.length]].find(q => !face.on(q.x, q.y)),
        long = aside ? Math.hypot(aside.x - p.x, aside.y - p.y) || 1 : 1,
        // The line the corner stays on: the wall that leaves the street, or the second street moved back too.
        [mx, my, off] = second ? [second.nx, second.ny, back] : aside ? [(aside.y - p.y) / long, (p.x - aside.x) / long, 0] : [-face.ny, face.nx, 0],
        turn = face.nx * my - face.ny * mx;
      if (Math.abs(turn) < 0.3) return { ...p, x: p.x - face.nx * back, y: p.y - face.ny * back };
      return { ...p, x: p.x + (face.ny * off - my * back) / turn, y: p.y + (mx * back - face.nx * off) / turn };
    });
  return v.levels.map(level => ({ ...level, footprint: level.footprint.map(s => ({ ...s, outer: ring(s.outer) })) }));
}
/** How far the ends of a storey set back under a jetty move along the street on a skewed lot. */
export const leans = (h: HouseLayout, floor: number): [number, number] => (h.skew ?? [0, 0]).map(k => k * (h.insets[floor] ?? 0)) as [number, number];
/** Where a storey of the wall starts and ends: a second wall is shorter under the floors over the first street, and one set back under
 * a jetty follows the walls that leave the street. */
export function reach(h: HouseLayout, floor: number): [number, number] {
  const short = h.side?.short[floor] ?? 0,
    half = h.width / 2,
    [first, last] = leans(h, floor);
  return [-half + first + (h.side && h.side.corner < 0 ? short : 0), half + last - (h.side && h.side.corner > 0 ? short : 0)];
}

interface Face {
  face(points: BuildingVector[], material: string): void;
}
/** One material of the wall between two places along the street. */
export interface Stretch {
  from: number;
  to: number;
  material: string;
}

/** The skin of one storey with its holes, and the reveal of each. `foot`: where it starts over the floor. */
export function skin(g: Face, h: HouseLayout, floor: number, stretches: readonly Stretch[], depth: number, lining: string): void {
  const y = -(h.insets[floor] ?? 0),
    low = h.levels[floor],
    high = h.levels[floor + 1],
    holes = h.openings.filter(o => o.floor === floor && !o.out),
    [start, stop] = reach(h, floor);
  const wall = (x0: number, x1: number, z0: number, z1: number, material: string) => {
    if (x1 - x0 > 1e-4 && z1 - z0 > 1e-4)
      g.face(
        [
          [x1, y, z0],
          [x0, y, z0],
          [x0, y, z1],
          [x1, y, z1],
        ],
        material,
      );
  };
  const breaks = [...new Set([low, high, ...holes.flatMap(o => [o.bottom, o.top])].map(z => Math.round(Math.max(low, Math.min(high, z)) * 1000) / 1000))].sort((a, b) => a - b);
  for (const { from: left, to: right, material } of stretches) {
    const from = Math.max(start, left),
      to = Math.min(stop, right);
    // Spans that go on from one band to the next make one face.
    let open = new Map<string, [number, number, number]>();
    for (let k = 0; k + 1 <= breaks.length; k++) {
      const [z0, z1] = [breaks[k], breaks[k + 1]],
        next = new Map<string, [number, number, number]>();
      if (z1 !== undefined) {
        let x = from;
        const cut = holes.filter(o => o.bottom < z1 - 1e-3 && o.top > z0 + 1e-3).sort((a, b) => a.x - b.x);
        for (const [l, r] of [...cut.map(o => [o.x - o.width / 2, o.x + o.width / 2]), [to, to]]) {
          const end = Math.min(to, l);
          if (end - x > 1e-3) {
            const key = x.toFixed(3) + ',' + end.toFixed(3);
            next.set(key, [x, end, open.get(key)?.[2] ?? z0]);
          }
          x = Math.max(x, r);
        }
      }
      for (const [key, [x0, x1, from]] of open) if (!next.has(key)) wall(x0, x1, from, z0, material);
      open = next;
    }
  }
  // The ends of the skin, but where the one of the next street goes on.
  const first = stretches[0].material,
    last = stretches[stretches.length - 1].material;
  const [lean0, lean1] = (h.skew ?? [0, 0]).map(k => k * (depth + 0.02));
  if (!h.joined[0])
    g.face(
      [
        [start, y, low],
        [start + lean0, y - depth - 0.02, low],
        [start + lean0, y - depth - 0.02, high],
        [start, y, high],
      ],
      first,
    );
  if (!h.joined[1])
    g.face(
      [
        [stop + lean1, y - depth - 0.02, low],
        [stop, y, low],
        [stop, y, high],
        [stop + lean1, y - depth - 0.02, high],
      ],
      last,
    );
  for (const o of holes) {
    const l = o.x - o.width / 2,
      r = o.x + o.width / 2,
      back = y - depth,
      round = arched(o, h),
      head = round ? spring(o) : o.top;
    g.face(
      [
        [l, back, o.bottom],
        [l, y, o.bottom],
        [l, y, head],
        [l, back, head],
      ],
      lining,
    );
    g.face(
      [
        [r, y, o.bottom],
        [r, back, o.bottom],
        [r, back, head],
        [r, y, head],
      ],
      lining,
    );
    if (o.bottom > low + 0.01)
      g.face(
        [
          [r, y, o.bottom],
          [l, y, o.bottom],
          [l, back, o.bottom],
          [r, back, o.bottom],
        ],
        lining,
      );
    if (!round)
      g.face(
        [
          [l, y, head],
          [r, y, head],
          [r, back, head],
          [l, back, head],
        ],
        lining,
      );
    else {
      const at = (k: number, d: number): BuildingVector => {
          const [s, up] = arc(k, o.arch);
          return [o.x + (s * o.width) / 2, d, head + up * (o.top - head)];
        },
        over = stretches.find(s => s.to > o.x)?.material ?? last;
      for (let k = 0; k < ARCH; k++) {
        const a = at(k, y),
          b = at(k + 1, y);
        g.face([a, b, at(k + 1, back), at(k, back)], lining);
        g.face([b, a, [a[0], y, o.top], [b[0], y, o.top]], over);
      }
    }
  }
}

/** An arcade bay between `x0` and `x1`: the wall over the arch, its two faces and the arch itself. */
export function arcade(g: Face, x0: number, x1: number, back: number, front: number, springing: number, top: number, material: string, shape?: ArchShape): void {
  const mid = (x0 + x1) / 2,
    half = (x1 - x0) / 2,
    rise = Math.min(2 * half * RISE[shape ?? 'round'], top - springing - 0.25);
  const at = (k: number, y: number): BuildingVector => {
    const [s, up] = arc(k, shape);
    return [mid + s * half, y, springing + up * rise];
  };
  for (let k = 0; k < ARCH; k++) {
    const a = at(k, front),
      b = at(k + 1, front);
    g.face([a, b, [b[0], front, top], [a[0], front, top]].reverse() as BuildingVector[], material);
    const c = at(k, back),
      e = at(k + 1, back);
    g.face([c, e, [e[0], back, top], [c[0], back, top]] as BuildingVector[], material);
    g.face([a, b, e, c], material);
  }
}
