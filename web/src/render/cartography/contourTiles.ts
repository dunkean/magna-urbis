import type { Rect4 } from '../view';

const CHUNKS_PER_SIDE = 16;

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
