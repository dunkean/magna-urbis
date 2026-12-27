import { fillRings } from '../render/forestClearance';
import { mergedOccupationTexels, occupationTexels, packOccupation } from '../../../rust/bridge/renderGeometry';
import type { ForestClearing, ForestOccupation } from '../../../rust/bridge/terrainForest';
import type { Polygon } from '../gen/core/geom';
import { offsetRibbon } from '../gen/core/geom';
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
  CLEARANCE = 9,
  CLEARING = 11,
  RANGE = 8,
  /** Reach of the distance transform of the regions (texels; `REACH` of render_geometry/occupation.rs). */ TRANSFORM_REACH = 12;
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
/** The grid of the merged raster: the source's own when it is as fine and holds the shapes with their reach (its texels
 * are then kept as they are), else a square around both, cell-aligned. */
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
  if (source && side === source.width && cell >= source.width / source.n) {
    const reach = (RANGE * source.width) / source.n,
      inside = (p: { x: number; y: number }) => p.x >= source.x + reach && p.y >= source.y + reach && p.x <= source.x + source.width - reach && p.y <= source.y + source.width - reach;
    if (shapes.every(shape => shape.outer.every(inside))) return { x: source.x, y: source.y, cell: source.width / source.n, n: source.n };
  }
  const n = rasterSide(Math.ceil(side / cell) + RANGE * 2, 1536),
    x = Math.floor(x0 / cell) * cell - RANGE * cell,
    y = Math.floor(y0 / cell) * cell - RANGE * cell;
  return { x, y, cell, n };
}
/** The side of a ground raster of at least `texels` a side: a multiple of 64, halved six times without a remainder. An
 * odd side costs its reductions for the graphics card ten times more, on the page's own thread. */
export const rasterSide = (texels: number, most: number): number => Math.min(most, Math.ceil(texels / 64) * 64);
const ringsOf = (shape: { outer: Polygon; holes?: Polygon[] }): Polygon[] => [shape.outer, ...(shape.holes ?? [])];
/** The merged texels of the square of `n` texels of `cell` metres at (x, y): the source, the shapes over it. */
function mergeTexels(source: ForestOccupation | undefined, shapes: readonly OccupationShape[], x: number, y: number, cell: number, n: number): Uint8Array {
  const from = source && { x: source.x, y: source.y, cell: source.width / source.n, n: source.n, rgba: source.rgba };
  return mergedOccupationTexels({ x, y, cell, n }, from, shapes.map(ringsOf), (source?.clearings ?? []).map(ringsOf), source?.ways ?? []);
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
  return plan && occupationResult(plan, occupationTexels(plan, plan.packed));
}
/** `previous` (the occupation of the same land use with other corridors or clearings) rasterised again only inside
 * `rects` (a local edit: elsewhere nothing changed); undefined when the grid moved, and the raster is made whole. */
export function forestOccupationRegion(previous: ForestOccupation, landuse: LandUseLayer, rects: readonly OccupationRect[], corridors: readonly ForestCorridor[] = [], clearings: readonly ForestClearing[] = [], maxN = 1536, minCell = 2): ForestOccupation | undefined {
  return measureDisplayProduct('occupation-region', () => {
    const plan = occupationPlan(landuse, maxN, minCell, corridors, clearings);
    if (!plan || plan.x !== previous.x || plan.y !== previous.y || plan.n !== previous.n || plan.n * plan.cell !== previous.width) return undefined;
    const { x, y, cell, n } = plan,
      // A changed texel moves the distances RANGE texels around; the distance transform reads TRANSFORM_REACH texels beyond.
      windows = regionWindows(grownRects(rects, (RANGE + 1) * cell), x, y, cell, n, TRANSFORM_REACH + 2);
    const patch = patchOccupationWindows(
      previous,
      windows,
      w => occupationTexels({ x: x + w.oi * cell, y: y + w.oj * cell, cell, n: w.side }, plan.packed),
      hash => occupationKey(plan, hash),
    );
    return { ...previous, ...patch, clearings: plan.clearings, ways: plan.ways };
  });
}
interface OccupationPlan {
  /** Its shapes, for `occupationTexels`. */
  packed: Float64Array;
  ways: ForestCorridor[];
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
  const n = rasterSide(Math.ceil(side / cell) + 2 * RANGE, maxN);
  // Cell-aligned origin: identical layers produce identical texel centres.
  const x = (Math.floor(minX / cell) - RANGE) * cell,
    y = (Math.floor(minY / cell) - RANGE) * cell;
  // Built reserves override fields and woods drawn below them.
  shapes.sort((a, b) => Number(a.cls === BUILT) - Number(b.cls === BUILT));
  const packed = packOccupation({ areas: shapes, farms, clearings: clearings.map(ringsOf), reserves: landuse.reserve, ways: ways.filter(way => !way.covered), covered: ways.filter(way => way.covered), lanes: (landuse.ways ?? []).map(path => ({ path, half: 6 })) });
  return { packed, ways, clearings, x, y, cell, n };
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
