import type { Enclosure } from '../../../rust/bridge/urban';
import type { ForestClearing } from '../../../rust/bridge/terrainForest';
import type { Polygon } from '../gen/core/geom';

/** Maintained defensive ground is bare of woody vegetation, whatever its water state or depth. */
export function fortificationClearings(layouts: readonly { enclosures?: readonly Enclosure[] }[]): ForestClearing[] {
  return layouts.flatMap(layout => (layout.enclosures ?? []).flatMap(e => [...(e.ditch ?? []).map(d => d.shape), ...(e.outworks ?? []).filter(w => w.kind === 'glacis').map(w => w.shape)])).filter(shape => shape.outer.length >= 3);
}

/** Exact signed distance to a polygon, positive inside; holes and winding are respected. */
export function forestClearingDistance(shape: ForestClearing, x: number, y: number): number {
  let inside = false,
    distance2 = Infinity;
  const holes = shape.holes,
    rings = holes ? holes.length + 1 : 1;
  for (let r = 0; r < rings; r++) {
    const ring = r ? holes![r - 1] : shape.outer;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j],
        b = ring[i],
        dx = b.x - a.x,
        dy = b.y - a.y,
        length2 = dx * dx + dy * dy;
      const t = length2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length2)) : 0;
      const ex = x - a.x - t * dx,
        ey = y - a.y - t * dy,
        d2 = ex * ex + ey * ey;
      if (d2 < distance2) distance2 = d2;
      if (a.y > y !== b.y > y && x < (dx * (y - a.y)) / dy + a.x) inside = !inside;
    }
  }
  return (inside ? 1 : -1) * Math.sqrt(distance2);
}

const bounds = (shape: ForestClearing) => {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of shape.outer) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
};

/** Even-odd scanline fill of texel centres inside the rings, as [from, to) index spans. */
export function fillRings(rings: Polygon[], x0: number, y0: number, cell: number, width: number, span: (from: number, to: number) => void, height = width): void {
  let top = height,
    bottom = -1;
  const rows = new Map<number, number[]>();
  for (const ring of rings)
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k],
        b = ring[(k + 1) % ring.length];
      if (a.y === b.y) continue;
      const lo = Math.max(0, Math.ceil((Math.min(a.y, b.y) - y0) / cell - 0.5)),
        hi = Math.min(height - 1, Math.ceil((Math.max(a.y, b.y) - y0) / cell - 0.5) - 1);
      for (let j = lo; j <= hi; j++) {
        const yc = y0 + (j + 0.5) * cell,
          t = (yc - a.y) / (b.y - a.y);
        let list = rows.get(j);
        if (!list) rows.set(j, (list = []));
        list.push(a.x + t * (b.x - a.x));
        top = Math.min(top, j);
        bottom = Math.max(bottom, j);
      }
    }
  for (let j = top; j <= bottom; j++) {
    const xs = rows.get(j);
    if (!xs) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5)),
        to = Math.min(width, Math.ceil((xs[k + 1] - x0) / cell - 0.5));
      if (from < to) span(j * width + from, j * width + to);
    }
  }
}

/** In-place exact squared Euclidean distance to grid sites. Start with 0 at sites and reach² elsewhere.
 * The column sweeps give the vertical distance; the row pass takes the lower envelope of parabolas
 * (Felzenszwalb–Huttenlocher). The result is capped at reach², which must fit in a byte. */
export function squaredGridDistance(grid: Uint8Array, width: number, height: number, reach: number): void {
  const far = reach * reach,
    last = new Int32Array(width).fill(-reach);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      if (!grid[at]) last[x] = y;
      const dy = y - last[x];
      if (dy < reach) grid[at] = dy * dy;
    }
  last.fill(height + reach);
  for (let y = height - 1; y >= 0; y--)
    for (let x = 0; x < width; x++) {
      const at = y * width + x;
      if (!grid[at]) last[x] = y;
      const dy = last[x] - y;
      if (dy < reach && dy * dy < grid[at]) grid[at] = dy * dy;
    }
  const sites = new Int32Array(width),
    starts = new Float64Array(width + 1),
    column = new Uint8Array(width);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    let k = -1;
    for (let q = 0; q < width; q++) {
      const g = grid[row + q];
      if (g === far) continue;
      column[q] = g;
      if (k < 0) {
        k = 0;
        sites[0] = q;
        starts[0] = -Infinity;
        continue;
      }
      let p = sites[k],
        s = (g + q * q - column[p] - p * p) / (2 * (q - p));
      while (s <= starts[k]) {
        p = sites[--k];
        s = (g + q * q - column[p] - p * p) / (2 * (q - p));
      }
      sites[++k] = q;
      starts[k] = s;
    }
    if (k < 0) continue;
    starts[k + 1] = Infinity;
    for (let x = 0, j = 0; x < width; x++) {
      while (starts[j + 1] < x) j++;
      const p = sites[j],
        dx = x - p;
      grid[row + x] = Math.min(far, dx * dx + column[p]);
    }
  }
}

/** Mark edge sites and keep the exact squared segment distance within one cell.
 * Local integer coordinates are texel centres. The distance from any edge point to its nearest centre is
 * at most sqrt(1/2), so seeding centres at that distance also captures edges that cross no filled texel. */
function rasterEdge(ax: number, ay: number, bx: number, by: number, width: number, height: number, sites: Uint8Array, near: Float32Array): void {
  const dx = bx - ax,
    dy = by - ay,
    length2 = dx * dx + dy * dy;
  const radius = 1 + 1e-8;
  const lo = Math.max(0, Math.ceil(Math.min(ay, by) - radius)),
    hi = Math.min(height - 1, Math.floor(Math.max(ay, by) + radius));
  for (let j = lo; j <= hi; j++) {
    // Clip the segment to this row's band to avoid scanning the whole box of a diagonal edge.
    const t0 = dy ? Math.max(0, Math.min(1, (j - radius - ay) / dy)) : 0,
      t1 = dy ? Math.max(0, Math.min(1, (j + radius - ay) / dy)) : 1;
    const x0 = ax + dx * t0,
      x1 = ax + dx * t1;
    const left = Math.max(0, Math.ceil(Math.min(x0, x1) - radius)),
      right = Math.min(width - 1, Math.floor(Math.max(x0, x1) + radius));
    for (let i = left; i <= right; i++) {
      const x = i - ax,
        y = j - ay;
      const t = length2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / length2)) : 0;
      const ex = x - t * dx,
        ey = y - t * dy,
        d2 = ex * ex + ey * ey,
        at = j * width + i;
      if (d2 <= 0.5 + 1e-8) sites[at] = 0;
      if (d2 <= 1 && d2 < near[at]) near[at] = d2;
    }
  }
}

const RANGE = 8,
  PAD = RANGE + 1;
const ROOTS = Float64Array.from({ length: RANGE * RANGE + 1 }, (_, i) => Math.sqrt(i));

/** Accumulate the maximum signed polygon distance in metres, capped at ±8 texels for the occupation channels. */
export function forestClearingRaster(shapes: readonly ForestClearing[], x: number, y: number, cell: number, n: number, out: Float32Array = new Float32Array(n * n).fill(-RANGE * cell)): Float32Array {
  for (const shape of shapes) {
    const b = bounds(shape);
    // The padding includes off-window sites that can affect texels in a local edit.
    const i0 = Math.max(-PAD, Math.floor((b.x0 - x) / cell) - PAD),
      i1 = Math.min(n + PAD, Math.ceil((b.x1 - x) / cell) + PAD),
      j0 = Math.max(-PAD, Math.floor((b.y0 - y) / cell) - PAD),
      j1 = Math.min(n + PAD, Math.ceil((b.y1 - y) / cell) + PAD);
    const left = Math.max(0, i0),
      right = Math.min(n, i1),
      top = Math.max(0, j0),
      bottom = Math.min(n, j1);
    if (left >= right || top >= bottom) continue;
    const width = i1 - i0,
      height = j1 - j0,
      x0 = x + i0 * cell,
      y0 = y + j0 * cell;
    const rings = [shape.outer, ...(shape.holes ?? [])],
      inside = new Uint8Array(width * height),
      squared = new Uint8Array(width * height).fill(RANGE * RANGE),
      near = new Float32Array(width * height).fill(Infinity);
    fillRings(rings, x0, y0, cell, width, (from, to) => inside.fill(1, from, to), height);
    for (const ring of rings)
      for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) {
        const a = ring[j],
          b = ring[k];
        rasterEdge((a.x - x0) / cell - 0.5, (a.y - y0) / cell - 0.5, (b.x - x0) / cell - 0.5, (b.y - y0) / cell - 0.5, width, height, squared, near);
      }
    squaredGridDistance(squared, width, height, RANGE);
    // Take the maximum of individual signed distances, including where two clearings overlap.
    for (let j = top; j < bottom; j++)
      for (let i = left, at = (j - j0) * width + left - i0; i < right; i++, at++) {
        const magnitude = near[at] <= 1 ? Math.sqrt(near[at]) : ROOTS[squared[at]];
        const d = (inside[at] ? magnitude : -magnitude) * cell,
          dest = j * n + i;
        if (d > out[dest]) out[dest] = d;
      }
  }
  return out;
}

/** Exact crown-footprint exclusion for modelled trees, including clearings narrower than a texel. */
export class ForestClearingRoom {
  private cells = new Map<string, ForestClearing[]>();
  private cell = 64;
  constructor(shapes: readonly ForestClearing[]) {
    for (const shape of shapes) {
      const b = bounds(shape);
      for (let j = Math.floor(b.y0 / this.cell); j <= Math.floor(b.y1 / this.cell); j++)
        for (let i = Math.floor(b.x0 / this.cell); i <= Math.floor(b.x1 / this.cell); i++) {
          const key = `${i},${j}`,
            list = this.cells.get(key);
          if (list) list.push(shape);
          else this.cells.set(key, [shape]);
        }
    }
  }
  keeps(x: number, y: number, radius = 0): boolean {
    const visited = new Set<ForestClearing>();
    for (let j = Math.floor((y - radius) / this.cell); j <= Math.floor((y + radius) / this.cell); j++)
      for (let i = Math.floor((x - radius) / this.cell); i <= Math.floor((x + radius) / this.cell); i++)
        for (const shape of this.cells.get(`${i},${j}`) ?? []) {
          if (visited.has(shape)) continue;
          visited.add(shape);
          if (forestClearingDistance(shape, x, y) >= -radius) return false;
        }
    return true;
  }
}
