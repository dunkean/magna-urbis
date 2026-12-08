/** Soil fertility of the Rust resource model as the -1..1 field `generateRural` used to draw from noise. */
import { base64Bytes, decodeResources, type ResourceGrid, type ResourcePayload, type ResourceSoilPayload } from '../../../rust/bridge/resources';
import type { SoilGrid } from '../../../rust/bridge/landuseNative';

/** Soil depth (saturating at 1.5 m) x (1 - stoniness) x drainage (class / 4), stretched to -1..1 (0 on a typical loam). */
export function fertilityAt(depth: number, stoniness: number, drainage: number): number {
  const g = Math.min(1, depth / 1.5) * (1 - stoniness) * (drainage / 4);
  return Math.max(-1, Math.min(1, 2.8 * g - 1));
}
/** Bilinear sampler (map-frame metres) over the block grid. */
export function ruralSoilField(source: ResourcePayload | ResourceGrid): (x: number, y: number) => number {
  const grid = 'bytes' in source ? source : decodeResources(source),
    { nx, ny, cell, x0, y0 } = grid;
  const f = new Float32Array(nx * ny);
  for (let k = 0; k < f.length; k++) f[k] = fertilityAt(grid.value('soil_depth', k), grid.value('stoniness', k), grid.value('drainage', k));
  const sample = (x: number, y: number) => {
    const gx = Math.max(0, Math.min(nx - 1, (x - x0) / cell - 0.5)),
      gy = Math.max(0, Math.min(ny - 1, (y - y0) / cell - 0.5));
    const i = Math.floor(gx),
      j = Math.floor(gy),
      i1 = Math.min(nx - 1, i + 1),
      j1 = Math.min(ny - 1, j + 1),
      tx = gx - i,
      ty = gy - j;
    return (f[j * nx + i] * (1 - tx) + f[j * nx + i1] * tx) * (1 - ty) + (f[j1 * nx + i] * (1 - tx) + f[j1 * nx + i1] * tx) * ty;
  };
  return Object.assign(sample, { landuseGrid: { w: nx, h: ny, cell, x0, y0, data: f } });
}

const ARABLE_DRAINAGE = [0, 0.15, 0.6, 1, 0.85];
const soilGrids = new WeakMap<ResourceSoilPayload, SoilGrid>();

/** Fertility and drainage on the retained resource lattice, in map-frame metres. */
export function ruralSoilGrid(source: ResourceSoilPayload): SoilGrid | undefined {
  const cached = soilGrids.get(source);
  if (cached) return cached;
  const samples = (id: string) => {
    const field = source.fields.find(f => f.id === id);
    if (!field) return undefined;
    const bytes = base64Bytes(field.data);
    if (bytes.length !== source.nx * source.ny) return undefined;
    return (i: number) => field.lo + (bytes[i] / 255) * (field.hi - field.lo);
  };
  const depth = samples('soil_depth'),
    stones = samples('stoniness'),
    classes = samples('drainage');
  if (!depth || !stones || !classes) return undefined;
  const data = new Float32Array(source.nx * source.ny),
    drainage = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const d = depth(i),
      s = stones(i),
      c = classes(i);
    data[i] = d >= 0 && d <= 3 && s >= 0 && s <= 1 ? Math.min(1, d / 1.5) * (1 - s) : NaN;
    // The exported byte range [0, 4] places intermediate classes just off their integers.
    drainage[i] = c >= 0 && c <= 4 ? ARABLE_DRAINAGE[Math.round(c)] : NaN;
  }
  const grid = { w: source.nx, h: source.ny, cell: source.cell, x0: source.x0, y0: source.y0, data, normalized: true, drainage };
  soilGrids.set(source, grid);
  return grid;
}
