/** Local content signatures for tree blocks. Raster halos cover bilinear reads and occupation gradients; exact
 * geometry is indexed once per input. Water/height callbacks are checked at the actual queries recorded by the
 * builder, including rejected water candidates, so callback identity never invalidates an unchanged stand. */
import type { TreeInputs } from '../terrain3dTrees';
import { mapFlora } from '../vegetation/species';
import type { ForestCorridor } from '../forestRoom';
import type { TreeBuildings } from './treesBuildings';
import type { TreeYards } from './paintedTrees3d';
import { TREE_VOLUME_BLOCK as TREES_BLOCK } from '../../../../rust/bridge/treeOwnership';

type Point = { x: number; y: number };
const REACH = 32; // Largest candidate crown is 1.14 * 16 m; orchard exclusion tests reach 1.22 times that.
class Hash {
  private a = 0x811c9dc5;
  private b = 0x9e3779b9;
  add(value: string): void {
    for (let i = 0; i < value.length; i++) this.byte(value.charCodeAt(i));
    this.byte(257);
  }
  byte(value: number): void {
    this.a = Math.imul(this.a ^ value, 0x01000193);
    this.b = Math.imul(this.b ^ value, 0x85ebca6b);
  }
  /** Same byte order as byte(), but keep both accumulators local while
   * walking a whole rectangle. No channel loop or row subarray. */
  rectangle(data: Uint8Array, start: number, stride: number, bytes: number, rows: number): void {
    let a = this.a,
      b = this.b;
    for (let row = 0; row < rows; row++, start += stride) {
      for (let i = start, end = start + bytes; i < end; i++) {
        const value = data[i];
        a = Math.imul(a ^ value, 0x01000193);
        b = Math.imul(b ^ value, 0x85ebca6b);
      }
    }
    this.a = a;
    this.b = b;
  }
  value(): string {
    return `${this.a >>> 0}:${this.b >>> 0}`;
  }
}

class Geometry {
  private readonly cells = new Map<number, { value: unknown; serialized?: string }[]>();
  add(points: readonly Point[], value: unknown, margin = REACH): void {
    if (!points.length) return;
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const p of points) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
    if (![x0, y0, x1, y1].every(Number.isFinite)) return;
    const entry = { value };
    for (let y = Math.floor((y0 - margin) / TREES_BLOCK); y <= Math.floor((y1 + margin) / TREES_BLOCK); y++)
      for (let x = Math.floor((x0 - margin) / TREES_BLOCK); x <= Math.floor((x1 + margin) / TREES_BLOCK); x++) {
        const key = y * 65536 + x,
          cell = this.cells.get(key);
        if (cell) cell.push(entry);
        else this.cells.set(key, [entry]);
      }
  }
  key(bx: number, by: number, hash: Hash): void {
    for (const entry of this.cells.get(by * 65536 + bx) ?? []) hash.add((entry.serialized ??= JSON.stringify(entry.value)));
  }
}

const geometries = new WeakMap<object, Geometry>();
function geometryOf(inputs: TreeInputs): Geometry {
  const occupation = inputs.occupation;
  if (!occupation) return new Geometry();
  let index = geometries.get(occupation);
  if (index) return index;
  index = new Geometry();
  for (const shape of occupation.clearings ?? []) index.add(shape.outer, ['clearing', shape]);
  for (const patch of occupation.detail?.orchards ?? []) index.add(patch.poly, ['orchard', patch]);
  for (const way of occupation.ways ?? []) {
    const half = (i: number) => (typeof way.half === 'number' ? way.half : way.half[i]);
    for (let i = 1; i < way.path.length; i++) index.add([way.path[i - 1], way.path[i]], ['way', way.path[i - 1], way.path[i], half(i - 1), half(i), way.covered, (way as ForestCorridor).crownSetback], REACH + Math.max(half(i - 1), half(i)));
  }
  geometries.set(occupation, index);
  return index;
}

type Raster = { x: number; y: number; width: number; n: number };
/** Hash every texel that a local sample can read, including clamped boundary texels. */
function raster(hash: Hash, grid: Raster | undefined, data: Uint8Array | undefined, channels: number, x: number, y: number, halo = 0): void {
  hash.add(grid && data ? JSON.stringify([grid.x, grid.y, grid.width, grid.n]) : 'absent');
  if (!grid || !data) return;
  const cell = grid.width / grid.n,
    clamp = (v: number) => Math.max(0, Math.min(grid.n - 1, v));
  const x0 = clamp(Math.floor((x - halo - grid.x) / cell - 0.5)),
    x1 = clamp(Math.floor((x + TREES_BLOCK + halo - grid.x) / cell - 0.5) + 1),
    y0 = clamp(Math.floor((y - halo - grid.y) / cell - 0.5)),
    y1 = clamp(Math.floor((y + TREES_BLOCK + halo - grid.y) / cell - 0.5) + 1);
  hash.rectangle(data, (y0 * grid.n + x0) * channels, grid.n * channels, (x1 - x0 + 1) * channels, y1 - y0 + 1);
}

export class TreeContent {
  private readonly geometry: Geometry;
  private readonly keys = new Map<number, string>();
  /** What places the source's roots beside the rasters and geometry: the family's settings (render/vegetation/rootCache.ts
   * drops a family's blocks when it changes). */
  readonly look: string;
  constructor(
    private readonly inputs: TreeInputs,
    private readonly buildings?: TreeBuildings,
    private readonly yards?: TreeYards,
  ) {
    this.geometry = geometryOf(inputs);
    // The season enters only through the draw uniforms (treeSeasonUniforms); of the calendar only the larch share places trees.
    this.look = JSON.stringify([inputs.seed, inputs.renderV2, inputs.zone, mapFlora(), inputs.climateZone, inputs.calendar?.larch, inputs.climate, inputs.field.bankDensity, inputs.field.clearingProfile, inputs.paperMap, inputs.painted?.key]);
  }
  /** The block's content with the town footprints its trees keep off (the tree layer's slots). */
  key(bx: number, by: number): string {
    return `${this.rootKey(bx, by)}|${this.buildings?.blockKey(bx, by) || ''}`;
  }
  /** The block's roots content: the look, the rasters and exact geometry they read, the town trees. */
  rootKey(bx: number, by: number): string {
    const block = by * 65536 + bx,
      held = this.keys.get(block);
    if (held !== undefined) return held;
    const hash = new Hash(),
      x = bx * TREES_BLOCK,
      y = by * TREES_BLOCK,
      { field, occupation } = this.inputs;
    hash.add(this.look);
    raster(hash, field, field.rgba, 4, x, y);
    raster(hash, field, field.bank, 4, x, y);
    raster(hash, field.beach, field.beach?.data, 1, x, y);
    // The clearing-side class probe follows the distance gradient up to one crown radius beyond the trunk.
    raster(hash, occupation, occupation?.rgba, 4, x, y, occupation ? REACH + occupation.width / occupation.n : 0);
    // Hedge candidates project into the block from the other side of a holding's edge.
    raster(hash, occupation?.detail, occupation?.detail?.rgba, 4, x, y, this.inputs.painted ? 7 : 0);
    this.geometry.key(bx, by, hash);
    for (const tree of this.inputs.farms?.in(x, y, x + TREES_BLOCK, y + TREES_BLOCK) ?? []) hash.add(`farm:${tree.x},${tree.y},${tree.radius},${tree.tint},${tree.shape}`);
    hash.add(this.yards?.blockKey(bx, by) ?? '');
    const key = hash.value();
    this.keys.set(block, key);
    return key;
  }
}

/** Recorded callbacks are triples (x, y, value); NaN represents an undefined height. `slope` is absent when the block
 * was built without a slope callback (no cliff test), so a callback that appears or leaves rebuilds the block. */
export interface TreeSamples {
  water: Float64Array;
  height: Float64Array;
  slope?: Float64Array;
}
export function treeSamplesMatch(samples: TreeSamples, inputs: TreeInputs): boolean {
  if (!samples.slope !== !inputs.slope) return false;
  for (const kind of ['water', 'height', 'slope'] as const) {
    const values = samples[kind];
    if (!values || !inputs[kind]) continue;
    for (let i = 0; i < values.length; i += 3) {
      const value = inputs[kind]!(values[i], values[i + 1]);
      if (!Object.is(value ?? NaN, values[i + 2])) return false;
    }
  }
  return true;
}
