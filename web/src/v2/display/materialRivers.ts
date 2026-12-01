import { GridIndex } from '../../gen/geo/spatial';
import { riverInstances, RIVER_INSTANCE_FLOATS } from '../../ui/terrain/riverProfiles';
import type { MaterialTileAddress } from './materialTileProtocol';

const EMPTY = new Float32Array();
const SEGMENT_FLOATS = 9;
const PLUME_EXTENT = Math.SQRT2;
// The largest crown lattice spacing is 16 m. A crown queried across
// a bake boundary can be rooted up to (1.36 + .5) cells away on either axis.
const CROWN_ROOT_REACH = 30;

/** Retain the course profiles once per geometry revision and cull the
 * capsules sent to the kernel using map-local bounds. */
export class MaterialRivers {
  private readonly records: Float32Array;
  private readonly index: GridIndex<number>;
  private readonly bounds: Float32Array;

  constructor(
    x: number,
    y: number,
    width: number,
    rivers?: Float32Array,
    estuaries?: Float32Array,
    regime = true,
    private readonly cartographic = false,
  ) {
    const segments = new Float32Array((rivers?.length ?? 0) + (estuaries?.length ?? 0));
    if (rivers) segments.set(rivers);
    if (!regime) {
      // Old hydrology supplies literal RGB. Its retained widths describe an open reach.
      for (let at = 0; at < (rivers?.length ?? 0); at += SEGMENT_FLOATS) segments.set([1, 1, 0], at + 6);
    }
    if (estuaries) segments.set(estuaries, rivers?.length ?? 0);
    this.records = riverInstances(segments, true);
    this.index = new GridIndex(Math.max(64, width / 64));
    this.bounds = new Float32Array(4 * (segments.length / SEGMENT_FLOATS));
    const record = this.records;
    for (let at = 0; at < record.length; at += RIVER_INSTANCE_FLOATS) {
      const ax = record[at],
        ay = record[at + 1],
        bx = record[at + 2],
        by = record[at + 3];
      const marker = record[at + 8];
      const r = 0.5 * Math.max(record[at + 4], record[at + 5]) * (marker < 0 && marker >= -1.5 ? PLUME_EXTENT : 1);
      if (r <= 0 || ![ax, ay, bx, by, r].every(Number.isFinite)) continue;
      const minX = Math.min(ax, bx) - r,
        minY = Math.min(ay, by) - r,
        maxX = Math.max(ax, bx) + r,
        maxY = Math.max(ay, by) + r;
      this.bounds.set([minX, minY, maxX, maxY], 4 * (at / RIVER_INSTANCE_FLOATS));
      this.index.insertBox(minX, minY, maxX, maxY, at);
      record[at] += x;
      record[at + 1] += y;
      record[at + 2] += x;
      record[at + 3] += y;
    }
  }

  forTile({ x, y, pixels, gutter, metresPerPixel: fp }: MaterialTileAddress): Float32Array {
    if (!this.records.length) return EMPTY;
    const side = pixels + 2 * gutter;
    // Bank damp uses up to 1.25 × the GPU bank reach. Include the crown-foot
    // queries across the region edges and the half-texel capsule ramp.
    const bank = Math.min(6 * fp, Math.max(1.5 * fp, 7));
    const margin = Math.max(1.25 * bank + fp, CROWN_ROOT_REACH + fp) + (this.cartographic ? 1.6 * fp : 0);
    const minX = x * fp - margin,
      minY = y * fp - margin,
      maxX = (x + side) * fp + margin,
      maxY = (y + side) * fp + margin;
    const hits = this.index.query(minX, minY, maxX, maxY);
    const keep = hits.filter(at => {
      const b = 4 * (at / RIVER_INSTANCE_FLOATS);
      const bounds = this.bounds;
      return bounds[b] <= maxX && bounds[b + 1] <= maxY && bounds[b + 2] >= minX && bounds[b + 3] >= minY;
    });
    if (!keep.length) return EMPTY;
    keep.sort((a, b) => a - b);
    const result = new Float32Array(keep.length * RIVER_INSTANCE_FLOATS);
    keep.forEach((at, i) => result.set(this.records.subarray(at, at + RIVER_INSTANCE_FLOATS), i * RIVER_INSTANCE_FLOATS));
    return result;
  }
}
