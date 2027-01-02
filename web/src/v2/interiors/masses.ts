/** What a shape draws around its rooms and holds nobody: the earth of a burrow, the stair tower of a slab, a tank, a store on posts.
 * It is cut out of the drawn faces, so the plan has the ground of the building. */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { bbox, netPolygonArea, polygonArea } from '../../gen/core/geom';
import type { Shape } from '../atelier/types';
import type { Point } from './contract';
import { clip, ranges } from './courtRanges';
import { insideRing } from './walls';

export interface Solid {
  ring: Point[];
  height: number;
}
/** Mean thickness (m) under which it is a wall, a fence or a rack. */
const THIN = 0.6;

const apart = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
const length = (line: readonly Point[]): number => line.reduce((sum, p, i) => sum + (i ? apart(line[i - 1], p) : 0), 0);
/** From the tail of a line to the two ends of another, then from its head. */
const gaps = (line: readonly Point[], other: readonly Point[]): number[] => {
  const [head, tail, a, b] = [line[0], line[line.length - 1], other[0], other[other.length - 1]];
  return [apart(tail, a), apart(tail, b), apart(head, b), apart(head, a)];
};
const perimeter = (ring: readonly Point[]): number => length(ring) + apart(ring[ring.length - 1], ring[0]);
const key = ({ x, y }: Point): string => `${Math.round(x * 200)},${Math.round(y * 200)}`;

/** The closed outlines the faces draw at the height `z`, and all their lines. */
function cutAt(faces: readonly (readonly Vertex3[])[], z: number): { rings: Point[][]; lines: Point[][] } {
  const lines: Point[][] = [],
    ends = new Map<string, { at: Point; to: string[] }>();
  const end = (at: Point): string => {
    const k = key(at);
    if (!ends.has(k)) ends.set(k, { at, to: [] });
    return k;
  };
  for (const points of faces) {
    const crossed: Point[] = [],
      to = (v: number): number => Math.round(v * 1000) / 1000;
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      if (a.z > z === b.z > z) return;
      const t = (z - a.z) / (b.z - a.z);
      crossed.push({ x: to(a.x + (b.x - a.x) * t), y: to(a.y + (b.y - a.y) * t) });
    });
    if (crossed.length !== 2) continue;
    lines.push(crossed);
    const [p, q] = crossed.map(end);
    if (p === q) continue;
    ends.get(p)!.to.push(q);
    ends.get(q)!.to.push(p);
  }
  const rings: Point[][] = [],
    open: Point[][] = [];
  // Lines with two loose ends first: the front of a burrow opens its mound.
  for (const [first, start] of [...ends].sort(([, a], [, b]) => (b.to.length % 2) - (a.to.length % 2)))
    while (start.to.length) {
      const ring: Point[] = [];
      let here = first;
      do {
        const { at, to } = ends.get(here)!,
          next = to.pop();
        if (next === undefined) {
          ring.push(at);
          break;
        }
        const back = ends.get(next)!.to;
        back.splice(back.indexOf(here), 1);
        ring.push(at);
        here = next;
      } while (here !== first);
      if (ring.length < 2) continue;
      if (here === first) rings.push(ring);
      else open.push(ring);
    }
  // What is left open is one outline in pieces: the front of a burrow breaks the line of its mound.
  open.sort((a, b) => length(b) - length(a));
  while (open.length) {
    let line = open.shift()!;
    for (let more = true; more;) {
      more = false;
      const at = open.findIndex(other => length(other) > 0.5 && gaps(line, other).some(gap => gap < 0.4));
      if (at < 0) continue;
      const [other] = open.splice(at, 1),
        [tail, turnedTail, head, turnedHead] = gaps(line, other).map(gap => gap < 0.4);
      line = tail ? [...line, ...other] : turnedTail ? [...line, ...other.reverse()] : head ? [...other, ...line] : turnedHead ? [...other.reverse(), ...line] : line;
      more = true;
    }
    if (line.length > 2 && apart(line[0], line[line.length - 1]) < 0.35 * length(line)) rings.push(line);
  }
  return { rings, lines };
}

/** The pieces of a shape without courts, thick enough to be seen as more than a wall. */
export function pieces(shape: Shape, height: number): Solid[] {
  return ranges(shape)
    .filter(({ outer }) => Math.abs(polygonArea(outer)) > 1 && (2 * Math.abs(polygonArea(outer))) / perimeter(outer) > THIN)
    .map(({ outer }) => ({ ring: outer, height }));
}

/** How much of an outline lies on the drawn lines or against a room: a bay between two fins is open. */
function held(ring: readonly Point[], lines: readonly (readonly Point[])[]): number {
  let on = 0,
    all = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      n = Math.max(1, Math.round(apart(a, b) / 0.3)),
      step = apart(a, b) / n;
    for (let k = 0; k < n; k++) {
      const p = { x: a.x + ((b.x - a.x) * (k + 0.5)) / n, y: a.y + ((b.y - a.y) * (k + 0.5)) / n };
      all += step;
      if (lines.some(line => line.some((q, j) => j > 0 && near(p, line[j - 1], q) < 0.15))) on += step;
    }
  });
  return on / all;
}
function near(p: Point, a: Point, b: Point): number {
  const l = apart(a, b) || 1,
    t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l)));
  return apart(p, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
}

/** `ground`: the height of the ground, `floor` that of the rooms. `rooms`: the walls of the ground floor; what stands in their court is no mass. */
export function massesOf(faces: readonly (readonly Vertex3[])[], ground: number, floor: number, rooms: readonly Shape[]): Solid[] {
  const top = faces.reduce((high, points) => points.reduce((z, p) => Math.max(z, p.z), high), -Infinity),
    filled = rooms.map(({ outer }): Shape => ({ outer, holes: [] })),
    // At the knee a mound has its full width; at the chest what stands on posts is there too.
    [low, chest] = [0.57, 1.13].map(z => cutAt(faces, ground + z)),
    walls = filled.map(({ outer }) => [...outer, outer[0]]),
    tall = chest.rings.filter(ring => held(ring, [...chest.lines, ...walls]) > 0.8),
    kept: Shape[] = [],
    solids: Solid[] = [];
  /** Height of the top over a mass cut at the knee; none over the floor of a loggia, whose parapet alone was cut. */
  const lid = ({ outer }: Shape): number | undefined => {
    const { minX, minY, maxX, maxY } = bbox(outer),
      inside = Array.from({ length: 25 }, (_, i): Point => ({ x: minX + ((maxX - minX) * ((i % 5) + 0.5)) / 5, y: minY + ((maxY - minY) * (Math.floor(i / 5) + 0.5)) / 5 })).filter(p => insideRing(outer, p)),
      over = inside.flatMap(p => {
        const found = faces.filter(points => points.every(({ z }) => z > ground + 0.5 && z < ground + 1.9) && insideRing(points, p)).map(points => Math.max(...points.map(({ z }) => z)));
        // The floor of a veranda behind its rail comes before the walls round it.
        return found.length ? [Math.max(...found)] : tall.some(ring => insideRing(ring, p)) ? [top] : [];
      });
    return over.length && over.length >= 0.5 * inside.length ? over.sort((a, b) => a - b)[over.length >> 1] : undefined;
  };
  for (const { rings, lines } of [low, chest]) {
    const drawn = [...lines, ...walls];
    const turned = rings
      .map(ring => (polygonArea(ring) < 0 ? [...ring].reverse() : ring))
      .filter(ring => polygonArea(ring) > 1.5 && (2 * polygonArea(ring)) / perimeter(ring) > THIN)
      .sort((a, b) => polygonArea(b) - polygonArea(a));
    for (const outer of turned)
      for (const left of clip([{ outer, holes: [] }], [...filled, ...kept], 'difference')) {
        if (netPolygonArea(left.outer, left.holes) < 1 || held(left.outer, [...drawn, ...kept.map(s => [...s.outer, s.outer[0]])]) < 0.8) continue;
        const high = lid(left);
        if (high === undefined) continue;
        kept.push(left);
        solids.push(...pieces(left, Math.max(0.05, high - floor)));
      }
  }
  return solids;
}
