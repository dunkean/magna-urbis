import { regionalStreetKind } from './roadSurfaces';
import { roadSurface } from './roadSurface';
import { pavedRank, streetBedClass, streetRank } from './roadStyle';
import { STRUCTURE_ROLES } from './groundBlend';
/** City GPU renderer — geometry, built once per plan (no DOM, no WebGL: runs in a worker,
 * in Node tests or on the main thread).
 *  - Fills: polygons packed as flat float32 coordinates relative to a city origin
 *    (millimetre precision over tens of kilometres), triangulated by earcut (holes
 *    bridged), plus outline edge pairs on the same vertices. Every vertex carries a
 *    feature id; colours live in a per-feature texture, so a view, palette, layer or
 *    level-of-detail change never touches the geometry.
 *  - Strokes (streets, walls): one instance per centreline segment, extruded and
 *    antialiased on the GPU (round joins and caps from a capsule distance field).
 *  - Points (towers): one instance per disc.
 * The triangulation can be split over workers by polygon ranges (cityGlWorker.ts). */
import type { Point, Shape } from '../../../rust/bridge/urban';
import { GARDEN_BED_WIDTH, GARDEN_PATH_WIDTH, townGardens } from './readableGardens';
import type { CityBuildings, CityScene } from './city/model/contract';
import type { CityRoofShape } from './city/model/contract';
import { streetTraffic } from './city/streetTraffic';
import { pavingMeta } from './city/streetPaving';
import { layoutStreetPavements, layoutStreetPavings } from './roadPavement';
import { pavedMouths, type PavedMouth } from './city/pavedMouths';
import { isBoardwalk } from './cityGround';
import { CROSSINGS, streetMinPx } from './city/look';
import { earcut } from './cityGlEarcut';

export interface CityGlRange {
  start: number;
  count: number;
}

// ---------------------------------------------------------------- polygon packing
/** Polygons as flat arrays: rings[r]..rings[r+1] are the vertices of ring r,
 * polys[p]..polys[p+1] the rings of polygon p (outer first), features[p] its feature. */
export interface CityGlPolygons {
  coords: Float32Array;
  rings: Uint32Array;
  polys: Uint32Array;
  features: Uint32Array;
  /** Optional outer-ring side to omit from the outline, stored as index + 1 (0 draws all sides). */
  hiddenEdges?: Uint8Array;
  /** 1 at each starting vertex whose outgoing outline side is omitted. */
  omitOutline?: Uint8Array;
}

class Grow<T extends Float32Array | Uint32Array> {
  length = 0;
  constructor(public data: T) {}
  reserve(n: number): void {
    if (this.length + n <= this.data.length) return;
    const next = new (this.data.constructor as new (n: number) => T)(Math.max(this.length + n, this.data.length * 2));
    next.set(this.data.subarray(0, this.length) as never);
    this.data = next;
  }
  push(v: number): void {
    this.reserve(1);
    this.data[this.length++] = v;
  }
  done(): T {
    return this.data.slice(0, this.length) as T;
  }
}

export class CityGlPacker {
  private coords = new Grow(new Float32Array(512));
  private rings = new Grow(new Uint32Array(64));
  private polys = new Grow(new Uint32Array(64));
  private features = new Grow(new Uint32Array(64));
  private hiddenEdges?: Map<number, number>;
  private omitOutline?: number[];
  constructor(readonly origin: Point) {
    this.rings.push(0);
    this.polys.push(0);
  }
  get vertexCount(): number {
    return this.coords.length / 2;
  }
  get polygonCount(): number {
    return this.features.length;
  }
  /** One polygon (outer ring + holes) for `feature`. Degenerate rings are skipped;
   * a repeated closing point is dropped (earcut and the outlines close rings). */
  add(shape: CityRoofShape, feature: number): void {
    if (!shape?.outer || shape.outer.length < 3) return;
    const start = this.vertexCount,
      outerRing = this.rings.length - 1;
    let added = 0;
    for (const ring of [shape.outer, ...(shape.holes ?? [])]) {
      if (!ring || ring.length < 3) continue;
      const closed = ring.length > 3 && ring[0].x === ring[ring.length - 1].x && ring[0].y === ring[ring.length - 1].y;
      const n = closed ? ring.length - 1 : ring.length,
        ox = this.origin.x,
        oy = this.origin.y;
      this.coords.reserve(n * 2);
      const data = this.coords.data;
      for (let i = 0; i < n; i++) {
        data[this.coords.length++] = ring[i].x - ox;
        data[this.coords.length++] = ring[i].y - oy;
      }
      this.rings.push(this.coords.length / 2);
      added++;
    }
    if (!added) return;
    if (shape.hiddenEdge !== undefined) (this.hiddenEdges ??= new Map()).set(this.polygonCount, shape.hiddenEdge + 1);
    if (shape.omitOutline?.length) {
      const end = this.rings.data[outerRing + 1] - start;
      for (const i of shape.omitOutline) if (i < end) (this.omitOutline ??= []).push(start + i);
    }
    this.polys.push(this.rings.length - 1);
    this.features.push(feature);
  }
  done(): CityGlPolygons {
    const packed: CityGlPolygons = { coords: this.coords.done(), rings: this.rings.done(), polys: this.polys.done(), features: this.features.done() };
    if (this.hiddenEdges) {
      packed.hiddenEdges = new Uint8Array(this.polygonCount);
      for (const [polygon, edge] of this.hiddenEdges) packed.hiddenEdges[polygon] = edge;
    }
    if (this.omitOutline) {
      packed.omitOutline = new Uint8Array(this.vertexCount);
      for (const i of this.omitOutline) packed.omitOutline[i] = 1;
    }
    return packed;
  }
}

// ---------------------------------------------------------------- triangulation
export interface CityGlTriangulation {
  /** Triangle vertex indices (into the packed vertices). */
  triangles: Uint32Array;
  /** Outline edges as vertex pairs. */
  lines: Uint32Array;
  /** Indices emitted per polygon (triangles ×3, lines ×2), to rebuild layer ranges. */
  polyTriangles: Uint32Array;
  polyLines: Uint32Array;
}
/** Triangulate polygons [from, to) of a packing. Vertex indices are global. */
type PolygonSlice = Pick<CityGlPolygons, 'coords' | 'rings' | 'polys' | 'hiddenEdges' | 'omitOutline'>;
export function triangulatePolygons(p: PolygonSlice, from = 0, to = p.polys.length - 1): CityGlTriangulation {
  const tri = new Grow(new Uint32Array(1 << 14)),
    lin = new Grow(new Uint32Array(1 << 14));
  const polyTriangles = new Uint32Array(Math.max(0, to - from)),
    polyLines = new Uint32Array(Math.max(0, to - from));
  const local: number[] = [],
    holes: number[] = [];
  for (let q = from; q < to; q++) {
    const r0 = p.polys[q],
      r1 = p.polys[q + 1],
      v0 = p.rings[r0],
      v1 = p.rings[r1];
    holes.length = 0;
    for (let r = r0 + 1; r < r1; r++) holes.push(p.rings[r] - v0);
    local.length = 0;
    earcut(p.coords.subarray(v0 * 2, v1 * 2), holes, local);
    tri.reserve(local.length);
    for (let i = 0; i < local.length; i++) tri.data[tri.length++] = v0 + local[i];
    polyTriangles[q - from] = local.length;
    const hidden = v0 + (p.hiddenEdges?.[q] ?? 0) - 1,
      lineStart = lin.length;
    lin.reserve((v1 - v0) * 2);
    for (let r = r0; r < r1; r++) {
      const a = p.rings[r],
        b = p.rings[r + 1];
      for (let i = a; i < b; i++) {
        if (i === hidden || p.omitOutline?.[i]) continue;
        lin.data[lin.length++] = i;
        lin.data[lin.length++] = i + 1 < b ? i + 1 : a;
      }
    }
    polyLines[q - from] = lin.length - lineStart;
  }
  return { triangles: tri.done(), lines: lin.done(), polyTriangles, polyLines };
}

/** Polygon ranges of about equal vertex counts, for parallel triangulation. */
export function splitPolygons(p: Pick<CityGlPolygons, 'rings' | 'polys'>, parts: number): Array<[number, number]> {
  const total = p.polys.length - 1,
    vertices = p.rings[p.rings.length - 1],
    out: Array<[number, number]> = [];
  if (total <= 0) return out;
  let from = 0;
  for (let k = 1; k <= parts && from < total; k++) {
    let to = from;
    if (k === parts) to = total;
    else {
      const goal = (vertices * k) / parts;
      while (to < total && p.rings[p.polys[to + 1]] <= goal) to++;
      to = Math.max(to, from + 1);
    }
    out.push([from, to]);
    from = to;
  }
  if (from < total) out[out.length - 1][1] = total;
  return out;
}
/** Self-contained slice of polygons [from, to): vertex indices rebased to 0 (worker input). */
export function slicePolygons(p: CityGlPolygons, from: number, to: number): PolygonSlice & { vertexOffset: number } {
  const r0 = p.polys[from],
    r1 = p.polys[to],
    v0 = p.rings[r0],
    v1 = p.rings[r1];
  const rings = new Uint32Array(r1 - r0 + 1),
    polys = new Uint32Array(to - from + 1);
  for (let r = r0; r <= r1; r++) rings[r - r0] = p.rings[r] - v0;
  for (let q = from; q <= to; q++) polys[q - from] = p.polys[q] - r0;
  return { coords: p.coords.slice(v0 * 2, v1 * 2), rings, polys, hiddenEdges: p.hiddenEdges?.slice(from, to), omitOutline: p.omitOutline?.slice(v0, v1), vertexOffset: v0 };
}
/** Concatenate slice results (in order), shifting each by its vertex offset. */
export function mergeTriangulations(parts: Array<{ result: CityGlTriangulation; vertexOffset: number }>): CityGlTriangulation {
  const sum = (k: keyof CityGlTriangulation): number => parts.reduce((s, x) => s + x.result[k].length, 0);
  const out: CityGlTriangulation = { triangles: new Uint32Array(sum('triangles')), lines: new Uint32Array(sum('lines')), polyTriangles: new Uint32Array(sum('polyTriangles')), polyLines: new Uint32Array(sum('polyLines')) };
  const at = { triangles: 0, lines: 0, polyTriangles: 0, polyLines: 0 };
  for (const { result, vertexOffset } of parts) {
    for (const k of ['triangles', 'lines'] as const) {
      const src = result[k],
        dst = out[k],
        o = at[k];
      if (vertexOffset) for (let i = 0; i < src.length; i++) dst[o + i] = src[i] + vertexOffset;
      else dst.set(src, o);
      at[k] += src.length;
    }
    for (const k of ['polyTriangles', 'polyLines'] as const) {
      out[k].set(result[k], at[k]);
      at[k] += result[k].length;
    }
  }
  return out;
}

// ---------------------------------------------------------------- fill meshes
/** World-space box of a spatial chunk: polygons (or segments) of one CELL-metre grid
 * cell, contiguous in the buffers, so a frame draws only the chunks in view (consecutive
 * visible chunks merge into one draw call). */
export type CityGlBox4 = [number, number, number, number];
const CITY_GL_CELL = 512;
export interface CityGlChunk {
  key?: number;
  box: CityGlBox4;
  triangles: CityGlRange;
  lines: CityGlRange;
}
interface CityGlFillLayer {
  features: [number, number];
  polygons: [number, number];
  triangles: CityGlRange;
  lines: CityGlRange;
  chunks: CityGlChunk[];
}
export interface CityGlFillMesh {
  origin: Point;
  positions: Float32Array;
  vertexFeatures: Uint32Array;
  triangles: Uint32Array;
  lines: Uint32Array;
  layers: Record<string, CityGlFillLayer>;
  featureCount: number;
}
interface CityGlSourceLayer {
  features: [number, number];
  polygons: [number, number];
  chunks: Array<{ key?: number; box: CityGlBox4; polygons: [number, number] }>;
}
export interface CityGlFillSource {
  polygons: CityGlPolygons;
  layers: Record<string, CityGlSourceLayer>;
  featureCount: number;
  origin: Point;
}

const shapesBox = (shapes: readonly Shape[]): CityGlBox4 => {
  const b: CityGlBox4 = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of shapes)
    for (const p of s?.outer ?? []) {
      if (p.x < b[0]) b[0] = p.x;
      if (p.y < b[1]) b[1] = p.y;
      if (p.x > b[2]) b[2] = p.x;
      if (p.y > b[3]) b[3] = p.y;
    }
  return b;
};
export const grow4 = (c: CityGlBox4, b: CityGlBox4): void => {
  if (b[0] < c[0]) c[0] = b[0];
  if (b[1] < c[1]) c[1] = b[1];
  if (b[2] > c[2]) c[2] = b[2];
  if (b[3] > c[3]) c[3] = b[3];
};
const cellKey = (b: CityGlBox4, cellSize = CITY_GL_CELL): number => (Number.isFinite(b[0]) ? (Math.floor((b[1] + b[3]) / 2 / cellSize) + 32768) * 65536 + Math.floor((b[0] + b[2]) / 2 / cellSize) + 32768 : -1);
/** Items packed between two pauses of the resumable packers (about a millisecond of work). */
const PACK_STEP = 256;
import { runSteps } from './runSteps';
export { runSteps };
/** Pack items (each a list of shapes sharing one feature id = firstFeature + item index)
 * grouped by grid cell, row-major; one chunk per occupied cell. Pauses every PACK_STEP items. */
function* packLayerSteps(packer: CityGlPacker, items: ReadonlyArray<readonly Shape[]>, firstFeature: number): Generator<void, CityGlSourceLayer> {
  const boxes: CityGlBox4[] = new Array(items.length),
    keys: number[] = new Array(items.length);
  for (let i = 0; i < items.length; i++) {
    boxes[i] = shapesBox(items[i]);
    keys[i] = cellKey(boxes[i]);
    if ((i + 1) % (4 * PACK_STEP) === 0) yield;
  }
  const order = items.map((_, i) => i).sort((a, b) => keys[a] - keys[b] || a - b);
  yield;
  const p0 = packer.polygonCount,
    chunks: CityGlSourceLayer['chunks'] = [];
  let current: CityGlSourceLayer['chunks'][number] | undefined,
    key = NaN,
    n = 0;
  for (const i of order) {
    if (++n % PACK_STEP === 0) yield;
    if (!current || keys[i] !== key) {
      if (current) current.polygons[1] = packer.polygonCount;
      current = { key: keys[i], box: [Infinity, Infinity, -Infinity, -Infinity], polygons: [packer.polygonCount, packer.polygonCount] };
      chunks.push(current);
      key = keys[i];
    }
    for (const shape of items[i]) packer.add(shape, firstFeature + i);
    grow4(current.box, boxes[i]);
  }
  if (current) current.polygons[1] = packer.polygonCount;
  return { features: [firstFeature, firstFeature + items.length], polygons: [p0, packer.polygonCount], chunks: chunks.filter(c => c.polygons[1] > c.polygons[0]) };
}

export function cityOrigin(scene: Pick<CityScene, 'extent'>): Point {
  const e = scene.extent;
  return Number.isFinite(e.minX) ? { x: Math.round((e.minX + e.maxX) / 2), y: Math.round((e.minY + e.maxY) / 2) } : { x: 0, y: 0 };
}
/** The retained fill inputs omit the town's unrelated buildings, streets and spatial bins. */
export type CityFillPlan = Pick<CityScene, 'extent' | 'footprint' | 'blocks' | 'parcels' | 'quays' | 'enclosureProfiles' | 'lotYards' | 'activityGround'> &
  (Pick<CityScene, 'layouts'> | { waterways: NonNullable<NonNullable<CityScene['layouts'][number]['structure']>['waterways']> });
/** Plan polygons: footprint, blocks, parcels, quays (feature ids in that order). */
export const packPlan = (scene: CityFillPlan, origin = cityOrigin(scene)): CityGlFillSource => runSteps(packPlanSteps(scene, origin));
/** `packPlan` in resumable steps (live compositor: packed a few milliseconds at a time between frames). */
export function* packPlanSteps(scene: CityFillPlan, origin = cityOrigin(scene)): Generator<void, CityGlFillSource> {
  const packer = new CityGlPacker(origin),
    layers: CityGlFillSource['layers'] = {};
  let feature = 0;
  layers.footprint = yield* packLayerSteps(
    packer,
    scene.footprint.map(s => [s]),
    feature,
  );
  feature += scene.footprint.length;
  layers.blocks = yield* packLayerSteps(
    packer,
    scene.blocks.map(b => b.ground ?? [b.shape]),
    feature,
  );
  feature += scene.blocks.length;
  layers.parcels = yield* packLayerSteps(
    packer,
    scene.parcels.map(p => p.ground ?? [p.shape]),
    feature,
  );
  feature += scene.parcels.length;
  const quays = scene.quays ?? [];
  layers.quays = yield* packLayerSteps(
    packer,
    quays.map(q => [q.shape]),
    feature,
  );
  feature += quays.length;
  // Canal ribbons and their bridges and lock gates (drawCityWaterways); coloured by the live look only.
  const canals = 'waterways' in scene ? scene.waterways : scene.layouts.flatMap(layout => layout.structure?.waterways ?? []);
  const ribbons = canals.map(w => [w.shape]),
    crossings = canals.flatMap(w => [...w.crossings, ...(w.locks ?? [])]).map(s => [s]);
  layers.waterways = yield* packLayerSteps(packer, ribbons, feature);
  feature += ribbons.length;
  layers.waterwayBridges = yield* packLayerSteps(packer, crossings, feature);
  feature += crossings.length;
  for (const [layer, shapes] of [
    ['yards', scene.lotYards],
    ['activityGround', scene.activityGround],
  ] as const) {
    if (!shapes?.length) continue;
    layers[layer] = yield* packLayerSteps(
      packer,
      shapes.map(item => [item.shape]),
      feature,
    );
    feature += shapes.length;
  }
  return { polygons: packer.done(), layers, featureCount: feature, origin };
}
/** Building polygons: every shape of a building's surface shares its feature id (= item index). */
export const packBuildings = (buildings: CityBuildings | undefined, origin: Point): CityGlFillSource => runSteps(packBuildingsSteps(buildings, origin));
/** `packBuildings` in resumable steps. */
export function* packBuildingsSteps(buildings: CityBuildings | undefined, origin: Point): Generator<void, CityGlFillSource> {
  const packer = new CityGlPacker(origin),
    items = buildings?.items ?? [],
    roofs = buildings?.roofs;
  const layers: Record<string, CityGlSourceLayer> = {};
  layers.buildings = yield* packLayerSteps(
    packer,
    items.map(b => b.surface),
    0,
  );
  layers.buildingFootprints = yield* packLayerSteps(
    packer,
    items.map(b => b.footprint ?? b.building.footprint),
    0,
  );
  layers.ruins = yield* packLayerSteps(
    packer,
    items.map(b => b.ruins ?? []),
    0,
  );
  layers.terraces = yield* packLayerSteps(
    packer,
    items.map(b => b.terraces ?? []),
    0,
  );
  if (!roofs) return { polygons: packer.done(), layers, featureCount: items.length, origin };
  // Features: buildings [0, n), roof pans [n, n + r), shadows [n + r, 2n + r).
  layers.roofs = yield* packLayerSteps(
    packer,
    roofs.shapes.map(s => [s]),
    items.length,
  );
  layers.shadows = yield* packLayerSteps(packer, roofs.shadows, items.length + roofs.shapes.length);
  return { polygons: packer.done(), layers, featureCount: 2 * items.length + roofs.shapes.length, origin };
}
/** Assemble a fill mesh from a packing and its triangulation. */
export function fillMesh(source: CityGlFillSource, t: CityGlTriangulation): CityGlFillMesh {
  const { polygons: p } = source,
    vertexFeatures = new Uint32Array(p.coords.length / 2);
  for (let q = 0; q + 1 < p.polys.length; q++) vertexFeatures.fill(p.features[q], p.rings[p.polys[q]], p.rings[p.polys[q + 1]]);
  const triStart = new Uint32Array(t.polyTriangles.length + 1),
    lineStart = new Uint32Array(t.polyLines.length + 1);
  for (let q = 0; q < t.polyTriangles.length; q++) {
    triStart[q + 1] = triStart[q] + t.polyTriangles[q];
    lineStart[q + 1] = lineStart[q] + t.polyLines[q];
  }
  const layers: Record<string, CityGlFillLayer> = {};
  const ranges = (p: [number, number]): { triangles: CityGlRange; lines: CityGlRange } => ({ triangles: { start: triStart[p[0]], count: triStart[p[1]] - triStart[p[0]] }, lines: { start: lineStart[p[0]], count: lineStart[p[1]] - lineStart[p[0]] } });
  for (const [name, l] of Object.entries(source.layers)) layers[name] = { features: l.features, polygons: l.polygons, ...ranges(l.polygons), chunks: l.chunks.map(c => ({ key: c.key, box: c.box, ...ranges(c.polygons) })) };
  return { origin: source.origin, positions: p.coords, vertexFeatures, triangles: t.triangles, lines: t.lines, layers, featureCount: source.featureCount };
}
export const buildFillMeshSync = (source: CityGlFillSource): CityGlFillMesh => fillMesh(source, triangulatePolygons(source.polygons));

/** Topmost feature of a layer whose triangles contain a world point (CPU check of
 * what the GPU draws; used by tests and as a fallback pick). */
export function meshFeatureAt(mesh: CityGlFillMesh, layer: string, point: Point): number | undefined {
  const l = mesh.layers[layer];
  if (!l) return undefined;
  const x = point.x - mesh.origin.x,
    y = point.y - mesh.origin.y,
    P = mesh.positions,
    T = mesh.triangles;
  let hit: number | undefined;
  for (let i = l.triangles.start; i < l.triangles.start + l.triangles.count; i += 3) {
    if (T[i] === 0xffffffff) continue;
    const a = T[i] * 2,
      b = T[i + 1] * 2,
      c = T[i + 2] * 2;
    const d1 = (x - P[b]) * (P[a + 1] - P[b + 1]) - (P[a] - P[b]) * (y - P[b + 1]);
    const d2 = (x - P[c]) * (P[b + 1] - P[c + 1]) - (P[b] - P[c]) * (y - P[c + 1]);
    const d3 = (x - P[a]) * (P[c + 1] - P[a + 1]) - (P[c] - P[a]) * (y - P[a + 1]);
    if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) hit = mesh.vertexFeatures[T[i]];
  }
  return hit;
}

// ---------------------------------------------------------------- stroke and point instances
/** Stroke instance: ax, ay, bx, by, width (m), min width (CSS px), along (m from the
 * polyline start), feature id (u32), meta (u32), end width (m). Curb triangles reuse the width fields for their third point and centre. */
export const STROKE_STRIDE = 10;
export const META = {
  rank: 0xf,
  crossing: 1 << 4,
  buttStart: 1 << 5,
  buttEnd: 1 << 6,
  boardwalk: 1 << 7,
  solidEdge: 1 << 8,
  stairs: 1 << 11,
  paved: 1 << 12,
  ground: 1 << 13,
  track: 1 << 14,
  join: 1 << 15,
  loose: 1 << 16,
  dashed: 1 << 17,
  pixelSegment: 1 << 18,
  regional: 1 << 19,
} as const;
export interface CityGlStrokes {
  /** Independently retained records in draw order (lot boundaries). */
  parts?: readonly ArrayBuffer[];
  data: ArrayBuffer;
  count: number;
  /** Spatial chunks in instance order (boxes padded by the stroke width); absent = draw all. */
  chunks?: Array<{ box: CityGlBox4; first: number; count: number }>;
  /** firstWithRank[k]: first instance whose sort key ≤ k (instances are sorted minor → major, crossings last). */
  firstWithRank: number[];
  bedMask?: number;
  changedStreetGeometry?: ReadonlySet<number>;
  /** Retained street geometry keyed by its feature index in the source scene. */
  streets?: readonly { data: ArrayBuffer; rank: number; cell: number; box: CityGlBox4; bedMask: number; junctions?: readonly StreetJoin[]; mouth?: PavedMouth }[];
  /** Source feature to sorted instance record. Shared while ranks, cells and segment counts stay fixed. */
  streetSlots?: { part: number; offset: number; chunk: number }[];
  crossingStart?: number;
}
export function strokeWriter(segments: number): { f: Float32Array; u: Uint32Array; buffer: ArrayBuffer; n: number; put(a: Point, b: Point, o: Point, width: number, minPx: number, along: number, feature: number, meta: number, endWidth?: number): void } {
  const buffer = new ArrayBuffer(Math.max(1, segments) * STROKE_STRIDE * 4),
    f = new Float32Array(buffer),
    u = new Uint32Array(buffer);
  const w = {
    f,
    u,
    buffer,
    n: 0,
    put(a: Point, b: Point, o: Point, width: number, minPx: number, along: number, feature: number, meta: number, endWidth?: number): void {
      const i = w.n++ * STROKE_STRIDE;
      f[i] = a.x - o.x;
      f[i + 1] = a.y - o.y;
      f[i + 2] = b.x - o.x;
      f[i + 3] = b.y - o.y;
      f[i + 4] = width;
      f[i + 5] = minPx;
      f[i + 6] = along;
      u[i + 7] = feature;
      u[i + 8] = meta;
      f[i + 9] = endWidth ?? width;
    },
  };
  return w;
}
/** Polyline → segment instances; butt flags on the two ends only (joins stay round). */
/** `width`: one width, or the per-vertex widths (each segment takes the mean of its two, so tapers show).
 * `butt`: both ends square, or [start, end]. */
export function putPolyline(w: ReturnType<typeof strokeWriter>, path: readonly Point[], o: Point, width: number | readonly number[], minPx: number, feature: number, meta: number, butt: boolean | readonly [boolean, boolean]): void {
  let along = 0,
    first = -1,
    last = -1;
  const at = (k: number): number => (typeof width === 'number' ? width : (width[k] ?? width[width.length - 1] ?? 4));
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1],
      b = path[k],
      len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(len > 1e-4)) continue;
    if (first < 0) first = w.n;
    last = w.n;
    w.put(a, b, o, at(k - 1), minPx, along, feature, meta, at(k));
    along += len;
  }
  const [start, end] = typeof butt === 'boolean' ? [butt, butt] : butt;
  if (start && first >= 0) w.u[first * STROKE_STRIDE + 8] |= META.buttStart;
  if (end && last >= 0) w.u[last * STROKE_STRIDE + 8] |= META.buttEnd;
}
function writeStreet(w: ReturnType<typeof strokeWriter>, scene: CityScene, i: number, origin: Point, surface: boolean, planPath: boolean) {
  const s = scene.streets[i],
    rank = Math.min(15, Math.max(0, s.rank)),
    layout = scene.layouts[s.layout],
    pavement = layoutStreetPavements(layout)?.[s.index],
    paving = layoutStreetPavings(layout)?.[s.index],
    traffic = paving && paving.bond !== 'earth' ? undefined : streetTraffic(s, pavement, layout?.programme?.population),
    wear = traffic === 'cart' ? 1 : traffic === 'foot' ? 2 : traffic === 'stone' ? 3 : 0;
  let meta = (wear << 9) | rank;
  const region = regionalStreetKind(s.role, s.rank);
  if (region) meta |= META.regional;
  if (CROSSINGS.has(s.role)) meta |= META.crossing;
  if (isBoardwalk(s.role)) meta |= META.boardwalk;
  if (s.role === 'bridge' || s.role === 'mole') meta |= META.solidEdge;
  if (s.role === 'stairs' || s.role === 'port-stairs') meta |= META.stairs;
  if (!STRUCTURE_ROLES.has(s.role)) meta |= META.ground;
  const paved = pavedRank(region ?? streetRank(s.role, s.rank), pavement);
  if (paved) meta |= META.paved;
  meta |= (streetBedClass(region && paving ? 'street' : s.role, s.rank, paved) << 20) | pavingMeta(paving);
  if (s.role === 'track' || region === 'track') meta |= META.track;
  const widths = !surface || isBoardwalk(s.role) || !s.joined.widths.length ? s.width : s.joined.widths.map(x => (Number.isFinite(x) && x > 0 ? x : s.width));
  const mouth = surface && !planPath ? streetMouths(scene).get(i) : undefined;
  if (!mouth) return putPolyline(w, s.joined.stroke, origin, widths, streetMinPx(s.role, s.rank, planPath), i, meta, true);
  // The stroke leaves from the street's own end: the half width it runs on along another way gives place to the paving.
  const { path, stroke } = s.joined,
    from = mouth.start.length && stroke[0] !== path[0] ? 1 : 0,
    to = mouth.end.length && stroke[stroke.length - 1] !== path[path.length - 1] ? stroke.length - 1 : stroke.length,
    own = stroke.map((_, k) => (typeof widths === 'number' ? widths : (widths[k] ?? widths[widths.length - 1]))).slice(from, to);
  const line = [...mouth.start.slice().reverse(), ...stroke.slice(from, to), ...mouth.end];
  putPolyline(w, line, origin, [...mouth.start.map(() => own[0]), ...own, ...mouth.end.map(() => own[own.length - 1])], streetMinPx(s.role, s.rank, planPath), i, meta, true);
}
const sameMouth = (a: PavedMouth | undefined, b: PavedMouth | undefined): boolean => a === b || (!!a && !!b && samePoints(a.start, b.start) && samePoints(a.end, b.end));
const samePoints = (a: readonly Point[], b: readonly Point[]): boolean => a.length === b.length && a.every((p, k) => p.x === b[k].x && p.y === b[k].y);
const mouthCache = new WeakMap<CityScene['streets'], ReadonlyMap<number, PavedMouth>>();
/** Where the paving of a street runs on to the next paved street (city/pavedMouths.ts). */
function streetMouths(scene: CityScene): ReadonlyMap<number, PavedMouth> {
  let held = mouthCache.get(scene.streets);
  if (!held) {
    const stone = (s: CityScene['streets'][number]): boolean => {
      if (CROSSINGS.has(s.role) || STRUCTURE_ROLES.has(s.role)) return false;
      const layout = scene.layouts[s.layout],
        bond = layoutStreetPavings(layout)?.[s.index]?.bond;
      return (!!bond && bond !== 'earth') || pavedRank(regionalStreetKind(s.role, s.rank) ?? streetRank(s.role, s.rank), layoutStreetPavements(layout)?.[s.index]);
    };
    mouthCache.set(scene.streets, (held = pavedMouths(scene.streets.map(s => ({ path: s.joined.path, width: s.width, stone: stone(s) })))));
  }
  return held;
}

type StreetJoin = { ring: readonly Point[]; loose: boolean };
const junctionCache = new WeakMap<CityScene['streets'], ReadonlyMap<number, readonly StreetJoin[]>>();

/** The street topology is shared with the Canvas ribbons. Only the pieces outside the instanced runs need triangles. */
function streetJunctions(scene: CityScene): ReadonlyMap<number, readonly StreetJoin[]> {
  const held = junctionCache.get(scene.streets);
  if (held) return held;
  const indices = scene.streets.flatMap((s, i) => (CROSSINGS.has(s.role) || ['mole', 'port-stairs', 'landing'].includes(s.role) ? [] : [i]));
  const styles = indices.map(i => {
    const s = scene.streets[i];
    return { path: s.joined.path, widths: s.joined.pathWidths, rank: s.rank, role: s.role };
  });
  const ends = (i: number) => {
    const s = scene.streets[indices[i]];
    return pavedRank(streetRank(s.role, s.rank), layoutStreetPavements(scene.layouts[s.layout])?.[s.index]) ? 'square' : s.role === 'lane' ? 'butt' : 'taper';
  };
  const joined = new Map<number, StreetJoin[]>();
  for (const piece of roadSurface(styles, { ends, tolerance: 0.24, junctionsOnly: true })) {
    const i = indices[piece.street];
    let row = joined.get(i);
    if (!row) joined.set(i, (row = []));
    row.push({ ring: piece.ring, loose: !!(piece.end || piece.bend) });
  }
  junctionCache.set(scene.streets, joined);
  return joined;
}
/** Chunks are immutable, in painter order. The flat buffer serves the first GPU upload: made on demand, never kept. */
export function orderedStrokes(parts: ArrayBuffer[], bytes = parts.reduce((n, p) => n + p.byteLength, 0)): CityGlStrokes {
  return {
    parts,
    count: bytes / (STROKE_STRIDE * 4),
    firstWithRank: new Array(16).fill(0),
    get data() {
      if (parts.length === 1) return parts[0];
      const out = new Uint8Array(bytes);
      let offset = 0;
      for (const p of parts) {
        out.set(new Uint8Array(p), offset);
        offset += p.byteLength;
      }
      return out.buffer;
    },
  };
}
/** Street instances remain in rank, culling-cell, then scene order. Reordering only moves the
 * retained records on the GPU; joined geometry is packed only for the changed features. */
export function buildStreetStrokes(scene: CityScene, origin: Point, surface = true, planPath = false, previous?: CityGlStrokes, changed?: ReadonlySet<number>): CityGlStrokes {
  const junctions = surface && !planPath ? streetJunctions(scene) : undefined;
  const mouths = surface && !planPath ? streetMouths(scene) : undefined;
  // A change to a minor arm can also change the pieces owned by its major arm, and a moved earth way the paving laid along it.
  if (junctions && changed && previous?.streets) {
    const affected = new Set(changed);
    for (let i = 0; i < scene.streets.length; i++) {
      const before = previous.streets[i]?.junctions,
        after = junctions.get(i);
      if (!sameMouth(previous.streets[i]?.mouth, mouths?.get(i))) affected.add(i);
      if (before === after) continue;
      if (
        before?.length !== after?.length ||
        before?.some((p, j) => {
          const q = after![j];
          return p.loose !== q.loose || p.ring.length !== q.ring.length || p.ring.some((at, k) => at.x !== q.ring[k].x || at.y !== q.ring[k].y);
        })
      )
        affected.add(i);
    }
    changed = affected;
  }
  const make = (i: number) => {
    const s = scene.streets[i],
      held = previous?.streets?.[i];
    const box: CityGlBox4 = [Infinity, Infinity, -Infinity, -Infinity],
      joins = junctions?.get(i) ?? [],
      mouth = mouths?.get(i),
      w = strokeWriter(Math.max(0, s.joined.stroke.length - 1) + (mouth ? mouth.start.length + mouth.end.length : 0) + joins.reduce((n, piece) => n + piece.ring.length - 2, 0));
    const include = (p: Point, reach: number): void => {
      box[0] = Math.min(box[0], p.x - reach);
      box[1] = Math.min(box[1], p.y - reach);
      box[2] = Math.max(box[2], p.x + reach);
      box[3] = Math.max(box[3], p.y + reach);
    };
    for (let k = 0; k < s.joined.stroke.length; k++) include(s.joined.stroke[k], Math.max(s.width, s.joined.widths[k] || 0));
    if (mouth) for (const p of [...mouth.start, ...mouth.end]) include(p, s.width);
    writeStreet(w, scene, i, origin, surface, planPath);
    const streetMeta = w.u[8] & ~(META.buttStart | META.buttEnd);
    for (const { ring, loose } of joins) {
      // Curb pieces can be concave. Use the same triangulator as the fill mesh.
      const coords: number[] = [];
      let cx = 0,
        cy = 0;
      for (const p of ring) {
        coords.push(p.x, p.y);
        cx += p.x;
        cy += p.y;
        include(p, 0);
      }
      const indices = ring.length === 3 ? [0, 1, 2] : earcut(coords);
      cx = cx / ring.length - origin.x;
      cy = cy / ring.length - origin.y;
      for (let k = 0; k < indices.length; k += 3) {
        const c = ring[indices[k + 2]];
        w.put(ring[indices[k]], ring[indices[k + 1]], origin, c.x - origin.x, c.y - origin.y, cx, i, streetMeta | META.join | (loose ? META.loose : 0), cy);
      }
    }
    // Only three non-crossing LOD groups are ever selected. Within each one, adjacent
    // streets share a spatial run regardless of which rank wins their intersections.
    const rank = Math.min(15, Math.max(0, s.rank));
    const lodRank = streetMeta & META.regional || rank <= 1 ? 1 : rank === 2 ? 2 : rank <= 9 ? 3 : 15;
    const bytes = w.n * STROKE_STRIDE * 4,
      prior = held && new Uint8Array(held.data),
      data = new Uint8Array(w.buffer, 0, bytes);
    return {
      data: prior?.length === bytes && data.every((v, k) => v === prior[k]) ? held!.data : bytes === w.buffer.byteLength ? w.buffer : w.buffer.slice(0, bytes),
      rank: CROSSINGS.has(s.role) ? -1 : planPath ? rank : lodRank,
      box,
      cell: cellKey(box, 256),
      bedMask: streetMeta & META.ground ? 1 << (streetMeta >>> 20) : 0,
      junctions: junctions?.get(i),
      mouth,
    };
  };
  const records = previous?.streets && changed ? previous.streets.slice(0, scene.streets.length) : scene.streets.map((_, i) => make(i));
  if (previous?.streets && changed) for (const i of changed) records[i] = make(i);
  const bedMask = records.reduce((mask, record) => mask | record.bedMask, 0);
  if (
    previous?.streetSlots &&
    previous.parts &&
    previous.chunks &&
    previous.streets?.length === records.length &&
    changed &&
    [...changed].every(i => {
      const p = previous.streets![i],
        q = records[i];
      return p.rank === q.rank && p.cell === q.cell && p.data.byteLength === q.data.byteLength;
    })
  ) {
    const parts = previous.parts.slice(),
      chunks = previous.chunks.slice(),
      dirtyChunks = new Set<number>();
    for (const i of changed) {
      const slot = previous.streetSlots[i],
        r = records[i];
      parts[slot.part] = r.data;
      if (slot.chunk >= 0 && r.box.some((v, j) => v !== previous.streets![i].box[j])) dirtyChunks.add(slot.chunk);
    }
    if (dirtyChunks.size) {
      for (const i of dirtyChunks) chunks[i] = { ...chunks[i], box: [Infinity, Infinity, -Infinity, -Infinity] };
      for (const [i, slot] of previous.streetSlots.entries()) if (dirtyChunks.has(slot.chunk)) grow4(chunks[slot.chunk].box, records[i].box);
    }
    const strokes = orderedStrokes(parts, previous.count * STROKE_STRIDE * 4);
    strokes.bedMask = bedMask;
    strokes.streets = records;
    strokes.changedStreetGeometry = changed;
    strokes.chunks = chunks;
    strokes.streetSlots = previous.streetSlots;
    strokes.firstWithRank = previous.firstWithRank;
    strokes.crossingStart = previous.crossingStart;
    return strokes;
  }
  // A rank, cell or length changed. Rebuild the ordered offsets, retaining the other packed records.
  const order = records.map((_, i) => i).sort((a, b) => records[b].rank - records[a].rank || records[a].cell - records[b].cell);
  const strokes = orderedStrokes(order.map(i => records[i].data)),
    chunks: NonNullable<CityGlStrokes['chunks']> = [],
    slots: NonNullable<CityGlStrokes['streetSlots']> = new Array(records.length),
    firstWithRank = new Array<number>(16).fill(-1);
  let n = 0,
    last: (typeof records)[number] | undefined,
    crossing = strokes.count;
  for (const [part, i] of order.entries()) {
    const r = records[i];
    slots[i] = { part, offset: n * STROKE_STRIDE * 4, chunk: -1 };
    for (let rank = Math.max(0, r.rank); rank < 16; rank++) if (firstWithRank[rank] < 0) firstWithRank[rank] = n;
    const count = r.data.byteLength / (STROKE_STRIDE * 4);
    if (!count) continue;
    if (r.rank === -1 && crossing === strokes.count) crossing = n;
    if (!last || last.rank !== r.rank || last.cell !== r.cell) chunks.push({ box: [Infinity, Infinity, -Infinity, -Infinity], first: n, count: 0 });
    slots[i].chunk = chunks.length - 1;
    const chunk = chunks[chunks.length - 1];
    grow4(chunk.box, r.box);
    chunk.count += count;
    n += count;
    last = r;
  }
  for (let i = 0; i < 16; i++) if (firstWithRank[i] < 0) firstWithRank[i] = n;
  strokes.streetSlots = slots;
  strokes.streets = records;
  strokes.crossingStart = crossing;
  strokes.bedMask = bedMask;
  strokes.firstWithRank = firstWithRank;
  strokes.chunks = chunks;
  return strokes;
}
/** Readable gardens (readableGardens.ts townGardens), chunk by chunk as the Canvas town strokes them: the paths
 * (feature 0), then the beds (feature 1), butt-ended strokes of their width in metres; one stroke chunk per garden chunk. */
export function buildGardenStrokes(scene: Pick<CityScene, 'parcels'>, origin: Point): CityGlStrokes {
  const gardens = townGardens(scene.parcels),
    chunks: NonNullable<CityGlStrokes['chunks']> = [];
  const w = strokeWriter(gardens.reduce((n, g) => n + g.paths.reduce((k, p) => k + p.length - 1, 0) + g.beds.length, 0));
  for (const g of gardens) {
    const first = w.n;
    for (const p of g.paths) putPolyline(w, p, origin, GARDEN_PATH_WIDTH, 0, 0, 0, true);
    for (const b of g.beds) putPolyline(w, b, origin, GARDEN_BED_WIDTH, 0, 1, 0, true);
    chunks.push({ box: g.box, first, count: w.n - first });
  }
  return { data: w.buffer.slice(0, w.n * STROKE_STRIDE * 4), count: w.n, chunks, firstWithRank: new Array(16).fill(0) };
}
/** Towers of stone walls (gate towers first): x, y relative to the origin. */
export function buildTowers(scene: CityScene, origin: Point): Float32Array {
  const out: number[] = [];
  for (const wall of scene.walls) if (wall.kind !== 'palisade') for (const t of [...wall.gateTowers, ...wall.towers]) out.push(t.x - origin.x, t.y - origin.y);
  return new Float32Array(out);
}

/** Ranges [start, count] of the chunks overlapping a view box, consecutive ones merged;
 * `pad` widens the chunk boxes (strokes with a minimum pixel width), ranges are clipped
 * to start at `from` (level-of-detail suffix of the street instances). */
export function visibleRanges<T extends { box: CityGlBox4 }>(chunks: readonly T[], view: { minX: number; minY: number; maxX: number; maxY: number }, range: (c: T) => CityGlRange, pad = 0, from = 0): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const c of chunks) {
    const b = c.box,
      r = range(c),
      end = r.start + r.count;
    if (!r.count || end <= from) continue;
    if (b[0] - pad > view.maxX || b[2] + pad < view.minX || b[1] - pad > view.maxY || b[3] + pad < view.minY) continue;
    const start = Math.max(from, r.start),
      last = out[out.length - 1];
    if (last && last[0] + last[1] === start) last[1] = end - last[0];
    else out.push([start, end - start]);
  }
  return out;
}

interface FillRanges {
  bounds: CityGlBox4;
  triangles: number[];
  lines: number[];
}
const fillRanges = new WeakMap<readonly CityGlChunk[], FillRanges>();

/** Append a visible index range to a reused flat list of [start, count] pairs. */
function appendFillRange(out: number[], at: number, range: CityGlRange): number {
  if (!range.count) return at;
  if (at && out[at - 2] + out[at - 1] === range.start) {
    out[at - 1] += range.count;
    return at;
  }
  out[at] = range.start;
  out[at + 1] = range.count;
  return at + 2;
}

/** Town meshes are immutable. Fills, outlines, hatching and repeated shadow passes share one chunk scan per view.
 * The returned arrays belong to this mesh and are reused for its next view. */
export function visibleFillRanges(chunks: readonly CityGlChunk[], view: { minX: number; minY: number; maxX: number; maxY: number }): FillRanges {
  let ranges = fillRanges.get(chunks);
  if (!ranges) {
    ranges = { bounds: [NaN, NaN, NaN, NaN], triangles: [], lines: [] };
    fillRanges.set(chunks, ranges);
  }
  const { bounds, triangles, lines } = ranges;
  if (bounds[0] === view.minX && bounds[1] === view.minY && bounds[2] === view.maxX && bounds[3] === view.maxY) return ranges;
  bounds[0] = view.minX;
  bounds[1] = view.minY;
  bounds[2] = view.maxX;
  bounds[3] = view.maxY;
  let triEnd = 0,
    lineEnd = 0;
  for (const chunk of chunks) {
    const b = chunk.box;
    if (b[0] > view.maxX || b[2] < view.minX || b[1] > view.maxY || b[3] < view.minY) continue;
    triEnd = appendFillRange(triangles, triEnd, chunk.triangles);
    lineEnd = appendFillRange(lines, lineEnd, chunk.lines);
  }
  triangles.length = triEnd;
  lines.length = lineEnd;
  return ranges;
}
