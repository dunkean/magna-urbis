/** Lightweight elevation contours, computed once from retained ground and cached with the preview. */
import type { World } from '../gen/types';
import { marchingSquares, type ContourPath } from '../gen/terrain/contour';
import { sampleGrid } from '../gen/core/grid';
import { polylineLength, simplify } from '../gen/core/geom';

export interface PlanRelief {
  interval: number;
  contours: ContourPath[];
}

/** Lowest and highest dry ground (m): what the relief actually generated. */
export function landHeightRange(world: World): [number, number] {
  let min = Infinity,
    max = -Infinity;
  for (const z of world.terrain.height.data) {
    const land = Math.max(0, z);
    if (land < min) min = land;
    if (land > max) max = land;
  }
  return Number.isFinite(min) ? [min, max] : [0, 0];
}

/** A bounded coarse grid and at most 24 levels keep the one-off preview work small. Flat ground stays unmarked. */
export function planRelief(world: World): PlanRelief | undefined {
  const grid = world.terrain.height, { w, h } = grid;
  const [min, max] = landHeightRange(world);
  if (w < 3 || h !== w || !(max - min >= 4)) return undefined;
  const target = Math.max(2, (max - min) / 24), unit = 10 ** Math.floor(Math.log10(target));
  const interval = [1, 2, 5, 10].find(step => step * unit >= target)! * unit;
  const n = Math.min(128, w), cell = world.mapSize / n;
  const source = { ...grid, cell: world.mapSize / w };
  const heights = Float32Array.from({ length: n * n }, (_, k) => sampleGrid(source, (k % n + 0.5) * cell, (Math.floor(k / n) + 0.5) * cell));
  const contours: ContourPath[] = [];
  for (let level = Math.max(interval, Math.ceil(min / interval) * interval); level < max; level += interval) {
    for (const path of marchingSquares(heights, n, n, level, cell, cell / 2, cell / 2)) {
      if (polylineLength(path.pts) < cell * 2) continue;
      contours.push({ pts: simplify(path.pts, cell * 0.05), closed: path.closed });
    }
  }
  return contours.length ? { interval, contours } : undefined;
}
