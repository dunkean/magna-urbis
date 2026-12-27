import { fillRings, forestClearingRaster, squaredGridDistance } from '../render/forestClearance';
import type { ForestClearing, ForestOccupation } from '../../../rust/bridge/terrainForest';
import type { Polygon } from '../gen/core/geom';
import { offsetRibbon } from '../gen/core/geom';
import { visitSegmentCells } from '../gen/core/grid';
import type { LandKind, LandUseLayer } from '../gen/types';
import type { Building3dScene } from '../render/urbanBuildingGeometry';
import { buildingOccupationSurfaces } from './urbanBuildingProjection';
import { farmClearings, type ForestCorridor } from '../render/forestRoom';
import { measureDisplayProduct, productRevision } from '../render/displayProduct';
import { notePatch, unionRect } from '../render/heightPatch';
import { occupationKind } from '../render/style/landClasses';

export { fillRings };

/** Shared classes: 7 built reserve, 8 construction, 9 agricultural lane clearance, 11 forest clearing
 * (main road corridor or farmstead ground, see render/forestRoom.ts): grass ground where no crown is rooted,
 * though crowns rooted outside may overhang it; 12 covered way (small road or track): no crown is rooted on it, the
 * stands on both sides are untouched and their crowns close over it. */
const CLASS: Partial<Record<LandKind, number>> = { field: 1, meadow: 2, pasture: 3, orchard: 4, garden: 5, commons: 6, marsh: 10 };
const BUILT = 7,
  OCCUPIED = 8,
  CLEARANCE = 9,
  CLEARING = 11,
  COVERED_WAY = 12,
  RANGE = 8,
  MIN_HALF = 0.6;
/** Class 13: Underdark fungus beds (land use 'garden' with cultivation 'fungal'), the cultivated floor of cave
 * settlements. No plot, row or parcel is drawn for them on the surface ground: the Underdark ground and its mushroom
 * layer read this class (its bilinear share over the 2x2 texels gives an organic patch) for dense low mushrooms. */
export const FUNGUS_BED = 13;

/** Merge accepted footprints and authorized circulation into the same retained
 * occupation contract, regardless of the building layer's visibility. */
export function withBuildingOccupation(source: ForestOccupation | undefined, scene: Building3dScene | undefined): ForestOccupation | undefined {
  if (!(scene?.occupationBuildings ?? scene?.buildings)?.length) return source;
  const slot = occupationMergeSlot(source, scene!);
  if (slot.value) return slot.value.detail === source?.detail ? slot.value : { ...slot.value, detail: source?.detail };
  const shapes = buildingOccupationShapes(scene);
  if (!shapes) return source;
  return (slot.value = withOccupationShapes(source, shapes));
}
export interface OccupationMergeSlot {
  value?: ForestOccupation;
  pending?: Promise<ForestOccupation | undefined>;
}
const noOccupation = {};
const merged = new WeakMap<object, Map<string, OccupationMergeSlot>>();
/** Footprint revision, independent from scene wrappers, palette, and building visibility. */
export function occupationMergeSlot(source: ForestOccupation | undefined, scene: Building3dScene): OccupationMergeSlot {
  const buildings = scene.occupationBuildings ?? scene.buildings;
  const key = `1:${source?.key ?? ''}:${source?.x}:${source?.y}:${source?.width}:${source?.n}:` + buildings.map(building => buildingOccupationSurfaces(building).map(productRevision).join('.')).join(',');
  const owner = source?.rgba ?? noOccupation;
  let entries = merged.get(owner);
  if (!entries) {
    entries = new Map();
    merged.set(owner, entries);
  }
  let slot = entries.get(key);
  if (!slot) {
    slot = {};
    entries.set(key, slot);
    if (entries.size > 8) entries.delete(entries.keys().next().value!);
  }
  return slot;
}
type OccupationShape = { outer: Polygon; holes: Polygon[] };
/** Accepted footprints and authorized circulation of a scene; undefined without buildings. */
export function buildingOccupationShapes(scene: Building3dScene | undefined): OccupationShape[] | undefined {
  const buildings = scene?.occupationBuildings ?? scene?.buildings;
  if (!buildings?.length) return undefined;
  return buildings.flatMap(b => buildingOccupationSurfaces(b).flatMap(surface => surface)) as OccupationShape[];
}
/** Shapes as one transferable list: [shapes, (rings, (points, x, y…)…)…]. */
export function packOccupationShapes(shapes: readonly OccupationShape[]): Float64Array {
  let size = 1;
  for (const shape of shapes) {
    size += 2 + 2 * shape.outer.length;
    for (const hole of shape.holes) size += 1 + 2 * hole.length;
  }
  const out = new Float64Array(size);
  let at = 0;
  out[at++] = shapes.length;
  for (const shape of shapes) {
    out[at++] = 1 + shape.holes.length;
    for (const ring of [shape.outer, ...shape.holes]) {
      out[at++] = ring.length;
      for (const p of ring) {
        out[at++] = p.x;
        out[at++] = p.y;
      }
    }
  }
  return out;
}
export function unpackOccupationShapes(data: Float64Array): OccupationShape[] {
  let at = 0;
  const shapes: OccupationShape[] = [],
    count = data[at++];
  for (let s = 0; s < count; s++) {
    const rings: Polygon[] = [],
      ringCount = data[at++];
    for (let r = 0; r < ringCount; r++) {
      const ring: Polygon = [],
        points = data[at++];
      for (let k = 0; k < points; k++, at += 2) ring.push({ x: data[at], y: data[at + 1] });
      rings.push(ring);
    }
    shapes.push({ outer: rings[0], holes: rings.slice(1) });
  }
  return shapes;
}
/** withBuildingOccupation for already extracted shapes (the page packs them for the occupation worker). */
export function withOccupationShapes(source: ForestOccupation | undefined, shapes: readonly OccupationShape[]): ForestOccupation {
  return measureDisplayProduct('merge', () => buildOccupationShapes(source, shapes));
}
function buildOccupationShapes(source: ForestOccupation | undefined, shapes: readonly OccupationShape[]): ForestOccupation {
  const { x, y, cell, n } = mergeGrid(source, shapes);
  return mergedOccupation(source, x, y, cell, n, mergeTexels(source, shapes, x, y, cell, n));
}
/** The grid of the merged raster: the source's square and the shapes, cell-aligned. */
function mergeGrid(source: ForestOccupation | undefined, shapes: readonly OccupationShape[]): { x: number; y: number; cell: number; n: number } {
  let x0 = source?.x ?? Infinity,
    y0 = source?.y ?? Infinity,
    x1 = source ? source.x + source.width : -Infinity,
    y1 = source ? source.y + source.width : -Infinity;
  for (const shape of shapes)
    for (const p of shape.outer) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  const side = Math.max(x1 - x0, y1 - y0),
    cell = Math.max(0.5, side / (1536 - RANGE * 2));
  const n = Math.min(1536, Math.ceil(side / cell) + RANGE * 2),
    x = Math.floor(x0 / cell) * cell - RANGE * cell,
    y = Math.floor(y0 / cell) * cell - RANGE * cell;
  return { x, y, cell, n };
}
/** `v` rounded into a byte. */
const byte = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);
/** The merged texels of the square of `n` texels of `cell` metres at (x, y): the source reprojected, the shapes over it. */
function mergeTexels(source: ForestOccupation | undefined, shapes: readonly OccupationShape[], x: number, y: number, cell: number, n: number): Uint8Array {
  const cls = new Uint8Array(n * n),
    dOpen = new Float32Array(n * n).fill(-RANGE),
    dForest = new Float32Array(n * n).fill(-RANGE),
    rgba = new Uint8Array(n * n * 4);
  for (let at = 3; at < rgba.length; at += 4) rgba[at] = 255;
  if (source) {
    // Reproject distances bilinearly, in metres. Thresholding them and running another cell distance transform
    // destroyed the polygon edge whenever accepted buildings caused the occupation grid to be resized.
    // The column terms are the same on every row, and most texels lie where the four taps agree (a saturated distance).
    const sn = source.n,
      last = sn - 1,
      data = source.rgba,
      texels = new Uint32Array(data.byteOffset % 4 ? data.slice().buffer : data.buffer, data.byteOffset % 4 ? 0 : data.byteOffset, sn * sn),
      scale = source.width / sn / cell,
      left = new Int32Array(n),
      right = new Int32Array(n),
      nearest = new Int32Array(n).fill(-1),
      share = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const gx = ((x + (i + 0.5) * cell - source.x) / source.width) * sn,
        sx = Math.floor(gx),
        bx = Math.floor(gx - 0.5);
      if (sx < 0 || sx >= sn) continue;
      nearest[i] = sx;
      left[i] = Math.max(0, Math.min(last, bx));
      right[i] = Math.max(0, Math.min(last, bx + 1));
      share[i] = gx - 0.5 - bx;
    }
    for (let j = 0; j < n; j++) {
      const gy = ((y + (j + 0.5) * cell - source.y) / source.width) * sn,
        sy = Math.floor(gy);
      if (sy < 0 || sy >= sn) continue;
      const by = Math.floor(gy - 0.5),
        fy = gy - 0.5 - by;
      const r0 = Math.max(0, Math.min(last, by)) * sn,
        r1 = Math.max(0, Math.min(last, by + 1)) * sn;
      for (let i = 0; i < n; i++) {
        const sx = nearest[i];
        if (sx < 0) continue;
        const index = j * n + i,
          t00 = r0 + left[i],
          t01 = r0 + right[i],
          t10 = r1 + left[i],
          t11 = r1 + right[i],
          k00 = t00 * 4;
        cls[index] = data[(sy * sn + sx) * 4 + 2];
        let open: number, forest: number, root: number;
        if (texels[t00] === texels[t01] && texels[t00] === texels[t10] && texels[t00] === texels[t11]) {
          open = (data[k00] - 128) * scale;
          forest = (data[k00 + 1] - 128) * scale;
          root = (data[k00 + 3] - 128) * scale;
        } else {
          const fx = share[i],
            k01 = t01 * 4,
            k10 = t10 * 4,
            k11 = t11 * 4,
            w00 = (1 - fx) * (1 - fy) * scale,
            w01 = fx * (1 - fy) * scale,
            w10 = (1 - fx) * fy * scale,
            w11 = fx * fy * scale;
          open = (data[k00] - 128) * w00 + (data[k01] - 128) * w01 + (data[k10] - 128) * w10 + (data[k11] - 128) * w11;
          forest = (data[k00 + 1] - 128) * w00 + (data[k01 + 1] - 128) * w01 + (data[k10 + 1] - 128) * w10 + (data[k11 + 1] - 128) * w11;
          root = (data[k00 + 3] - 128) * w00 + (data[k01 + 3] - 128) * w01 + (data[k10 + 3] - 128) * w10 + (data[k11 + 3] - 128) * w11;
        }
        dOpen[index] = open / 16;
        dForest[index] = forest / 16;
        rgba[index * 4 + 3] = byte(128 + root);
      }
    }
  }
  const occupied = (from: number, to: number): void => {
    cls.fill(OCCUPIED, from, to);
  };
  for (const shape of shapes) {
    const rings = [shape.outer, ...shape.holes];
    fillRings(rings, x, y, cell, n, occupied);
    // Conservative boundary cells preserve walls and supports thinner than one
    // texel. Only the boundary rim is widened; courtyard interiors stay free.
    const mark = (i: number, j: number): void => {
      if (i >= 0 && j >= 0 && i < n && j < n) occupied(j * n + i, j * n + i + 1);
    };
    for (const ring of rings)
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k],
          b = ring[(k + 1) % ring.length];
        const ax = (a.x - x) / cell,
          ay = (a.y - y) / cell,
          bx = (b.x - x) / cell,
          by = (b.y - y) / cell;
        let i = Math.floor(ax),
          j = Math.floor(ay);
        const endX = Math.floor(bx),
          endY = Math.floor(by),
          dx = bx - ax,
          dy = by - ay,
          sx = Math.sign(dx),
          sy = Math.sign(dy);
        const tx = dx ? 1 / Math.abs(dx) : Infinity,
          ty = dy ? 1 / Math.abs(dy) : Infinity;
        let nextX = dx ? (sx > 0 ? i + 1 - ax : ax - i) * tx : Infinity;
        let nextY = dy ? (sy > 0 ? j + 1 - ay : ay - j) * ty : Infinity;
        mark(i, j);
        for (let step = 0, steps = Math.abs(endX - i) + Math.abs(endY - j) + 4; (i !== endX || j !== endY) && step < steps; step++) {
          if (Math.abs(nextX - nextY) < 1e-12) {
            mark(i + sx, j);
            mark(i, j + sy);
            i += sx;
            j += sy;
            nextX += tx;
            nextY += ty;
          } else if (nextX < nextY) {
            i += sx;
            nextX += tx;
          } else {
            j += sy;
            nextY += ty;
          }
          mark(i, j);
        }
      }
  }
  const cleared = source?.clearings?.length ? forestClearingRaster(source.clearings, x, y, cell, n) : undefined;
  // Rasterise the ways on the merged grid too. Resampling the source alone can lose a narrow road
  // when the new texel centres miss its bed, even though the 3D trees still see the exact corridor.
  const ways = source?.ways?.length ? corridorDistance(source.ways, x, y, cell, n) : undefined;
  // Conservative class cells still exclude roots from thin walls; the visible ground follows actual polygons.
  const built = forestClearingRaster(shapes, x, y, cell, n);
  for (let i = 0, at = 0; i < n * n; i++, at += 4) {
    const house = built[i] / cell;
    rgba[at] = byte(128 + 16 * (dOpen[i] > house ? dOpen[i] : house));
    rgba[at + 1] = byte(128 + 16 * (dForest[i] < -house ? dForest[i] : -house));
    rgba[at + 2] = cls[i];
    if (cleared) rgba[at + 3] = Math.min(rgba[at + 3], byte(128 - (16 * cleared[i]) / cell));
    if (ways) rgba[at + 3] = Math.min(rgba[at + 3], byte(128 - 16 * ways[i]));
  }
  return rgba;
}
function mergedOccupation(source: ForestOccupation | undefined, x: number, y: number, cell: number, n: number, rgba: Uint8Array): ForestOccupation {
  return { x, y, width: n * cell, n, rgba, detail: source?.detail, ways: source?.ways, clearings: source?.clearings, key: mergedKey(source, x, y, cell, n, texelsHash(rgba)) };
}
/** A texel's share of the hash of a raster. The shares add up, so an edit changes the hash by its own texels alone. */
function texelHash(index: number, word: number): number {
  const h = Math.imul(word ^ Math.imul(index + 1, 0x9e3779b1), 0x85ebca6b);
  return Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
}
function texelsHash(rgba: Uint8Array): number {
  const words = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength >> 2);
  let hash = 0;
  for (let i = 0; i < words.length; i++) hash = (hash + texelHash(i, words[i])) | 0;
  return hash;
}
/** The key of a merged raster from the hash of its bytes: a regional merge with the same bytes as a whole merge has its key. */
function mergedKey(source: ForestOccupation | undefined, x: number, y: number, cell: number, n: number, hash: number): string {
  return `built-occ:${source?.key ?? ''}:${x}:${y}:${n * cell}:${n}:${hash >>> 0}`;
}

/** A box of the map (m). */
export interface OccupationRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/** Texel windows of a raster of `n` texels of `cell` metres at (x, y) around `rects`: the texels `ci0..ci1 × cj0..cj1`
 * change, the square of `side` texels from (oi, oj) is computed for them, `margin` texels beyond where the raster allows. */
function regionWindows(rects: readonly OccupationRect[], x: number, y: number, cell: number, n: number, margin: number) {
  const clamp = (v: number) => Math.max(0, Math.min(n - 1, v));
  return rects.flatMap(r => {
    if (r.x1 < x || r.y1 < y || r.x0 > x + n * cell || r.y0 > y + n * cell) return [];
    const ci0 = clamp(Math.floor((r.x0 - x) / cell)),
      ci1 = clamp(Math.ceil((r.x1 - x) / cell)),
      cj0 = clamp(Math.floor((r.y0 - y) / cell)),
      cj1 = clamp(Math.ceil((r.y1 - y) / cell));
    const side = Math.min(n, Math.max(ci1 - ci0, cj1 - cj0) + 1 + 2 * margin),
      oi = Math.max(0, Math.min(n - side, ci0 - margin)),
      oj = Math.max(0, Math.min(n - side, cj0 - margin));
    return [{ ci0, ci1, cj0, cj1, oi, oj, side }];
  });
}
/** Keep the previous pixels and key if a regional pass produced the same bytes; otherwise the key of the whole raster
 * with these bytes (`keyOf`), so a regional and a whole pass of the same inputs share their caches. */
function patchOccupationWindows(previous: ForestOccupation, windows: ReturnType<typeof regionWindows>, raster: (w: ReturnType<typeof regionWindows>[number]) => Uint8Array, keyOf: (hash: number) => string): Pick<ForestOccupation, 'rgba' | 'key' | 'dirty'> {
  const n = previous.n,
    rects: NonNullable<ForestOccupation['dirty']>['rects'][number][] = [];
  let rgba = previous.rgba;
  let words = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength / 4),
    hash = Number(previous.key.slice(previous.key.lastIndexOf(':') + 1));
  if (!Number.isInteger(hash)) hash = texelsHash(rgba);
  for (const w of windows) {
    const sub = raster(w),
      samples = new Uint32Array(sub.buffer, sub.byteOffset, sub.byteLength / 4);
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (let j = w.cj0; j <= w.cj1; j++)
      for (let i = w.ci0; i <= w.ci1; i++) {
        const at = j * n + i,
          word = samples[(j - w.oj) * w.side + i - w.oi];
        if (words[at] === word) continue;
        if (rgba === previous.rgba) {
          rgba = rgba.slice();
          words = new Uint32Array(rgba.buffer);
        }
        hash = (hash + texelHash(at, word) - texelHash(at, words[at])) | 0;
        words[at] = word;
        minX = Math.min(minX, i);
        maxX = Math.max(maxX, i);
        minY = Math.min(minY, j);
        maxY = Math.max(maxY, j);
      }
    if (minX <= maxX) rects.push({ x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 });
  }
  // The ground textures follow the edit: only these texels are sent to the graphics card again.
  if (rects.length) notePatch(previous.rgba, rgba, rects.map(r => ({ x0: r.x, y0: r.y, x1: r.x + r.width - 1, y1: r.y + r.height - 1 })).reduce(unionRect));
  return { rgba, key: rects.length ? keyOf(hash) : previous.key, dirty: { base: previous.key, rects } };
}
const grownRects = (rects: readonly OccupationRect[], d: number): OccupationRect[] => rects.map(r => ({ x0: r.x0 - d, y0: r.y0 - d, x1: r.x1 + d, y1: r.y1 + d }));

/** `previous` (a merge of an earlier source and its shapes) merged again only inside `rects`, from `source` and `shapes`
 * (a local edit: elsewhere neither changed); undefined when the merged grid moved, and the merge is made whole. */
export function withOccupationShapesRegion(previous: ForestOccupation, source: ForestOccupation | undefined, shapes: readonly OccupationShape[], rects: readonly OccupationRect[]): ForestOccupation | undefined {
  return measureDisplayProduct('merge-region', () => {
    const { x, y, cell, n } = mergeGrid(source, shapes);
    if (x !== previous.x || y !== previous.y || n !== previous.n || n * cell !== previous.width) return undefined;
    // A changed source texel moves the distances RANGE texels around and is read bilinearly; a shape clears RANGE cells around it.
    const reach = (RANGE + 2) * Math.max(cell, source ? source.width / source.n : 0),
      windows = regionWindows(grownRects(rects, reach), x, y, cell, n, 1);
    const patch = patchOccupationWindows(
      previous,
      windows,
      w => mergeTexels(source, shapes, x + w.oi * cell, y + w.oj * cell, cell, w.side),
      hash => mergedKey(source, x, y, cell, n, hash),
    );
    return { ...previous, ...patch, detail: source?.detail, ways: source?.ways, clearings: source?.clearings };
  });
}

/**
 * Rasterises applied rural land use into the shared occupation texture.
 * R and G hold signed distances (texels, positive inside) to the open and
 * forest regions, so bilinear sampling keeps sharp edges (Green 2007). The
 * raster covers only the occupied square, in the landuse/terrain frame (m).
 * Deterministic: same layer, same bytes.
 */
export function forestOccupation(landuse: LandUseLayer, maxN = 1536, minCell = 2, corridors: readonly ForestCorridor[] = [], clearings: readonly ForestClearing[] = []): ForestOccupation | undefined {
  const plan = occupationPlan(landuse, maxN, minCell, corridors, clearings);
  return plan && occupationResult(plan, occupationTexels(plan, plan.x, plan.y, plan.n));
}
/** `previous` (the occupation of the same land use with other corridors or clearings) rasterised again only inside
 * `rects` (a local edit: elsewhere nothing changed); undefined when the grid moved, and the raster is made whole. */
export function forestOccupationRegion(previous: ForestOccupation, landuse: LandUseLayer, rects: readonly OccupationRect[], corridors: readonly ForestCorridor[] = [], clearings: readonly ForestClearing[] = [], maxN = 1536, minCell = 2): ForestOccupation | undefined {
  return measureDisplayProduct('occupation-region', () => {
    const plan = occupationPlan(landuse, maxN, minCell, corridors, clearings);
    if (!plan || plan.x !== previous.x || plan.y !== previous.y || plan.n !== previous.n || plan.n * plan.cell !== previous.width) return undefined;
    const { x, y, cell, n } = plan,
      // A changed texel moves the distances RANGE texels around; the distance transform reads REACH texels beyond.
      windows = regionWindows(grownRects(rects, (RANGE + 1) * cell), x, y, cell, n, REACH + 2);
    const patch = patchOccupationWindows(
      previous,
      windows,
      w => occupationTexels(plan, x + w.oi * cell, y + w.oj * cell, w.side),
      hash => occupationKey(plan, hash),
    );
    return { ...previous, ...patch, clearings: plan.clearings, ways: plan.ways };
  });
}
interface OccupationPlan {
  landuse: LandUseLayer;
  shapes: { rings: Polygon[]; cls: number; forest: boolean }[];
  ways: ForestCorridor[];
  farms: Polygon[];
  clearings: readonly ForestClearing[];
  x: number;
  y: number;
  cell: number;
  n: number;
}
/** The shapes of the occupation and its grid. */
function occupationPlan(landuse: LandUseLayer, maxN: number, minCell: number, corridors: readonly ForestCorridor[], clearings: readonly ForestClearing[]): OccupationPlan | undefined {
  const shapes: { rings: Polygon[]; cls: number; forest: boolean }[] = [];
  for (const area of landuse.areas) {
    // A vineyard takes the garden's class (occupationKind): open rows, no orchard crown.
    const cls = area.cultivation === 'fungal' ? FUNGUS_BED : (CLASS[occupationKind(area)] ?? 0);
    if (cls || area.kind === 'forest') shapes.push({ rings: [area.poly, ...(area.holes ?? [])], cls, forest: !cls });
  }
  for (const ring of landuse.reserve) shapes.push({ rings: [ring], cls: BUILT, forest: false });
  for (const path of landuse.ways ?? []) {
    if (path.length < 2) continue;
    shapes.push({ rings: [offsetRibbon(path, 12)], cls: CLEARANCE, forest: false });
  }
  for (const shape of clearings) shapes.push({ rings: [shape.outer, ...(shape.holes ?? [])], cls: CLEARING, forest: false });
  const ways = [...corridors, ...(landuse.forestCorridors ?? [])];
  const farms = farmClearings(landuse);
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const s of shapes)
    for (const p of s.rings[0]) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  // Natural woods extend beyond the cultivated polygons. A road must clear them there too,
  // including on a terrain-only map with no fields or town reserves yet.
  for (const way of ways)
    for (let i = 0; i < way.path.length; i++) {
      const p = way.path[i],
        half = typeof way.half === 'number' ? way.half : way.half[i];
      minX = Math.min(minX, p.x - half);
      minY = Math.min(minY, p.y - half);
      maxX = Math.max(maxX, p.x + half);
      maxY = Math.max(maxY, p.y + half);
    }
  for (const ring of farms)
    for (const p of ring) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  if (!(maxX > minX && maxY > minY)) return undefined;
  const side = Math.max(maxX - minX, maxY - minY),
    cell = Math.max(minCell, side / (maxN - 2 * RANGE));
  const n = Math.min(maxN, Math.ceil(side / cell) + 2 * RANGE);
  // Cell-aligned origin: identical layers produce identical texel centres.
  const x = (Math.floor(minX / cell) - RANGE) * cell,
    y = (Math.floor(minY / cell) - RANGE) * cell;
  // Built reserves override fields and woods drawn below them.
  shapes.sort((a, b) => Number(a.cls === BUILT) - Number(b.cls === BUILT));
  return { landuse, shapes, ways, farms, clearings, x, y, cell, n };
}
/** The occupation texels of the square of `n` texels at (x, y), on the plan's cell. */
function occupationTexels(plan: OccupationPlan, x: number, y: number, n: number): Uint8Array {
  const { landuse, shapes, ways, farms, clearings, cell } = plan;
  const cls = new Uint8Array(n * n),
    open = new Uint8Array(n * n),
    forest = new Uint8Array(n * n);
  for (const s of shapes) {
    fillRings(s.rings, x, y, cell, n, (from, to) => {
      cls.fill(s.cls, from, to);
      // Towns and defensive clearings contribute their edge distance below.
      if (s.cls !== BUILT && s.cls !== CLEARING) {
        open.fill(s.forest ? 0 : 1, from, to);
        forest.fill(s.forest ? 1 : 0, from, to);
      }
    });
  }
  // Forest clearings (farmsteads, road corridors) open only wild or wooded ground: fields and plots keep their class.
  // The raster includes every corridor, including those outside cultivated land.
  const clearing = (rings: Polygon[]): void =>
    fillRings(rings, x, y, cell, n, (from, to) => {
      for (let i = from; i < to; i++)
        if (cls[i] !== BUILT && (!cls[i] || forest[i])) {
          cls[i] = CLEARING;
          open[i] = 1;
          forest[i] = 0;
        }
    });
  for (const ring of farms) clearing([ring]);
  // Corridors are distance fields, not rasterized ribbons: a road a few texels wide filled cell by cell left a
  // staircase edge in the ground and the crowns. Each texel keeps its exact signed distance (texels, positive
  // inside) to the nearest corridor capsule; it is merged into the open/forest fields below.
  const corridor = corridorDistance(
    ways.filter(way => !way.covered),
    x,
    y,
    cell,
    n,
  );
  if (corridor) for (let i = 0; i < n * n; i++) if (corridor[i] > 0 && cls[i] !== BUILT && (!cls[i] || forest[i])) cls[i] = CLEARING;
  // Covered ways only mark their own strip: the open and forest fields keep the stands whole on both sides.
  const covered = corridorDistance(
    ways.filter(way => way.covered),
    x,
    y,
    cell,
    n,
  );
  if (covered) for (let i = 0; i < n * n; i++) if (covered[i] > 0 && cls[i] !== BUILT && (!cls[i] || forest[i]) && cls[i] !== CLEARING) cls[i] = COVERED_WAY;
  // A 12 m lane can be thinner than a texel on a large map. Keep every crossed
  // cell open, as for thin building walls, rather than dropping the whole lane.
  for (const path of landuse.ways ?? [])
    for (let i = 1; i < path.length; i++) {
      // Clipped to the raster: a segment clamped to its edge would cross other cells.
      const segment = clipSegment(path[i - 1].x - x, path[i - 1].y - y, path[i].x - x, path[i].y - y, n * cell);
      if (!segment) continue;
      visitSegmentCells({ w: n, h: n, cell }, segment[0], segment[1], at => {
        cls[at] = CLEARANCE;
        open[at] = 1;
        forest[at] = 0;
      });
    }
  // Defensive clearings override reserves, fields and circulation alike.
  for (const shape of clearings)
    fillRings([shape.outer, ...(shape.holes ?? [])], x, y, cell, n, (from, to) => {
      cls.fill(CLEARING, from, to);
    });
  const defensive = clearings.length ? forestClearingRaster(clearings, x, y, cell, n) : undefined;
  const lanes = corridorDistance(
    (landuse.ways ?? []).map(path => ({ path, half: 6 })),
    x,
    y,
    cell,
    n,
  );
  const dOpen = signedDistance(open, n),
    dForest = signedDistance(forest, n);
  const reserves = landuse.reserve.map(outer => ({ outer })),
    ground = reserves.length ? forestClearingRaster(reserves, x, y, cell, n, defensive?.slice()) : defensive;
  if (ground) {
    for (let i = 0; i < n * n; i++) {
      const d = ground[i] / cell;
      dOpen[i] = Math.max(dOpen[i], d);
      dForest[i] = Math.min(dForest[i], -d);
    }
  }
  // Union with the corridors: open grows to max(open, corridor), forest shrinks to min(forest, -corridor).
  // Every ground a corridor crosses is open afterwards (fields and plots already were), so the union is exact.
  if (corridor)
    for (let i = 0; i < n * n; i++) {
      const d = corridor[i];
      if (d <= -RANGE) continue;
      if (d > dOpen[i]) dOpen[i] = d;
      if (-d < dForest[i]) dForest[i] = -d;
      if (d > 0) {
        open[i] = 1;
        forest[i] = 0;
      }
    }
  const rgba = new Uint8Array(n * n * 4);
  const enc = (d: number): number => Math.max(0, Math.min(255, Math.round(128 + 16 * d)));
  // Both fields include defensive clearings. Once ground has been merged, add farms to the shared raster.
  const farmPolygons = farms.map(outer => ({ outer })),
    cleared = farmPolygons.length ? forestClearingRaster(farmPolygons, x, y, cell, n, defensive) : defensive;
  for (let i = 0, o = 0; i < n * n; i++, o += 4) {
    rgba[o] = enc(dOpen[i]);
    rgba[o + 1] = enc(dForest[i]);
    rgba[o + 2] = cls[i];
    // Tree roots sample the signed exclusion distance. Retain the nearest class for land-use painting.
    const exclusion = Math.max(cleared ? cleared[i] / cell : -RANGE, corridor?.[i] ?? -RANGE, covered?.[i] ?? -RANGE, lanes?.[i] ?? -RANGE);
    rgba[o + 3] = enc(-exclusion);
  }
  return rgba;
}
function occupationResult(plan: OccupationPlan, rgba: Uint8Array): ForestOccupation {
  const { x, y, cell, n, clearings, ways } = plan;
  return { x, y, width: n * cell, n, rgba, clearings, ways, key: occupationKey(plan, texelsHash(rgba)) };
}
/** The key of an occupation raster from its grid and bytes: a regional pass with the same bytes has the whole key. */
function occupationKey(plan: OccupationPlan, hash: number): string {
  const { x, y, cell, n } = plan;
  return `occ:${x}:${y}:${n * cell}:${n}:${hash >>> 0}`;
}

/** The part of segment a-b inside the square [0, size]² (Liang-Barsky); undefined outside it. */
function clipSegment(ax: number, ay: number, bx: number, by: number, size: number): [{ x: number; y: number }, { x: number; y: number }] | undefined {
  let t0 = 0,
    t1 = 1;
  const dx = bx - ax,
    dy = by - ay;
  for (const [p, q] of [
    [-dx, ax],
    [dx, size - ax],
    [-dy, ay],
    [dy, size - ay],
  ]) {
    if (p === 0) {
      if (q < 0) return undefined;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  return t0 <= t1
    ? [
        { x: ax + t0 * dx, y: ay + t0 * dy },
        { x: ax + t1 * dx, y: ay + t1 * dy },
      ]
    : undefined;
}

/** Signed distance (texels, positive inside) of each texel centre to the union of the corridor capsules, with the
 * half width interpolated along each segment; -RANGE (saturated) beyond reach. Undefined without corridors. */
function corridorDistance(corridors: NonNullable<ForestOccupation['ways']>, x0: number, y0: number, cell: number, n: number): Float32Array | undefined {
  if (!corridors.length) return undefined;
  const out = new Float32Array(n * n).fill(-RANGE),
    reach = RANGE * cell;
  // A corridor narrower than the texel pitch is sampled at texel centres only: the field then dips below zero
  // between samples and the bilinear read breaks the lane into a chain of beads (and the class channel into dots).
  // Flooring the half width at MIN_HALF texels keeps every point of the centre line inside the interpolated
  // zero contour (worst bilinear dip on a line is half a texel), so the corridor stays one continuous lane.
  const floor = MIN_HALF * cell;
  for (const c of corridors)
    for (let k = 1; k < c.path.length; k++) {
      const a = c.path[k - 1],
        b = c.path[k];
      const ha = Math.max(floor, typeof c.half === 'number' ? c.half : c.half[k - 1]),
        hb = Math.max(floor, typeof c.half === 'number' ? c.half : c.half[k]);
      const dx = b.x - a.x,
        dy = b.y - a.y,
        l2 = dx * dx + dy * dy,
        r = Math.max(ha, hb) + reach;
      const i0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - r - x0) / cell)),
        i1 = Math.min(n - 1, Math.ceil((Math.max(a.x, b.x) + r - x0) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - r - y0) / cell)),
        j1 = Math.min(n - 1, Math.ceil((Math.max(a.y, b.y) + r - y0) / cell));
      for (let j = j0; j <= j1; j++) {
        const py = y0 + (j + 0.5) * cell - a.y;
        for (let i = i0; i <= i1; i++) {
          const px = x0 + (i + 0.5) * cell - a.x,
            t = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
          // Most texels of a segment's box already hold a nearer capsule: compare squared lengths first, so the
          // square root is taken only where this segment wins (this loop is the cost of the occupation raster).
          const ex = px - t * dx,
            ey = py - t * dy,
            at = j * n + i,
            room = ha + (hb - ha) * t - out[at] * cell;
          if (room <= 0 || ex * ex + ey * ey >= room * room) continue;
          const d = (ha + (hb - ha) * t - Math.sqrt(ex * ex + ey * ey)) / cell;
          if (d > out[at]) out[at] = d;
        }
      }
    }
  return out;
}

/**
 * Signed Euclidean distance in texels, positive inside, zero midway between
 * texel centres. One transform to the boundary texels (those with a 4-neighbour
 * on the other side) gives both signs: d = ±(distance + 1/2).
 */
/** Reach of the transform: the retained R/G channels saturate at |d| = 8 texels (128 + 16 d), so past 12 texels the exact value is never read. */
const REACH = 12,
  FAR = REACH * REACH;
const ROOTS = Float64Array.from({ length: FAR + 1 }, (_, i) => Math.sqrt(i));
function signedDistance(mask: Uint8Array, n: number): Float32Array {
  const squared = new Uint8Array(n * n).fill(FAR);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        m = mask[i];
      if ((x > 0 && mask[i - 1] !== m) || (x < n - 1 && mask[i + 1] !== m) || (y > 0 && mask[i - n] !== m) || (y < n - 1 && mask[i + n] !== m)) squared[i] = 0;
    }
  squaredGridDistance(squared, n, n, REACH);
  const d = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) d[i] = (ROOTS[squared[i]] + 0.5) * (mask[i] ? 1 : -1);
  return d;
}
