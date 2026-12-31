import type { LandDetail } from '../../../../rust/bridge/terrainForest';
import { LAND_CLASSES } from '../style/landClasses';
import { gridByte, onGrid } from './placement';

/** Twin of fieldVerge in crowns.glsl. B measures the outer boundary of a group of holdings. A includes shared
 * balks between parallel crops. A correlated draw along these edges decides where an actual hedge grows. */
export function fieldVerge(detail: LandDetail | undefined, x: number, y: number, open: number, field = true): boolean {
  if (!detail || !onGrid(detail, x, y)) return !field || open < 5;
  // Irrigated beds and terraced slopes have their own internal divisions.
  // Never run a hedge through the water along an unrelated strip boundary.
  const classes = detail.classes;
  if (classes && onGrid(classes, x, y)) {
    const ix = Math.min(classes.n - 1, Math.floor(((x - classes.x) * classes.n) / classes.width));
    const iy = Math.min(classes.n - 1, Math.floor(((y - classes.y) * classes.n) / classes.width));
    const kind = LAND_CLASSES[(classes.data[iy * classes.n + ix] & 31) - 1];
    if (kind === 'paddy' || kind === 'terrace') return false;
  }
  const { n, rgba } = detail;
  const cell = detail.width / n;
  const u = (x - detail.x) / cell,
    v = (y - detail.y) / cell;
  const i = Math.min(n - 1, Math.floor(u)),
    j = Math.min(n - 1, Math.floor(v));
  const k = 4 * (j * n + i);
  const metres = Math.max(6, 2.5 * cell) / 127.5;
  // The actual holding can reach past the coarser occupation class. Reconstruct the signed boundary
  // only near its zero crossing so coarse texels do not turn a thin margin into a deep square of trees.
  let outer = (rgba[k + 2] - 127.5) * metres;
  if (cell > 1 && Math.abs(outer) < 4 + cell) outer = (gridByte(detail, x, y, 2) * 255 - 127.5) * metres;
  if (outer < 0) return !field || outer > -4 || open < 5;
  return outer <= 1.8 || (field && (rgba[k + 3] - 127.5) * metres <= Math.max(2.15, 0.55 * cell));
}
