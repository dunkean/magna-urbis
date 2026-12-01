import { marchingSquares } from '../../web/src/gen/terrain/contour';
import type { TerrainData } from './terrain';

/** Close land outside the tile, including mainland edges and holes, then smooth
 * the sub-cell contour. SVG antialiases this boundary at the actual screen zoom. */
export function terrainLandClip(terrain: TerrainData): string {
  const n = terrain.resolution,
    cell = terrain.width / n,
    size = n + 4;
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const sx = Math.max(0, Math.min(n - 1, x - 2)),
        sy = Math.max(0, Math.min(n - 1, y - 2));
      const h = terrain.height[sy * n + sx];
      field[y * size + x] = x === 0 || y === 0 || x === size - 1 || y === size - 1 ? -Math.max(1, Math.abs(h)) : h;
    }
  const paths = marchingSquares(field, size, size, 0, cell, -1.5 * cell, -1.5 * cell);
  return paths
    .map(path => {
      const points = path.pts;
      if (!path.closed || points.length < 3) return '';
      const middle = (i: number, j: number): string => `${((points[i].x + points[j].x) / 2).toFixed(3)},${((points[i].y + points[j].y) / 2).toFixed(3)}`;
      return `M${middle(points.length - 1, 0)}` + points.map((point, i) => `Q${point.x.toFixed(3)},${point.y.toFixed(3)} ${middle(i, (i + 1) % points.length)}`).join('') + 'Z';
    })
    .join('');
}
