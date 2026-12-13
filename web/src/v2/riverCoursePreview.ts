import type { Vec2, World } from '../gen/types';
import type { RiverLine } from '../ui/riverVectors';
import type { RiverCreation, VectorWater } from '../ui/vectorWater';
import type { V2TerrainLayer } from './terrainProjection';
import { manualEditsOf } from './riverManualEdits';

export function creationWater(world?: World): VectorWater | undefined {
  const water = (world?.terrain as V2TerrainLayer | undefined)?.v2NativeTerrain?.water;
  if (water?.rivers && water.editSource?.height.length === water.hydro.n ** 2) return water;
}

// Trace the physical ownership retained by the native primary lines. Drawn meanders
// may be displaced from these cells, and side channels can share a primary stream ID.
const ownership = new WeakMap<VectorWater, Map<number, RiverLine | null>>();
function riverCells(water: VectorWater) {
  let cells = ownership.get(water);
  if (cells) return cells;
  cells = new Map<number, RiverLine | null>();
  const { receiver } = water.hydro;
  for (const line of water.rivers!.rivers) {
    if (line.id === undefined || !line.reachCells?.length) continue;
    const end = line.reachCells.at(-1)!;
    let at = line.reachCells[0];
    for (let i = 0; i < receiver.length && at >= 0 && at < receiver.length; i++) {
      if (at === end && (line.joins ?? -1) >= 0) break;
      cells.set(at, cells.has(at) ? null : line);
      if (at === end) break;
      at = receiver[at];
    }
  }
  ownership.set(water, cells);
  return cells;
}

/** Closest projection onto the host within this physical cell. Native replay repeats
 * the check on the rebuilt geometry before publishing a tributary. */
function junctionPoint(line: RiverLine, x: number, y: number, size: number): Vec2 {
  const cx = (x + 0.5) * size,
    cy = (y + 0.5) * size;
  let distance = Infinity,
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
    if (enter > leave) continue;
    const t = Math.min(leave, Math.max(enter, ((cx - ax) * dx + (cy - ay) * dy) / length2));
    const px = ax + t * dx,
      py = ay + t * dy,
      d = Math.hypot(px - cx, py - cy);
    if (d < distance) {
      distance = d;
      point = { x: px, y: py };
    }
  }
  if (!point) throw new Error('The receiving river bends outside its drainage cell here.');
  return point;
}

/** Preview the physical drainage receivers. Native replay also checks occupied channel widths,
 * available incision depth and shoreline geometry before the editor can publish the change. */
export function previewRiverCourse(water: VectorWater | undefined, source: Vec2): { intent: RiverCreation; path: Vec2[]; receiver: 'lake' | 'sea' | 'river' } {
  if (!water?.editSource || !water.rivers) throw new Error('This map has no editable river source.');
  const { n, width, receiver, accumulation, sea } = water.hydro;
  const size = width / n;
  if (![source.x, source.y].every(v => Number.isFinite(v) && v >= 0 && v < width)) throw new Error('Choose a dry source inside the map.');
  const sourceCell = Math.floor(source.y / size) * n + Math.floor(source.x / size);
  if (sea[sourceCell] || water.lake[sourceCell]) throw new Error('Choose a dry source inside the map.');
  if (water.editSource.creations?.some(c => c.sourceCell === sourceCell)) throw new Error('This source already has an authored river.');
  const threshold = water.editSource.settings.riverArea * 1e6;
  const primary = riverCells(water);
  const seen = new Set<number>();
  const path: Vec2[] = [];
  let cell = sourceCell;
  for (;;) {
    const x = cell % n,
      y = Math.floor(cell / n);
    path.push({ x: (x + 0.5) * size, y: (y + 0.5) * size });
    if (sea[cell] || water.lake[cell]) return { intent: { sourceCell, terminalCell: cell }, path, receiver: sea[cell] ? 'sea' : 'lake' };
    const host = primary.get(cell);
    if (host === null) throw new Error('Several channels meet at this drainage cell.');
    if (host) {
      if (cell === sourceCell) throw new Error('Choose a dry source outside the existing channel.');
      path[path.length - 1] = junctionPoint(host, x, y, size);
      return { intent: { sourceCell, terminalCell: cell, receiverSourceCell: host.reachCells![0] }, path, receiver: 'river' };
    }
    if (accumulation[cell] >= threshold) throw new Error(manualEditsOf(water).deletedSources.length ? 'This course runs into the valley of a deleted river. Choose a source that drains to existing water.' : 'This drainage channel has no editable receiving river.');
    if (!Number.isFinite(accumulation[cell]) || accumulation[cell] <= 0) throw new Error('The selected course has no continuous runoff.');
    seen.add(cell);
    const next = receiver[cell];
    if (next < 0) throw new Error('The source drains to the map edge without reaching water.');
    if (!Number.isInteger(next) || next >= n * n || seen.has(next) || Math.abs((next % n) - x) > 1 || Math.abs(Math.floor(next / n) - y) > 1) throw new Error('The selected course has no connected drainage path.');
    cell = next;
  }
}
