/** Lightweight elevation contours, computed once from retained ground and cached with the preview. */
import type { World } from '../gen/types';
import { marchingSquares, type ContourPath } from '../gen/terrain/contour';
import { sampleGrid } from '../gen/core/grid';
import { polylineLength, simplify } from '../gen/core/geom';

export interface PlanRelief {
  interval: number;
  contours: ContourPath[];
  /** Hillshade on the contour grid (`side` x `side`, row-major): 128 is flat ground, lower is shadow, higher is light. */
  shade?: { side: number; data: Uint8Array };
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
  const grid = world.terrain.height,
    { w, h } = grid;
  const [min, max] = landHeightRange(world);
  if (w < 3 || h !== w || !(max - min >= 4)) return undefined;
  const target = Math.max(2, (max - min) / 24),
    unit = 10 ** Math.floor(Math.log10(target));
  const interval = [1, 2, 5, 10].find(step => step * unit >= target)! * unit;
  const n = Math.min(128, w),
    cell = world.mapSize / n;
  const source = { ...grid, cell: world.mapSize / w };
  const heights = Float32Array.from({ length: n * n }, (_, k) => sampleGrid(source, ((k % n) + 0.5) * cell, (Math.floor(k / n) + 0.5) * cell));
  const contours: ContourPath[] = [];
  for (let level = Math.max(interval, Math.ceil(min / interval) * interval); level < max; level += interval) {
    for (const path of marchingSquares(heights, n, n, level, cell, cell / 2, cell / 2)) {
      if (polylineLength(path.pts) < cell * 2) continue;
      contours.push({ pts: simplify(path.pts, cell * 0.05), closed: path.closed });
    }
  }
  return contours.length ? { interval, contours, shade: hillshade(heights, n, cell) } : undefined;
}

/** Light from the upper left, like the studio relief. A town-sized map holds gentle slopes: the vertical exaggeration
 * brings its steeper slopes (90th percentile) to about 40 degrees so the relief reads at first sight. */
function hillshade(heights: Float32Array, n: number, cell: number): { side: number; data: Uint8Array } {
  const at = (x: number, y: number) => heights[Math.min(n - 1, Math.max(0, y)) * n + Math.min(n - 1, Math.max(0, x))];
  const gx = new Float32Array(n * n),
    gy = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      gx[y * n + x] = (at(x + 1, y) - at(x - 1, y)) / (2 * cell);
      gy[y * n + x] = (at(x, y + 1) - at(x, y - 1)) / (2 * cell);
    }
  const slopes = Float32Array.from(gx, (dx, k) => Math.hypot(dx, gy[k])).sort();
  const steep = slopes[Math.floor(0.9 * (slopes.length - 1))];
  const exaggeration = steep > 0 ? Math.min(40, Math.max(1, Math.tan((40 * Math.PI) / 180) / steep)) : 1;
  // azimuth 315 degrees, altitude 45 degrees
  const [lx, ly, lz] = [-0.5, -0.5, Math.SQRT1_2];
  const data = new Uint8Array(n * n);
  for (let k = 0; k < n * n; k++) {
    const nx = -gx[k] * exaggeration,
      ny = -gy[k] * exaggeration;
    const light = (nx * lx + ny * ly + lz) / Math.hypot(nx, ny, 1);
    data[k] = Math.round(128 + 127 * Math.max(-1, Math.min(1, (light - lz) / lz)));
  }
  return { side: n, data };
}
