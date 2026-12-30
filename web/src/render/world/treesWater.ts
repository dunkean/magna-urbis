/**
 * Where the modelled trees may not stand for water: the water the ground draws, as the painted crowns see it.
 *
 * The painted crowns (rust/bridge/terrainForest.ts forestCrown) drop a crown whose centre the drawn water covers
 * (forestWaterCoverage >= 0.05). On the satellite looks that water is the river segments of the ground (the
 * `riverSegments` layout, full widths), the lakes and the sea. The planning raster's river cells are far wider than
 * the drawn channels (a cell of 12 to 20 m holds a 3 m stream), and testing them kept the modelled trees off every
 * bank while the painted crowns stood there: the river test here is the drawn capsule itself, so a modelled tree
 * stands on every painted crown along a river and on none inside the channel.
 *
 * Called by v2/display/worldVolumes.ts, once per world and set of drawn rivers (the trees layer compares the function
 * by identity and builds its blocks again for a new one). A sampler is made from grids alone (TreeWaterGrids), so a root
 * worker makes the same one (render/vegetation/rootSource.ts).
 */

/** Floats per segment of the `riverSegments` layout: x0, y0, x1, y1, full width at each end, then colour. */
const STRIDE = 9;
/** Side of the cells of the segment index (m). */
const CELL = 64;

/** Whether the drawn rivers cover a point: inside the capsule of a segment, its half width interpolated along it. */
export function riverCover(rivers: Float32Array, padding = 0): (x: number, y: number, margin?: number, minWidth?: number) => boolean {
  const cells = new Map<number, number[]>();
  for (let i = 0; i + STRIDE <= rivers.length; i += STRIDE) {
    const r = Math.max(rivers[i + 4], rivers[i + 5]) / 2 + padding,
      i0 = Math.floor((Math.min(rivers[i], rivers[i + 2]) - r) / CELL),
      i1 = Math.floor((Math.max(rivers[i], rivers[i + 2]) + r) / CELL),
      j0 = Math.floor((Math.min(rivers[i + 1], rivers[i + 3]) - r) / CELL),
      j1 = Math.floor((Math.max(rivers[i + 1], rivers[i + 3]) + r) / CELL);
    for (let j = j0; j <= j1; j++)
      for (let k = i0; k <= i1; k++) {
        const key = j * 65536 + k,
          list = cells.get(key);
        if (list) list.push(i);
        else cells.set(key, [i]);
      }
  }
  return (x, y, margin = 0, minWidth = 0) => {
    const list = cells.get(Math.floor(y / CELL) * 65536 + Math.floor(x / CELL));
    if (!list) return false;
    for (const i of list) {
      const x0 = rivers[i],
        y0 = rivers[i + 1],
        dx = rivers[i + 2] - x0,
        dy = rivers[i + 3] - y0,
        length2 = dx * dx + dy * dy,
        t = length2 > 0 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / length2)) : 0,
        half = (rivers[i + 4] + (rivers[i + 5] - rivers[i + 4]) * t) / 2;
      if (half * 2 >= minWidth && Math.hypot(x - x0 - dx * t, y - y0 - dy * t) <= half + margin) return true;
    }
    return false;
  };
}

interface Grid<T> {
  x: number;
  y: number;
  width: number;
  n: number;
  data: T;
}
/** The grids a water sampler reads. */
export interface TreeWaterGrids {
  /** The planning raster's codes (1 sea, 2 lake, 3 river) and cave rock. */
  raster: { n: number; width: number; water: Uint8Array; rock?: Uint8Array };
  /** The channels no root stands in (`riverSegments` layout); absent when no river is drawn: the raster's river cells stand in. */
  rivers?: Float32Array;
  /** The sea and lakes as the ground draws them; absent in the underdark, whose rock mask carves its lakes on the planning raster. */
  drawn?: { coast?: Grid<Float32Array>; lakeCoverage?: Grid<Uint8Array> };
}

/** inputs.glsl bilinearAt + bilinearMix over a square grid: texel centres at origin + (i + .5) * width / n, clamped. */
function gridBilinear(grid: Grid<ArrayLike<number>>, x: number, y: number): number {
  const n = grid.n,
    px = Math.min(Math.max(((x - grid.x) / grid.width) * n - 0.5, 0), n - 1),
    py = Math.min(Math.max(((y - grid.y) / grid.width) * n - 0.5, 0), n - 1),
    i = Math.floor(px),
    j = Math.floor(py),
    i1 = Math.min(i + 1, n - 1),
    j1 = Math.min(j + 1, n - 1),
    fx = px - i,
    fy = py - j,
    d = grid.data;
  const top = d[j * n + i] + (d[j * n + i1] - d[j * n + i]) * fx,
    bottom = d[j1 * n + i] + (d[j1 * n + i1] - d[j1 * n + i]) * fx;
  return top + (bottom - top) * fy;
}

/** The sea and lake share of a crown root exactly as the 2D crown search reads it (relief.glsl landWaterAt): the sea from
 * the signed coast distance in cells plus half a cell, the lakes from the box-filtered lake coverage, both bilinear, on
 * the rasters the ground tiles bake from. The planning raster's nearest cell held another shore: around the lakes, modelled
 * trees stood in water the 2D search had kept bare, and lost crowns it painted. `raster(x, y, code)` stands in, code 1 sea
 * and 2 lake, for a raster the ground lacks (no sea, lakes without vector water). */
function stillWater({ coast, lakeCoverage }: NonNullable<TreeWaterGrids['drawn']>, raster: (x: number, y: number, code: number) => number): (x: number, y: number) => number {
  const coastCells = coast ? coast.n / coast.width : 0;
  return (x, y) => {
    const sea = coast ? Math.min(1, Math.max(0, gridBilinear(coast, x, y) * coastCells + 0.5)) : raster(x, y, 1);
    const lake = lakeCoverage ? Math.min(1, Math.max(0, gridBilinear(lakeCoverage, x, y) / 255)) : raster(x, y, 2);
    return Math.max(sea, lake);
  };
}

const samplerGrids = new WeakMap<(x: number, y: number) => number, TreeWaterGrids>();
export const waterChannel = (water: (x: number, y: number) => number) => channelOf.get(water);
// Reuse the roots' channel index for the 8 m ground patches. Its padding
// covers a patch half-diagonal plus the dry part of the bank.
const channelOf = new WeakMap<(x: number, y: number) => number, ReturnType<typeof riverCover>>();
/** The grids `treeWater` made a sampler from; undefined for any other function. */
export const treeWaterGrids = (sampler: (x: number, y: number) => number): TreeWaterGrids | undefined => samplerGrids.get(sampler);

/** The water share (0..1) under a tree root, from the grids alone. */
export function treeWater(grids: TreeWaterGrids): (x: number, y: number) => number {
  const { n, width, rock, water } = grids.raster;
  const cells = n / width;
  const index = (distance: number): number => Math.max(0, Math.min(n - 1, Math.floor(distance * cells)));
  const river = grids.rivers && riverCover(grids.rivers, 8);
  const codeAt = (x: number, y: number): number => {
    const i = index(y) * n + index(x);
    return rock?.[i] ? 0 : water[i];
  };
  const still = grids.drawn && stillWater(grids.drawn, (x, y, code) => (codeAt(x, y) === code ? 1 : 0));
  const sample = (x: number, y: number): number => {
    if (river?.(x, y)) return 1;
    const code = codeAt(x, y);
    if (!river && code === 3) return 1;
    if (still) return still(x, y);
    return code === 1 || code === 2 ? 1 : 0;
  };
  samplerGrids.set(sample, grids);
  if (river && grids.rivers?.length) channelOf.set(sample, river);
  return sample;
}
