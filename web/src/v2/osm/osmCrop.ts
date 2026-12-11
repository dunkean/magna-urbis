import polygonClipping, { type MultiPolygon, type Polygon } from 'polygon-clipping';

type Point = { x: number; y: number };
type Area = { outer: Point[]; holes: Point[][] };

const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1e-8 && Math.abs(a.y - b.y) < 1e-8;

export function clipOsmLine(path: readonly (Point | null)[], size: number): Point[][] {
  const lines: Point[][] = [];
  let run: Point[] | undefined;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i];
    if (!a || !b) {
      run = undefined;
      continue;
    }
    const dx = b.x - a.x,
      dy = b.y - a.y;
    let from = 0,
      to = 1;
    // Intersect the segment parameter with the intervals allowed by both map axes.
    for (const [origin, delta] of [
      [a.x, dx],
      [a.y, dy],
    ]) {
      if (!delta) {
        if (origin < 0 || origin > size) to = -1;
        continue;
      }
      const start = -origin / delta,
        end = (size - origin) / delta;
      from = Math.max(from, Math.min(start, end));
      to = Math.min(to, Math.max(start, end));
    }
    if (from >= to) {
      run = undefined;
      continue;
    }
    const p = { x: a.x + from * dx, y: a.y + from * dy };
    const q = { x: a.x + to * dx, y: a.y + to * dy };
    if (same(p, q)) continue;
    if (!run || !same(run.at(-1)!, p)) {
      run = [p];
      lines.push(run);
    }
    run.push(q);
    if (to < 1) run = undefined;
  }
  return lines;
}

const ringArea = (ring: readonly Point[]): number => ring.reduce((sum, p, i) => sum + ring[(i || ring.length) - 1].x * p.y - p.x * ring[(i || ring.length) - 1].y, 0) / 2;
const pair = (ring: readonly Point[]): [number, number][] => ring.map(({ x, y }) => [x, y]);

/** The sea of the square from OSM `natural=coastline` ways (land on their left): the ways are joined head to tail,
 * clipped to the square, and each open run is closed along the square's edge on its land side; the sea is the rest.
 * Closed rings inside the square are islands (land inside) or, drawn the other way, sea pockets. A run ending inside
 * the square (broken data, cut extract) is closed straight to the nearest edge. */
export function osmSeaAreas(ways: readonly (readonly (Point | null)[])[], size: number): Area[] {
  const key = (p: Point) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
  const pieces: Point[][] = [];
  for (const way of ways) {
    let piece: Point[] = [];
    for (const p of way) {
      if (p) piece.push(p);
      else if (piece.length) {
        if (piece.length > 1) pieces.push(piece);
        piece = [];
      }
    }
    if (piece.length > 1) pieces.push(piece);
  }
  // Coastline ways share their end nodes and keep one direction: join each end to the piece that starts there.
  const starts = new Map<string, number>(pieces.map((piece, i) => [key(piece[0]), i]));
  const used = new Set<number>();
  const chains: Point[][] = [];
  for (let i = 0; i < pieces.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    let chain = pieces[i];
    for (let next = starts.get(key(chain.at(-1)!)); next !== undefined && !used.has(next); next = starts.get(key(chain.at(-1)!))) {
      used.add(next);
      chain = chain.concat(pieces[next].slice(1));
    }
    for (let previous = pieces.findIndex((piece, j) => !used.has(j) && key(piece.at(-1)!) === key(chain[0])); previous >= 0; previous = pieces.findIndex((piece, j) => !used.has(j) && key(piece.at(-1)!) === key(chain[0]))) {
      used.add(previous);
      chain = pieces[previous].slice(0, -1).concat(chain);
    }
    chains.push(chain);
  }

  const inside = (p: Point) => p.x >= 0 && p.y >= 0 && p.x <= size && p.y <= size;
  const perimeter = 4 * size;
  // Position along the edge, counter-clockwise on the north-up map: north edge westwards from the north-east corner.
  const edge = (p: Point): { p: Point; t: number } => {
    const x = Math.max(0, Math.min(size, p.x)),
      y = Math.max(0, Math.min(size, p.y));
    const gaps = [y, x, size - y, size - x],
      side = gaps.indexOf(Math.min(...gaps));
    if (side === 0) return { p: { x, y: 0 }, t: size - x };
    if (side === 1) return { p: { x: 0, y }, t: size + y };
    if (side === 2) return { p: { x, y: size }, t: 2 * size + x };
    return { p: { x: size, y }, t: 4 * size - y };
  };
  const corners = [
    { x: size, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: size },
    { x: size, y: size },
  ];
  const ahead = (from: number, to: number) => (((to - from) % perimeter) + perimeter) % perimeter;
  const runs: { path: Point[]; enter: number; exit: number }[] = [];
  const landRings: Point[][] = [],
    seaRings: Point[][] = [];
  for (const chain of chains) {
    const closed = chain.length > 3 && key(chain[0]) === key(chain.at(-1)!);
    if (closed && chain.every(inside)) {
      const ring = chain.slice(0, -1);
      (ringArea(ring) < 0 ? landRings : seaRings).push(ring);
      continue;
    }
    // A closed ring crossing the edge is clipped from an outside vertex, so no run is split at its seam.
    const outside = closed ? chain.findIndex(p => !inside(p)) : 0;
    const path = closed ? chain.slice(outside, -1).concat(chain.slice(0, outside + 1)) : chain;
    for (const run of clipOsmLine(path, size)) {
      const enter = edge(run[0]),
        exit = edge(run.at(-1)!);
      runs.push({ path: [...(same(enter.p, run[0]) ? [] : [enter.p]), ...run, ...(same(exit.p, run.at(-1)!) ? [] : [exit.p])], enter: enter.t, exit: exit.t });
    }
  }
  if (!runs.length && !landRings.length && !seaRings.length) return [];

  // Land: from each run's exit, follow the edge counter-clockwise (land on the left) to the next run's entry.
  const land: Point[][] = [];
  const walked = new Set<number>();
  for (let start = 0; start < runs.length; start++) {
    if (walked.has(start)) continue;
    const ring: Point[] = [];
    for (let current = start, guard = 0; guard <= runs.length; guard++) {
      walked.add(current);
      ring.push(...runs[current].path);
      let next = -1,
        gap = Infinity;
      for (let j = 0; j < runs.length; j++) {
        if (walked.has(j) && j !== start) continue;
        const d = ahead(runs[current].exit, runs[j].enter);
        if (d < gap) [next, gap] = [j, d];
      }
      ring.push(
        ...corners
          .map((corner, k) => ({ corner, d: ahead(runs[current].exit, k * size) }))
          .filter(({ d }) => d > 0 && d < gap)
          .sort((a, b) => a.d - b.d)
          .map(({ corner }) => corner),
      );
      if (next === start || next < 0) break;
      current = next;
    }
    if (ring.length >= 3) land.push(ring);
  }
  // Without a run crossing the square, islands lie in the sea and sea pockets in the land.
  if (!runs.length && !landRings.length) land.push(corners);
  const square: Polygon = [pair(corners)];
  let sea: MultiPolygon = polygonClipping.difference(square, ...[...land, ...landRings].map(ring => [pair(ring)] as Polygon));
  if (seaRings.length) sea = polygonClipping.intersection(polygonClipping.union(sea, ...seaRings.map(ring => [pair(ring)] as Polygon)), square);
  return sea.map(([outer, ...holes]) => {
    const points = (ring: [number, number][]) => ring.slice(0, -1).map(([x, y]) => ({ x, y }));
    return { outer: points(outer), holes: holes.map(points) };
  });
}

export function clipOsmArea(area: Area, size: number): Area[] {
  const { outer, holes } = area;
  const inside = (p: Point) => p.x >= 0 && p.y >= 0 && p.x <= size && p.y <= size;
  if (outer.every(inside) && holes.every(ring => ring.every(inside))) return [area];
  if (outer.every(p => p.x < 0) || outer.every(p => p.x > size) || outer.every(p => p.y < 0) || outer.every(p => p.y > size)) return [];
  const polygon: Polygon = [outer, ...holes].map(ring => ring.map(({ x, y }) => [x, y]));
  const square: Polygon = [
    [
      [0, 0],
      [size, 0],
      [size, size],
      [0, size],
      [0, 0],
    ],
  ];
  return polygonClipping.intersection(polygon, square).map(([outer, ...holes]) => {
    const points = (ring: [number, number][]) => ring.slice(0, -1).map(([x, y]) => ({ x, y }));
    return { outer: points(outer), holes: holes.map(points) };
  });
}
