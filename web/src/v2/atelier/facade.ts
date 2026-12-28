/** Recompose one continuous exterior wall, even when MU divides it among rooms.
 * All distances below are in metres along the selected facade. */
import { dot, lerp, polygonContains, scale, sub } from '../../gen/core/geom';
import { distToSeg } from '../../gen/geo/poly';
import { alongWall, wallsOf, type Wall } from '../interiors/walls';
import type { InteriorPlan, PlanStorey, Point } from './types';

type Range = [number, number];
const EPS = 1e-8;
const JOIN = 0.003; // Saved outlines are on a millimetre grid.
const PIER = 0.3;

function facade(walls: Wall[], target: Wall) {
  // Always order the same way, regardless of which room or ring winding was picked.
  const u = target.along;
  const axis = (Math.abs(u.x) > Math.abs(u.y) ? u.x : u.y) < 0 ? scale(u, -1) : u;
  const project = (p: Point) => dot(sub(p, target.a), axis);
  const depth = (p: Point) => dot(sub(p, target.a), target.inward);
  const line = walls
    .filter(w => w.outer && dot(w.inward, target.inward) > 0.99999 && Math.abs(depth(w.a)) <= JOIN && Math.abs(depth(w.b)) <= JOIN)
    .map(wall => {
      const a = project(wall.a),
        b = project(wall.b);
      return { wall, from: Math.min(a, b), to: Math.max(a, b), reversed: a > b };
    })
    .sort((a, b) => a.from - b.from);
  let first = line.findIndex(s => s.wall === target),
    last = first;
  while (first > 0 && line[first - 1].to >= line[first].from - JOIN) first--;
  while (last + 1 < line.length && line[last + 1].from <= line[last].to + JOIN) last++;
  const start = line[first].from;
  const parts = line.slice(first, last + 1).map(s => ({ ...s, from: s.from - start, to: s.to - start }));
  return { parts, length: line[last].to - start, x: (p: Point) => project(p) - start, depth };
}

/** Sorted intervals in which the centre of a window can stand. */
function spaces(s: PlanStorey, run: ReturnType<typeof facade>, width: number): Range[] {
  const { parts, x, depth, length } = run;
  const thick = parts[0].wall.thick;
  const reach = thick + 0.65;
  const blocked: Range[] = [];
  const exclude = (a: number, b: number) => blocked.push([a - width / 2 - PIER, b + width / 2 + PIER]);
  for (const { wall } of parts) {
    for (const { door } of wall.openings) if (door) exclude(x(door.at) - door.width / 2, x(door.at) + door.width / 2);
  }
  // Project only the portion of a stair or fireplace actually beside the
  // facade. A long flight running diagonally away must not block a whole room.
  for (const { outline } of [...s.stairs, ...s.hearths]) {
    const points: number[] = [];
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length],
        da = depth(a),
        db = depth(b);
      if (da >= -JOIN && da <= reach) points.push(x(a));
      for (const bound of [-JOIN, reach]) if (da < bound !== db < bound) points.push(x(lerp(a, b, (bound - da) / (db - da))));
    });
    if (points.length) exclude(Math.min(...points), Math.max(...points));
  }
  for (const stair of s.stairs)
    for (const p of [stair.foot, stair.head]) {
      if (depth(p) >= -JOIN && depth(p) <= reach) exclude(x(p) - 0.3, x(p) + 0.3);
    }
  blocked.sort((a, b) => a[0] - b[0]);
  const free: Range[] = [];
  for (const { from, to } of parts) {
    const corner = Math.max(PIER, thick);
    let lo = from + width / 2 + (from === 0 ? corner : 0.2);
    const hi = to - width / 2 - (to === length ? corner : 0.2);
    for (const [a, b] of blocked) {
      if (a > hi || lo > hi) break;
      if (lo <= a) free.push([lo, a]);
      lo = Math.max(lo, b);
    }
    if (lo <= hi + EPS) free.push([lo, Math.max(lo, hi)]);
  }
  return free;
}

function intersect(a: Range[], b: Range[]): Range[] {
  const both: Range[] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const lo = Math.max(a[i][0], b[j][0]),
      hi = Math.min(a[i][1], b[j][1]);
    if (lo <= hi + EPS) both.push([lo, Math.max(lo, hi)]);
    if (a[i][1] < b[j][1]) i++;
    else j++;
  }
  return both;
}

/** Greedy packing gives the true capacity. Reserving the suffix from the
 * right first lets each centre move towards its ideal without stranding any. */
function distribute(free: Range[], count: number, gap: number, ideal: number): number[] | undefined {
  const latest: number[] = [];
  let right = Infinity;
  for (let j = free.length - 1; j >= 0 && latest.length < count; j--) {
    const [a, b] = free[j];
    for (right = Math.min(right, b); right >= a - EPS && latest.length < count; right -= gap) latest.push(right);
  }
  if (latest.length !== count) return;
  const placed: number[] = [];
  let left = -Infinity;
  for (let i = 0; i < count; i++) {
    const target = ideal * (i + 0.5),
      limit = latest.pop()!;
    let best = Infinity;
    for (const [a, b] of free) {
      const lo = Math.max(left, a),
        hi = Math.min(limit, b);
      if (lo > hi + EPS) continue;
      const p = Math.max(lo, Math.min(hi, target));
      if (Math.abs(p - target) < Math.abs(best - target)) best = p;
    }
    if (!Number.isFinite(best)) return;
    placed.push(best);
    left = best + gap;
  }
  return placed;
}

/** A central partition or door can rule out a centred row (especially with an
 * odd count). Can the selected bays still admit a regular, slightly offset row?
 * Each pair bounds the common pitch, then each bay bounds the first centre. */
function regularize(row: number[], free: Range[], length: number, gap: number): number[] {
  if (row.length < 3) return row;
  const bays = row.map(x => free.find(([lo, hi]) => lo <= x + EPS && hi >= x - EPS)!);
  let min = gap,
    max = length;
  for (let j = 1; j < bays.length; j++)
    for (let i = 0; i < j; i++) {
      min = Math.max(min, (bays[j][0] - bays[i][1]) / (j - i));
      max = Math.min(max, (bays[j][1] - bays[i][0]) / (j - i));
      if (min > max + EPS) return row;
    }
  const pitch = Math.max(min, Math.min(max, length / row.length));
  const lo = Math.max(...bays.map(([a], i) => a - i * pitch));
  const hi = Math.min(...bays.map(([, b], i) => b - i * pitch));
  const first = Math.max(lo, Math.min(hi, (length - (row.length - 1) * pitch) / 2));
  return row.map((_, i) => first + i * pitch);
}

function arrange(free: Range[], length: number, count: number, gap: number): number[] | undefined {
  const mid = length / 2,
    half = Math.floor(count / 2),
    odd = count % 2,
    ideal = length / count;
  if (!odd || free.some(([a, b]) => a <= mid + EPS && mid <= b + EPS)) {
    if (!half) return [mid];
    const mirror = free.map(([a, b]): Range => [length - b, length - a]).reverse();
    const pairs = intersect(intersect(free, mirror), [[0, mid - gap * (odd ? 1 : 0.5)]]);
    // For a regular row every pair has to admit the same pitch. Intersect
    // the allowed pitches, then take the one closest to the natural spacing.
    let pitches: Range[] = [[gap, length]];
    for (let i = 0; i < half && pitches.length; i++) {
      const offset = (count - 1) / 2 - i;
      pitches = intersect(pitches, pairs.map(([a, b]): Range => [(mid - b) / offset, (mid - a) / offset]).reverse());
    }
    if (pitches.length) {
      const pitch = pitches.map(([a, b]) => Math.max(a, Math.min(b, ideal))).sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal))[0];
      return Array.from({ length: count }, (_, i) => mid + (i - (count - 1) / 2) * pitch);
    }
    const left = distribute(pairs, half, gap, ideal);
    if (left) return [...left, ...(odd ? [mid] : []), ...left.map(p => length - p).reverse()];
  }
  const row = distribute(free, count, gap, ideal);
  return row && regularize(row, free, length, gap);
}

export function setFacade(plan: InteriorPlan, level: number, at: Point, count: number, width: number, french: boolean): InteriorPlan {
  const error = (fr: string, en: string) => new Error(french ? fr : en);
  if (!Number.isInteger(count) || count < 0) throw error('Indiquez un nombre entier de fenêtres, ou zéro pour un mur aveugle.', 'Enter a whole number of windows, or zero for a blind wall.');
  if (count && (!Number.isFinite(width) || width <= 0)) throw error('Indiquez une largeur de fenêtre positive, en mètres.', 'Enter a positive window width in metres.');
  const result = structuredClone(plan);
  const storey = Number.isInteger(level) ? result.storeys[level] : undefined;
  if (!storey) throw error('Sélectionnez un niveau existant.', 'Select an existing level.');
  const walls = wallsOf(storey).filter(w => w.outer);
  const picked = walls.map(wall => ({ wall, distance: distToSeg(at, wall.a, wall.b) })).sort((a, b) => a.distance - b.distance)[0];
  if (!picked || !(picked.distance <= Math.max(0.75, picked.wall.thick + 0.15))) throw error('Cliquez près d’un mur extérieur de ce niveau.', 'Click near an exterior wall on this level.');
  const run = facade(walls, picked.wall);
  const replaced = new Set(run.parts.flatMap(({ wall }) => wall.openings.map(o => o.window)));
  storey.windows = storey.windows.filter(w => !replaced.has(w));
  if (!count) return result;
  if (count + storey.windows.length > 1024) throw error('Réduisez le nombre de fenêtres à 1 024 par niveau au maximum.', 'Reduce the total to at most 1,024 windows per level.');
  const free = spaces(storey, run, width);
  const gap = width + PIER;
  const positions = arrange(free, run.length, count, gap);
  if (!positions) {
    let next = -Infinity,
      max = 0;
    for (const [a, b] of free) {
      next = Math.max(next, a);
      const n = Math.max(0, Math.floor((b - next + EPS) / gap) + 1);
      max += n;
      next += n * gap;
    }
    throw error(`Cette façade accepte au maximum ${max} ${max === 1 ? 'fenêtre' : 'fenêtres'} de cette largeur. Réduisez le nombre ou la largeur des fenêtres.`, `This facade fits up to ${max} ${max === 1 ? 'window' : 'windows'} at this width. Reduce the count or width.`);
  }
  for (const p of positions) {
    const segment = run.parts.find(part => p >= part.from && p <= part.to)!;
    const { wall, from, to, reversed } = segment;
    const t = (p - from) / (to - from);
    const d = wall.length * (reversed ? 1 - t : t);
    const inside = alongWall(wall, d, 0.001);
    const room = storey.rooms.findIndex(r => polygonContains(r.outline, inside));
    if (room < 0) throw error('Vérifiez le contour de la pièce derrière cette façade.', 'Check the room outline behind this facade.');
    storey.windows.push({ at: alongWall(wall, d), along: wall.along, width, room });
  }
  return result;
}
