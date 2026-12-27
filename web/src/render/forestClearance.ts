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
