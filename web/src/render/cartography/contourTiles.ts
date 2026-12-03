import type { PathGeometry } from '../gpu/contract';
import type { Rect4 } from '../view';

export const CHUNKS_PER_SIDE = 16;
export interface ContourTile extends Rect4 {
  full: PathGeometry;
  mid?: PathGeometry;
  far?: PathGeometry;
}
export type ContourTiles = Record<'thin' | 'index', ContourTile[]>;

/** Contour data is absolute M/L/Z only, written with fixed decimals. A character scan: map-wide sets hold megabytes,
 * which a regular expression and split parse an order of magnitude slower. `point` gets each vertex and the offset of
 * its command, `close` each Z. */
export function scanContourPath(d: string, point: (move: boolean, x: number, y: number, at: number) => void, close?: () => void): void {
  const n = d.length;
  let i = 0;
  const num = (): number => {
    let sign = 1,
      whole = 0,
      frac = 0,
      div = 1,
      c = d.charCodeAt(i);
    if (c === 45) {
      sign = -1;
      i++;
    }
    while (i < n && (c = d.charCodeAt(i)) >= 48 && c <= 57) {
      whole = whole * 10 + c - 48;
      i++;
    }
    if (d.charCodeAt(i) === 46) {
      i++;
      while (i < n && (c = d.charCodeAt(i)) >= 48 && c <= 57) {
        frac = frac * 10 + c - 48;
        div *= 10;
        i++;
      }
    }
    return sign * (whole + frac / div);
  };
  while (i < n) {
    const at = i,
      c = d.charCodeAt(i++);
    if (c === 90) close?.();
    else if (c === 77 || c === 76) {
      const x = num();
      i++;
      const y = num();
      point(c === 77, x, y, at);
    }
  }
}
/** Keep each isoline intact. A tile's bounds include every bend, even beyond its nominal square. */
export function splitContourLines(d: string, size: number): (Rect4 & { d: string })[] {
  const cell = size / CHUNKS_PER_SIDE,
    squares = new Map<number, { minX: number; minY: number; maxX: number; maxY: number; parts: string[] }>();
  let start = -1,
    minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const square = (v: number): number => Math.max(0, Math.min(CHUNKS_PER_SIDE - 1, Math.floor(v / cell)));
  const flush = (end: number): void => {
    if (start < 0 || !(maxX >= minX)) return;
    const key = square((minY + maxY) / 2) * CHUNKS_PER_SIDE + square((minX + maxX) / 2);
    let sq = squares.get(key);
    if (!sq) squares.set(key, (sq = { minX, minY, maxX, maxY, parts: [] }));
    sq.minX = Math.min(sq.minX, minX);
    sq.minY = Math.min(sq.minY, minY);
    sq.maxX = Math.max(sq.maxX, maxX);
    sq.maxY = Math.max(sq.maxY, maxY);
    sq.parts.push(d.slice(start, end));
  };
  scanContourPath(d, (move, x, y, at) => {
    if (move) {
      flush(at);
      start = at;
      minX = minY = Infinity;
      maxX = maxY = -Infinity;
    }
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  });
  flush(d.length);
  return [...squares.values()].map(({ parts, ...box }) => ({ ...box, d: parts.join('') }));
}

interface TileRun {
  key: number;
  points: number[];
  closed: boolean;
  neighbours: [number, number, number, number];
}

/** Split at actual cell edges. Keep one neighbour beyond each end so adjacent strips have
 * identical extrusion normals, including when one side has already received its fine LOD. */
function contourRuns(d: string, size: number, emit: (run: TileRun) => void): void {
  const cell = size / CHUNKS_PER_SIDE;
  const coordinate = (x: number) => Math.max(0, Math.min(CHUNKS_PER_SIDE - 1, Math.floor(x / cell)));
  const runs: TileRun[] = [],
    cuts: number[] = [];
  let ax = 0,
    ay = 0,
    startX = 0,
    startY = 0,
    started = false;
  const add = (x0: number, y0: number, x1: number, y1: number) => {
    if (x0 === x1 && y0 === y1) return;
    const key = coordinate((y0 + y1) / 2) * CHUNKS_PER_SIDE + coordinate((x0 + x1) / 2);
    let run = runs[runs.length - 1];
    if (!run || run.key !== key || run.points.length >= 4096) {
      run = { key, points: [x0, y0], closed: false, neighbours: [x0, y0, x1, y1] };
      runs.push(run);
    }
    run.points.push(x1, y1);
  };
  const crossings = (a: number, b: number) => {
    const first = Math.max(1, Math.floor(Math.min(a, b) / cell) + 1);
    const last = Math.min(CHUNKS_PER_SIDE - 1, Math.ceil(Math.max(a, b) / cell) - 1);
    for (let k = first; k <= last; k++) cuts.push((k * cell - a) / (b - a));
  };
  const lineTo = (x: number, y: number) => {
    if (!started) return;
    cuts.length = 0;
    crossings(ax, x);
    crossings(ay, y);
    let px = ax,
      py = ay,
      previous = 0;
    if (cuts.length > 1) cuts.sort((a, b) => a - b);
    for (const t of cuts) {
      if (t <= previous + 1e-12 || t >= 1 - 1e-12) continue;
      const bx = ax + t * (x - ax),
        by = ay + t * (y - ay);
      add(px, py, bx, by);
      px = bx;
      py = by;
      previous = t;
    }
    add(px, py, x, y);
    ax = x;
    ay = y;
  };
  const finish = (closed: boolean) => {
    if (closed) lineTo(startX, startY);
    for (let i = 0; i < runs.length; i++) {
      const run = runs[i],
        pts = run.points;
      if (closed && runs.length === 1) {
        pts.length -= 2;
        run.closed = true;
      } else {
        const before = runs[i - 1] ?? (closed ? runs[runs.length - 1] : undefined);
        const after = runs[i + 1] ?? (closed ? runs[0] : undefined);
        const prev = before?.points,
          next = after?.points;
        run.neighbours = [prev ? prev[prev.length - 4] : pts[0], prev ? prev[prev.length - 3] : pts[1], next ? next[2] : pts[pts.length - 2], next ? next[3] : pts[pts.length - 1]];
      }
      if (pts.length >= 4) emit(run);
    }
    runs.length = 0;
    started = false;
  };
  scanContourPath(
    d,
    (move, x, y) => {
      if (!move) return lineTo(x, y);
      finish(false);
      ax = startX = x;
      ay = startY = y;
      started = true;
    },
    () => finish(true),
  );
  finish(false);
}

/** Worker output is packed polylines. Dense cells are subdivided to bound individual uploads. */
export function prepareContourTiles(set: { thin: string; index: string }, size: number, spacing: number, transfer?: Transferable[]): ContourTiles {
  const tiles = (kind: 'thin' | 'index'): ContourTile[] => {
    type Chunk = { runs: TileRun[]; vertices: number; bounds: [number, number, number, number] };
    const byCell = new Map<number, Chunk>();
    const chunks: Chunk[] = [];
    contourRuns(set[kind], size, run => {
      const n = run.points.length / 2;
      let chunk = byCell.get(run.key);
      if (!chunk || chunk.vertices + n > 4096) {
        chunk = { runs: [], vertices: 0, bounds: [Infinity, Infinity, -Infinity, -Infinity] };
        byCell.set(run.key, chunk);
        chunks.push(chunk);
      }
      chunk.vertices += n;
      chunk.runs.push(run);
      const b = chunk.bounds;
      for (let i = 0; i < run.points.length; i += 2) {
        const x = run.points[i],
          y = run.points[i + 1];
        b[0] = Math.min(b[0], x);
        b[1] = Math.min(b[1], y);
        b[2] = Math.max(b[2], x);
        b[3] = Math.max(b[3], y);
      }
    });
    return chunks.map(({ runs, bounds }) => {
      const closed = Uint8Array.from(runs, run => Number(run.closed));
      const neighbours = Float32Array.from(runs.flatMap(run => run.neighbours));
      transfer?.push(closed.buffer, neighbours.buffer);
      const geometry = (step: number): PathGeometry => {
        const points: number[] = [],
          starts: number[] = [];
        for (const run of runs) {
          starts.push(points.length / 2);
          const p = run.points;
          const sharedStart = !run.closed && (run.neighbours[0] !== p[0] || run.neighbours[1] !== p[1]);
          const sharedEnd = !run.closed && (run.neighbours[2] !== p[p.length - 2] || run.neighbours[3] !== p[p.length - 1]);
          let last = 0;
          for (let i = 0; i < p.length; i += 2) {
            // Keep the immediate neighbours of open ends at every density, so the shared seam
            // normal is computed from exactly the same three vertices on either side.
            const endpoint = i === 0 || i === p.length - 2 || (sharedStart && i === 2) || (sharedEnd && i === p.length - 4);
            if (step && !endpoint && (p[i] - p[last]) ** 2 + (p[i + 1] - p[last + 1]) ** 2 < step ** 2) continue;
            points.push(p[i], p[i + 1]);
            last = i;
          }
          if (run.closed && points.length / 2 - starts[starts.length - 1] < 3) {
            points.length = 2 * starts[starts.length - 1];
            for (const value of p) points.push(value);
          }
        }
        starts.push(points.length / 2);
        const g = { points: new Float32Array(points), starts: new Uint32Array(starts), closed, neighbours, bbox: bounds };
        transfer?.push(g.points.buffer, g.starts.buffer);
        return g;
      };
      return { minX: bounds[0], minY: bounds[1], maxX: bounds[2], maxY: bounds[3], full: geometry(0), mid: spacing >= 2 ? geometry(2) : undefined, far: spacing >= 8 ? geometry(8) : undefined };
    });
  };
  return { thin: tiles('thin'), index: tiles('index') };
}
