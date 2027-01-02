/** Paving carried to the next street. A paved street often stops a few metres short of another paved one, the last stretch
 * being the earth way that runs on through both. Seen close, the stones would stop in front of the crossroads: they are laid
 * on along that way to the axis of the street it meets. Drawing only: no path, width or rank changes. */
import type { Point } from '../../../../rust/bridge/urban';

export interface MouthStreet {
  path: readonly Point[];
  width: number;
  /** Laid with stone, brick, wood or asphalt. */ stone: boolean;
}
/** Points added beyond the first and the last vertex of a street, from that vertex outwards. */
export interface PavedMouth {
  start: readonly Point[];
  end: readonly Point[];
}
/** Longest earth stretch paved over between two paved streets, edge to edge, metres. */
const REACH = 9;
const CELL = 24;
const keyOf = (p: Point): string => `${Math.round(p.x * 50)},${Math.round(p.y * 50)}`;
const NONE: readonly Point[] = [];

export function pavedMouths(streets: readonly MouthStreet[]): ReadonlyMap<number, PavedMouth> {
  const out = new Map<number, PavedMouth>(),
    nodes = new Map<string, [street: number, vertex: number][]>(),
    grid = new Map<number, [street: number, vertex: number][]>();
  if (!streets.some(s => s.stone) || streets.every(s => s.stone)) return out;
  const cell = (x: number, y: number): number => Math.floor(x / CELL) * 1048576 + Math.floor(y / CELL);
  streets.forEach(({ path, stone }, i) => {
    path.forEach((p, k) => {
      const at = nodes.get(keyOf(p));
      if (at) at.push([i, k]);
      else nodes.set(keyOf(p), [[i, k]]);
    });
    if (stone)
      for (let k = 1; k < path.length; k++) {
        const a = path[k - 1],
          b = path[k];
        for (let x = Math.floor(Math.min(a.x, b.x) / CELL); x <= Math.floor(Math.max(a.x, b.x) / CELL); x++)
          for (let y = Math.floor(Math.min(a.y, b.y) / CELL); y <= Math.floor(Math.max(a.y, b.y) / CELL); y++) {
            const c = cell(x * CELL, y * CELL),
              row = grid.get(c);
            if (row) row.push([i, k]);
            else grid.set(c, [[i, k]]);
          }
      }
  });
  /** Share of a-b at which it first meets the axis of a paved street other than `own`, and that street. */
  const meets = (a: Point, b: Point, own: number): { t: number; street: number } | undefined => {
    let best: { t: number; street: number } | undefined;
    const dx = b.x - a.x,
      dy = b.y - a.y;
    for (const c of new Set([cell(a.x, a.y), cell(b.x, b.y), cell(a.x, b.y), cell(b.x, a.y)]))
      for (const [i, k] of grid.get(c) ?? []) {
        if (i === own) continue;
        const p = streets[i].path[k - 1],
          q = streets[i].path[k],
          ex = q.x - p.x,
          ey = q.y - p.y,
          det = dx * ey - dy * ex;
        if (Math.abs(det) < 1e-9) continue;
        const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / det,
          u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / det;
        // A node falls on the axis within a rounding.
        if (t > 1e-6 && t < 1 + 1e-3 && u > -1e-3 && u < 1 + 1e-3 && (!best || t < best.t)) best = { t: Math.min(1, t), street: i };
      }
    return best;
  };
  const carry = (own: number, at: Point): readonly Point[] => {
    const here = (nodes.get(keyOf(at)) ?? []).filter(([i]) => i !== own);
    if (here.some(([i]) => streets[i].stone)) return NONE;
    let best = NONE,
      shortest = Infinity;
    for (const [i, k] of here)
      for (const step of [1, -1]) {
        const path = streets[i].path,
          run: Point[] = [];
        let from = at,
          length = 0;
        // No street is wider than 40 m: farther, whatever it meets is out of reach.
        for (let v = k + step; v >= 0 && v < path.length && length < REACH + 20; v += step) {
          // A cell at most at a time, so that the four corners above cover the piece.
          const whole = Math.hypot(path[v].x - from.x, path[v].y - from.y),
            share = Math.min(1, (REACH + 20 - length) / (whole || 1)),
            to = share < 1 ? { x: from.x + (path[v].x - from.x) * share, y: from.y + (path[v].y - from.y) * share } : path[v],
            pieces = Math.ceil((whole * share) / CELL) || 1;
          let hit: { t: number; street: number } | undefined,
            a = from;
          for (let n = 1; n <= pieces && !hit; n++) {
            const b = { x: from.x + ((to.x - from.x) * n) / pieces, y: from.y + ((to.y - from.y) * n) / pieces };
            hit = meets(a, b, own);
            if (hit) {
              const p = { x: a.x + (b.x - a.x) * hit.t, y: a.y + (b.y - a.y) * hit.t },
                total = length + Math.hypot(p.x - from.x, p.y - from.y);
              if (total - streets[hit.street].width / 2 <= REACH && total < shortest) {
                best = [...run, p];
                shortest = total;
              }
            }
            a = b;
          }
          if (hit || share < 1) break;
          run.push(path[v]);
          length += whole;
          from = path[v];
        }
      }
    return best;
  };
  streets.forEach(({ path, stone }, i) => {
    if (!stone || path.length < 2) return;
    const start = carry(i, path[0]),
      end = carry(i, path[path.length - 1]);
    if (start.length || end.length) out.set(i, { start, end });
  });
  return out;
}
