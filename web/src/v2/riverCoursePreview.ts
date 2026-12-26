import type { Vec2, World } from '../gen/types';
import { channelWidth, type RiverLine } from '../ui/riverVectors';
import type { RiverCreation, VectorWater } from '../ui/vectorWater';
import type { V2TerrainLayer } from './terrainProjection';
import { manualEditsOf } from './riverManualEdits';

export function creationWater(world?: World): VectorWater | undefined {
  const water = (world?.terrain as V2TerrainLayer | undefined)?.v2NativeTerrain?.water;
  if (water?.rivers && water.editSource?.height.length === water.hydro.n ** 2) return water;
}

/** Cells touched by the drawn channel width (twin: channel_cells in rust/crates/terrain/src/vector_water/course.rs). */
function channelCells(line: RiverLine, n: number, size: number, scale: number, visit: (cell: number) => void): void {
  const at = (v: number): number => Math.max(0, Math.min(n - 1, Math.floor(v / size)));
  for (let i = 1; i < line.points.length / 2; i++) {
    const [x, y, u, v] = line.points.slice(2 * i - 2, 2 * i + 2),
      reach = size * Math.SQRT1_2 + 0.5 * channelWidth(Math.max(line.area[i - 1] ?? 0, line.area[i] ?? 0), scale),
      [dx, dy] = [u - x, v - y],
      length2 = dx * dx + dy * dy;
    for (let row = at(Math.min(y, v) - reach); row <= at(Math.max(y, v) + reach); row++)
      for (let col = at(Math.min(x, u) - reach); col <= at(Math.max(x, u) + reach); col++) {
        const px = (col + 0.5) * size - x,
          py = (row + 0.5) * size - y,
          t = length2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / length2)) : 0;
        if (Math.hypot(px - t * dx, py - t * dy) <= reach) visit(row * n + col);
      }
  }
}

// The river a cell belongs to: the physical ownership retained by the native primary lines, then their drawn beds and
// side channels, which can be displaced from these cells. Where several meet, the one with the largest catchment.
const ownership = new WeakMap<VectorWater, Map<number, RiverLine>>();
function riverCells(water: VectorWater): Map<number, RiverLine> {
  let cells = ownership.get(water);
  if (cells) return cells;
  cells = new Map<number, RiverLine>();
  const { receiver, n, width } = water.hydro,
    beds = new Map<number, RiverLine>(),
    size = (line: RiverLine): number => line.area.at(-1) ?? 0,
    take = (map: Map<number, RiverLine>, cell: number, line: RiverLine): void => {
      const held = map.get(cell);
      if (!held || size(line) > size(held)) map.set(cell, line);
    },
    primary = new Map<number, RiverLine>();
  for (const line of water.rivers!.rivers) {
    if (line.id === undefined || !line.reachCells?.length) continue;
    const end = line.reachCells.at(-1)!;
    let at = line.reachCells[0];
    for (let i = 0; i < receiver.length && at >= 0 && at < receiver.length; i++) {
      if (at === end && (line.joins ?? -1) >= 0) break;
      take(cells, at, line);
      if (at === end) break;
      at = receiver[at];
    }
    primary.set(line.id, line);
  }
  const rivers = water.rivers!;
  for (const line of [...primary.values(), ...(rivers.braids ?? []), ...(rivers.distributaries ?? [])]) {
    const host = line.id !== undefined && primary.get(line.id);
    if (host) channelCells(line, n, width / n, rivers.widthScale ?? 1, cell => take(beds, cell, host));
  }
  for (const [cell, line] of beds) if (!cells.has(cell)) cells.set(cell, line);
  ownership.set(water, cells);
  return cells;
}

/** Closest projection onto the host within this physical cell, or the nearest point of its bed where a meander lies
 * beside its valley cells. Native replay repeats the search on the rebuilt geometry before publishing a tributary. */
function junctionPoint(line: RiverLine, x: number, y: number, size: number): Vec2 {
  const cx = (x + 0.5) * size,
    cy = (y + 0.5) * size;
  let distance = Infinity,
    inside = false,
    point: Vec2 | undefined;
  for (let i = 2; i < line.points.length; i += 2) {
    const ax = line.points[i - 2],
      ay = line.points[i - 1];
    const dx = line.points[i] - ax,
      dy = line.points[i + 1] - ay;
    const length2 = dx * dx + dy * dy;
    if (!length2) continue;
    let enter = 0,
      leave = 1;
    for (const [start, delta, centre] of [
      [ax, dx, cx],
      [ay, dy, cy],
    ]) {
      const low = centre - size / 2,
        high = centre + size / 2;
      if (delta === 0) {
        if (start < low || start > high) leave = -1;
      } else {
        const a = (low - start) / delta,
          b = (high - start) / delta;
        enter = Math.max(enter, Math.min(a, b));
        leave = Math.min(leave, Math.max(a, b));
      }
    }
    const within = enter <= leave;
    if (!within) {
      if (inside) continue;
      [enter, leave] = [0, 1];
    }
    const t = Math.min(leave, Math.max(enter, ((cx - ax) * dx + (cy - ay) * dy) / length2));
    const px = ax + t * dx,
      py = ay + t * dy,
      d = Math.hypot(px - cx, py - cy);
    if (d < distance || (within && !inside)) {
      distance = d;
      inside = within;
      point = { x: px, y: py };
    }
  }
  if (!point) throw new Error('This drainage channel has no editable receiving river.');
  return point;
}

export interface RiverCourse {
  intent: RiverCreation;
  path: Vec2[];
  /** What it ends in; 'edge': it leaves the map. */
  receiver: 'lake' | 'sea' | 'river' | 'edge';
}
/** The way down from a source: the physical drainage receivers to the first water, or to the map edge. Native replay
 * also checks occupied channel widths, available incision depth and shoreline geometry before the editor can publish
 * the change. `moved`: the source cell of the authored river that is given another source. */
export function previewRiverCourse(water: VectorWater | undefined, source: Vec2, moved?: number): RiverCourse {
  if (!water?.editSource || !water.rivers) throw new Error('This map has no editable river source.');
  const { n, width, receiver, accumulation, sea } = water.hydro;
  const size = width / n;
  if (![source.x, source.y].every(v => Number.isFinite(v) && v >= 0 && v < width)) throw new Error('Choose a dry source inside the map.');
  const sourceCell = Math.floor(source.y / size) * n + Math.floor(source.x / size);
  if (sea[sourceCell] || water.lake[sourceCell]) throw new Error('Choose a dry source inside the map.');
  if (water.editSource.creations?.some(c => c.sourceCell === sourceCell)) throw new Error('This source already has an authored river.');
  // Where a river was deleted, its valley has none to join any more.
  const threshold = manualEditsOf(water).deletedSources.length ? water.editSource.settings.riverArea * 1e6 : Infinity;
  const rivers = riverCells(water);
  const seen = new Set<number>();
  const path: Vec2[] = [];
  let cell = sourceCell;
  for (;;) {
    const x = cell % n,
      y = Math.floor(cell / n);
    path.push({ x: (x + 0.5) * size, y: (y + 0.5) * size });
    if (sea[cell] || water.lake[cell]) return { intent: { sourceCell, terminalCell: cell }, path, receiver: sea[cell] ? 'sea' : 'lake' };
    const host = rivers.get(cell);
    if (host && host.reachCells![0] !== moved) {
      if (cell === sourceCell) throw new Error('Choose a dry source outside the existing channel.');
      path[path.length - 1] = junctionPoint(host, x, y, size);
      return { intent: { sourceCell, terminalCell: cell, receiverSourceCell: host.reachCells![0] }, path, receiver: 'river' };
    }
    if (accumulation[cell] >= threshold) throw new Error('This course runs into the valley of a deleted river. Choose a source that drains to existing water.');
    if (!Number.isFinite(accumulation[cell]) || accumulation[cell] <= 0) throw new Error('The selected course has no continuous runoff.');
    seen.add(cell);
    const next = receiver[cell];
    if (next < 0) {
      if (cell === sourceCell) throw new Error('Choose a dry source inside the map.');
      const edge = (at: number): number => (at === 0 ? 0 : at === n - 1 ? width : (at + 0.5) * size);
      path.push({ x: edge(x), y: edge(y) });
      return { intent: { sourceCell, terminalCell: cell }, path, receiver: 'edge' };
    }
    if (!Number.isInteger(next) || next >= n * n || seen.has(next) || Math.abs((next % n) - x) > 1 || Math.abs(Math.floor(next / n) - y) > 1) throw new Error('The selected course has no connected drainage path.');
    cell = next;
  }
}
