import type { MaterialSlots, Point, Surface } from '../../../rust/bridge/housesContract';
import type { ArchitectureVolume, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import type { HouseMaterial } from '../../../rust/bridge/housesContract';
import type { NativeBuildingProjection } from '../ui/urbanBuildingProjection';
import { retainBuildingFeature, type BuildingFeatureLod } from './urbanBuildingFeatureLod';
import { earcut } from './cityGlEarcut';
import type { RoofMesh } from './city3d/types';
import { overviewRoof } from './city3d/packedRoof';
import { boundaryOf, emitBoundary } from './craftedBoundaries';
import { craftedYurt } from './craftedYurt';
import { craftedArchitecture } from './craftedArchitecture';
import { craftedRoofMesh, fungalRoofMesh } from './craftedRoofMesh';
import { craftedMageCity } from './craftedMageCity';
import { architectureUse } from './siteArchitecture';
import { siteCrown } from './siteCrown';
import { ruralSiteDetails } from './ruralSiteDetail';
import { detailedHouseFront } from './houseFronts';
import { houseRelief, typedHouse, type Closeness } from './houseTypeFront';
import type { Trim } from './houseTypeWall';
import { craftedRoofRoom } from './craftedRoofRoom';
import { settledRoof } from './houseTypeRoof';
import { RUBBLE } from './houseFrontTimber';
import { craftedIndianMassing } from './craftedIndianMassing';
import { compactRoofFittings } from './craftedRoofFitting';
import { splitRoofOutline } from './roofOutline';
import { emitRuin, type Ruin, type RuinDetail } from './city3d/ruin';
import { shapeMesh } from './shapes/plan';
import type { ShapePlan } from './shapes/planRecord';

export type BuildingVector = [number, number, number];
export type BuildingVector2 = [number, number];
export interface OverviewVolume extends ArchitectureVolume {
  ruin?: Ruin;
  /** Its whole solid is built from this plan, at the detail asked for, in place of walls and roof. */
  shapePlan?: ShapePlan;
  /** Its doors, windows and hearths are supplied by an editable floor plan. */
  planned?: boolean;
  /** Optional hand-distance hardware, only requested in the workshop. */
  premiumJoinery?: boolean;
  /** A contributed exterior replaces the display walls and roof. Levels still describe the original solid body. */
  authoredExterior?: { model: string; near: [number, number]; overview: [number, number]; materials: MaterialSlots };
  /** Original preview footprint when a single parcel contains several working buildings. */
  ruralPiece?: number;
  /** Source tree and platform sites for the crafted dwelling. */
  displayTree?: import('./cityTrees').TreeDwelling;
  /** Raised deck height above its source seat, for stairs and ladders. */
  stiltHeight_m?: number;
  /** The primary fruiting body, distinct from domed side cells. */
  fruiting?: true;
  /** The massing roof shape, including profiles sharing the same native family (a barrel and a gable). */
  displayRoofForm?: import('./cityMassing').MassingRoof;
  /** A documented timber house: its frame is bare from the sill up, its posts `studs` m apart. The gables on a street (`fronts`, their way out) have their own drawing. */
  /** The same timber house from afar: whether it stands on a stone footing, and the finish of its walls on the street. */
  farWalls?: { footing: boolean; street?: string; fronts: [number, number][] };
  bareFrame?: { studs: number; fronts: [number, number][]; /** How far its timbers stand out of the infill, as bodies (m); flat boards when absent. */ proud?: number };
  /** Main roof pans and gables to draw in place of the overview cap. */
  overview_roof_faces?: [number, number];
  /** Standing details that remain visible at the overview scale, such as sails. */
  overview_faces?: [number, number];
}
/** One mesh serves Low and High, as for ruins. */
const SHAPE_DETAIL = ['minimal', 'v2', 'crafted', 'ultra'] as const;
const FACE_TRIANGLES = new WeakMap<object, number[]>();
/** Whether the four corners turn the same way, seen along the face's normal. */
function convexQuad(mesh: RoofMesh, [i, j, k, l]: readonly number[], [nx, ny, nz]: readonly number[]): boolean {
  const a = mesh.vertices[i],
    b = mesh.vertices[j],
    c = mesh.vertices[k],
    d = mesh.vertices[l];
  if (!a || !b || !c || !d) return false;
  const turn = (p: typeof a, q: typeof a, r: typeof a): number => {
    const ux = q.x - p.x,
      uy = q.y - p.y,
      uz = q.z - p.z,
      vx = r.x - q.x,
      vy = r.y - q.y,
      vz = r.z - q.z;
    return (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
  };
  const s = turn(a, b, c);
  return s > 0 ? turn(b, c, d) > 0 && turn(c, d, a) > 0 && turn(d, a, b) > 0 : s < 0 && turn(b, c, d) < 0 && turn(c, d, a) < 0 && turn(d, a, b) < 0;
}
/** Native roof pans can be concave. Triangulate in their own plane so a fan
 * cannot cover a neighbouring pan or courtyard when the near LOD appears. */
function faceTriangles(mesh: RoofMesh, face: RoofMesh['faces'][number]): number[] {
  const indices = face.vertices;
  if (indices.length === 3) return indices;
  // Nearly every face of a house is a convex quad: two triangles, without clipping ears nor keeping anything.
  if (indices.length === 4 && convexQuad(mesh, indices, face.normal)) return [indices[0], indices[1], indices[2], indices[0], indices[2], indices[3]];
  const cached = FACE_TRIANGLES.get(face);
  if (cached) return cached;
  if (indices.some(i => !mesh.vertices[i])) return [];
  const n = face.normal.map(Math.abs),
    drop = n.indexOf(Math.max(...n));
  const coords = indices.flatMap(i => {
    const p = mesh.vertices[i];
    return drop === 0 ? [p.y, p.z] : drop === 1 ? [p.x, p.z] : [p.x, p.y];
  });
  const triangles = earcut(coords).map(i => indices[i]);
  FACE_TRIANGLES.set(face, triangles);
  return triangles;
}

const chartAt = (face: RoofMesh['faces'][number], corners: readonly number[]): BuildingTriangle['chart'] =>
  corners.map(k => {
    const i = 2 * face.vertices.indexOf(k);
    return [face.chart![i], face.chart![i + 1]];
  }) as BuildingTriangle['chart'];

function emitRoofFaces(mesh: RoofMesh, materials: MaterialSlots, emit: (triangle: BuildingTriangle) => void, start = 0, end = mesh.faces.length, exterior = false): void {
  for (let f = start; f < end && f < mesh.faces.length; f++) {
    const face = mesh.faces[f],
      { hiddenEdge, lines } = face;
    if (lines) {
      // Composed fragments are convex. Keep every outline split in the
      // triangulation so the per-side ink can end inside a collinear edge.
      const { points, omitOutline } = splitRoofOutline(
        face.vertices.map(i => mesh.vertices[i]),
        lines,
        (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }),
      );
      const centre = points.reduce<BuildingVector>((c, p) => [c[0] + p.x / points.length, c[1] + p.y / points.length, c[2] + p.z / points.length], [0, 0, 0]);
      let omit = 0;
      for (let i = 0; i < points.length; i++) {
        const a = points[i],
          b = points[(i + 1) % points.length],
          hidden = omitOutline[omit] === i;
        if (hidden) omit++;
        if (a.x === b.x && a.y === b.y) continue;
        const triangle: BuildingTriangle = { points: [centre, [a.x, a.y, a.z], [b.x, b.y, b.z]], normal: face.normal, materials, material: face.material, surface: exterior && face.kind === 'gable' ? 'wall' : 'roof', roofInk: hidden ? 0 : 1 };
        if (face.entrance) triangle.entrance = true;
        emit(triangle);
      }
      continue;
    }
    const triangles = faceTriangles(mesh, face);
    for (let i = 0; i + 2 < triangles.length; i += 3) {
      const a = mesh.vertices[triangles[i]],
        b = mesh.vertices[triangles[i + 1]],
        c = mesh.vertices[triangles[i + 2]];
      if (!a || !b || !c) continue;
      const triangle: BuildingTriangle = {
        points: [
          [a.x, a.y, a.z],
          [b.x, b.y, b.z],
          [c.x, c.y, c.z],
        ],
        normal: face.normal,
        materials,
        material: face.material,
        surface: exterior && face.kind === 'gable' ? 'wall' : 'roof',
      };
      if ((face as { entrance?: true }).entrance) triangle.entrance = true;
      if ((face as { sheet?: true }).sheet) triangle.sheet = true;
      if (face.chart) triangle.chart = chartAt(face, triangles.slice(i, i + 3));
      if (hiddenEdge !== undefined) triangle.hiddenEdge = hiddenEdge;
      emit(triangle);
    }
  }
}
/** `yard`: a lot boundary, its own class: the building colours never reach it. `ground`: the ground under each point, when the
 * mesh does not stand on one level. `lateral`: the side of the line each point of a strip lies on (unit plan vectors): the
 * tilted map's shader widens the strip along it as it gets thin on screen; its face is level when `normal` points up. */
export interface BuildingTriangle {
  points: [BuildingVector, BuildingVector, BuildingVector];
  normal: BuildingVector;
  surface: 'wall' | 'roof' | 'yard';
  materials: MaterialSlots;
  material?: string;
  entrance?: true;
  /** The plain glass of a shop: its bars are bodies, and no drawn window lies on it. */
  sheet?: true;
  /** Side from this vertex to the next, internal to a roof pan. */
  hiddenEdge?: number;
  /** Architectural roof ink, on the three sides opposite vertices 0 through 2. */
  roofInk?: number;
  ground?: [number, number, number];
  /** Ground of the body this face belongs to, when it stands lower than its house: the body keeps its shape on it. */
  seat?: number;
  lateral?: [Point, Point, Point];
  /** Place of each point on a boundary wall, in metres of the house drawings (boundaryWalls.ts). */
  chart?: [BuildingVector2, BuildingVector2, BuildingVector2];
}
/** Display works can retain separate solid prisms, so gate lintels do not fill their passages. */
export interface BuildingWalkSolid {
  footprint: Surface;
  z_min_m: number;
  z_max_m: number;
}
/** A cartographic projection is never a PlacedBuilding or a realization input. */
export type Building3dVisual = (PlacedBuilding | NativeBuildingProjection) & { walkSolids?: readonly BuildingWalkSolid[] };
export interface Building3dScene {
  grove?: import('./city3d/groveInstances').GroveInstances;
  buildings: readonly Building3dVisual[];
  materials?: HouseMaterial[];
  /** Accepted source records for terrain/forest exclusion, independent of
   * purely visual exterior overlays. Omitted when the source supplies no exterior overlays. */
  occupationBuildings?: readonly Building3dVisual[];
}
/** A projection whose walls start below its ground, at the bottom of the footing of the building it stands for. */
export interface FootedProjection {
  base_z_m?: number;
}
export function isBuildingProjection(building: Building3dVisual): building is NativeBuildingProjection {
  return 'projection' in building && building.projection === 'native-building-visual-1';
}
export function building3dHeight(building: Building3dVisual): number {
  if (isBuildingProjection(building)) return building.height_m;
  return building.cartographic?.height_m ?? building.volumes.reduce((height, v) => Math.max(height, v.z_m + v.wall_height_m + v.roof_height_m - building.ground_z_m), 0);
}
/** A point of a lot boundary: `mx, my` is its left offset (mitred on the vertices), `s` its arc length, `g` the ground under it. */
export interface YardStation {
  x: number;
  y: number;
  mx: number;
  my: number;
  s: number;
  g: number;
}
/** A run of lot boundary for the ribbon levels: its line, height above the ground, real half width and two materials. */
export interface YardLine {
  stations: YardStation[];
  closed: boolean;
  height: number;
  half: number;
  side: string;
  top: string;
}
/** What a lot boundary batch adds to its near mesh (the volume's `roof_mesh`): the ground of each mesh vertex and the ribbons. */
export interface YardMesh {
  ground: number[];
  lines: YardLine[];
  sheetFaces?: [number, number][];
}
/** Levels of a lot boundary: 0 the full mesh; then a plain ribbon. Pixels per metre below which each level starts, and the
 * ribbon's smallest half width there, which keeps the fence on screen once a post or a sheet is well under a pixel. */
const YARD_LEVELS = [
  { pixels: Infinity, half: 0 },
  { pixels: 3.3, half: 0.16 },
  { pixels: 0.8, half: 0.5 },
];
export function yardLod(pixels: number, previous = 0): number {
  let lod = 0;
  for (let i = 1; i < YARD_LEVELS.length; i++) if (pixels < YARD_LEVELS[i].pixels * (i <= previous ? 1.15 : 1)) lod = i;
  return lod;
}
export const isYardMesh = (building: Building3dVisual): boolean => 'yard' in building;
/** Quads of the ribbon: both sides and the top per stretch, caps at the free ends. */
function yardRibbon(line: YardLine, lod: number, materials: MaterialSlots, emit: (triangle: BuildingTriangle) => void): void {
  const half = Math.max(line.half, YARD_LEVELS[lod].half),
    S = line.stations;
  const quad = (a: BuildingVector, b: BuildingVector, c: BuildingVector, d: BuildingVector, ga: number, gb: number, normal: BuildingVector, material: string): void => {
    emit({ points: [a, b, c], normal, materials, material, surface: 'yard', ground: [ga, gb, gb] });
    emit({ points: [a, c, d], normal, materials, material, surface: 'yard', ground: [ga, gb, ga] });
  };
  const side = (p: YardStation, q: YardStation, o: number, normal: BuildingVector, material: string): void => {
    const px = p.x + p.mx * o,
      py = p.y + p.my * o,
      qx = q.x + q.mx * o,
      qy = q.y + q.my * o;
    quad([px, py, p.g - 0.15], [qx, qy, q.g - 0.15], [qx, qy, q.g + line.height], [px, py, p.g + line.height], p.g, q.g, normal, material);
  };
  for (let j = 1; j < S.length; j++) {
    const p = S[j - 1],
      q = S[j],
      l = Math.hypot(q.x - p.x, q.y - p.y) || 1,
      nx = -(q.y - p.y) / l,
      ny = (q.x - p.x) / l;
    side(p, q, half, [nx, ny, 0], line.side);
    side(p, q, -half, [-nx, -ny, 0], line.side);
    const z0 = p.g + line.height,
      z1 = q.g + line.height;
    quad([p.x + p.mx * half, p.y + p.my * half, z0], [q.x + q.mx * half, q.y + q.my * half, z1], [q.x - q.mx * half, q.y - q.my * half, z1], [p.x - p.mx * half, p.y - p.my * half, z0], p.g, q.g, [0, 0, 1], line.top);
  }
  if (!line.closed)
    for (const [p, sign] of [
      [S[0], -1],
      [S[S.length - 1], 1],
    ] as const) {
      const a: BuildingVector = [p.x + p.mx * half, p.y + p.my * half, p.g - 0.15],
        b: BuildingVector = [p.x - p.mx * half, p.y - p.my * half, p.g - 0.15];
      quad(a, b, [b[0], b[1], p.g + line.height], [a[0], a[1], p.g + line.height], p.g, p.g, [sign * p.my, -sign * p.mx, 0], line.side);
    }
}
/** A lot boundary as a strip at its real width: its top, and both sides while they span a pixel (`sides`). The tilted map
 * draws it past the near mesh at every distance (its shader keeps it about a pixel wide, then sinks it into the ground),
 * so a boundary never jumps from one width to another. */
function yardStrip(line: YardLine, sides: boolean, materials: MaterialSlots, emit: (triangle: BuildingTriangle) => void): void {
  const { half, height, stations } = line;
  const edge = (s: YardStation, sign: number): { at: (z: number) => BuildingVector; side: Point; g: number } => {
    const l = Math.hypot(s.mx, s.my) || 1;
    return { at: z => [s.x + sign * s.mx * half, s.y + sign * s.my * half, s.g + z], side: { x: (sign * s.mx) / l, y: (sign * s.my) / l }, g: s.g };
  };
  type Edge = ReturnType<typeof edge>;
  const quad = (corners: readonly [Edge, number][], normal: BuildingVector, material: string): void => {
    for (const [i, j, k] of [
      [0, 1, 2],
      [0, 2, 3],
    ]) {
      const [a, b, c] = [corners[i], corners[j], corners[k]];
      emit({ points: [a[0].at(a[1]), b[0].at(b[1]), c[0].at(c[1])], normal, materials, material, surface: 'yard', ground: [a[0].g, b[0].g, c[0].g], lateral: [a[0].side, b[0].side, c[0].side] });
    }
  };
  for (let j = 1; j < stations.length; j++) {
    const p = stations[j - 1],
      q = stations[j],
      pairs = [1, -1].map(sign => [edge(p, sign), edge(q, sign)] as const),
      [[pl, ql], [pr, qr]] = pairs;
    quad(
      [
        [pl, height],
        [ql, height],
        [qr, height],
        [pr, height],
      ],
      [0, 0, 1],
      line.top,
    );
    if (!sides) continue;
    for (const [a, b] of pairs)
      quad(
        [
          [a, -0.15],
          [b, -0.15],
          [b, height],
          [a, height],
        ],
        [a.side.x, a.side.y, 0],
        line.side,
      );
  }
}
/** A display volume seated below its building's ground (for example, a barn downhill of its house) names its own
 * ground: under the relief exaggeration its walls keep their height above that ground, not above the building's. */
export type SeatedVolume = PlacedBuilding['volumes'][number] & { ground_m?: number };
/** `role` of a small decorative display volume drawn in the detailed mesh, left out of the overview. */
export const MINOR_VOLUME_ROLE = 'minor';
const PROXY_MATERIALS: MaterialSlots = { frame: '', infill: '', coating: '', cladding: '', base: '', roof_frame: '' };

type SurfaceTriangle = [Point, Point, Point];
type SurfaceEdge = { a: Point; b: Point; x: number };
type SweepEdge = SurfaceEdge & { min: number; max: number; ordinal: number };

function surfaceEdgeX(a: Point, b: Point, y: number): number {
  return a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
}

function emitSurfaceBand(edges: SurfaceEdge[], low: number, high: number, triangles: SurfaceTriangle[]): void {
  const at = (edge: SurfaceEdge, y: number): Point => ({ x: surfaceEdgeX(edge.a, edge.b, y), y });
  for (let i = 0; i + 1 < edges.length; i += 2) {
    const a = at(edges[i], low),
      b = at(edges[i + 1], low),
      c = at(edges[i + 1], high),
      d = at(edges[i], high);
    if (b.x - a.x > 1e-9) triangles.push([a, b, c]);
    if (c.x - d.x > 1e-9) triangles.push([a, c, d]);
  }
}

function directSurfaceBands(rings: Point[][], ys: number[], triangles: SurfaceTriangle[]): void {
  for (let j = 1; j < ys.length; j++) {
    const low = ys[j - 1],
      high = ys[j],
      middle = (low + high) / 2;
    const edges: SurfaceEdge[] = [];
    for (const ring of rings)
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i],
          b = ring[(i + 1) % ring.length];
        if (middle > Math.min(a.y, b.y) && middle < Math.max(a.y, b.y)) edges.push({ a, b, x: surfaceEdgeX(a, b, middle) });
      }
    edges.sort((a, b) => a.x - b.x);
    emitSurfaceBand(edges, low, high, triangles);
  }
}

function sweepSurfaceEdges(rings: Point[][]): SweepEdge[] | undefined {
  const edges: SweepEdge[] = [];
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) return undefined;
      if (a.y === b.y) continue;
      edges.push({ a, b, min: Math.min(a.y, b.y), max: Math.max(a.y, b.y), x: 0, ordinal: edges.length });
    }
  return edges.sort((a, b) => a.min - b.min);
}

function sweepSurfaceBands(edges: SweepEdge[], ys: number[], triangles: SurfaceTriangle[]): void {
  const active: SweepEdge[] = [];
  const crossings: SweepEdge[] = [];
  let next = 0;
  for (let j = 1; j < ys.length; j++) {
    const low = ys[j - 1],
      high = ys[j],
      middle = (low + high) / 2;
    // Every endpoint is a band boundary. Each edge enters once, at min,
    // and is discarded when the sweep reaches max.
    while (next < edges.length && edges[next].min <= low) active.push(edges[next++]);
    crossings.length = 0;
    let remaining = 0;
    let finite = true;
    for (const edge of active) {
      if (edge.max <= low) continue;
      active[remaining++] = edge;
      // The computed midpoint can round to an endpoint or overflow.
      if (middle > edge.min && middle < edge.max) {
        edge.x = surfaceEdgeX(edge.a, edge.b, middle);
        if (!Number.isFinite(edge.x)) finite = false;
        crossings.push(edge);
      }
    }
    active.length = remaining;
    if (finite) {
      crossings.sort((a, b) => a.x - b.x || a.ordinal - b.ordinal);
    } else {
      // A subtraction involving a nonfinite x can return NaN. Give the
      // historical stable sort the same input sequence in that case.
      crossings.sort((a, b) => a.ordinal - b.ordinal);
      crossings.sort((a, b) => a.x - b.x);
    }
    emitSurfaceBand(crossings, low, high, triangles);
  }
}

/** Exact even-odd horizontal trapezoids, split only at boundary vertices. This
 * display triangulation retains holes and changes no native boundary. */
export function surfaceTriangles(surface: Surface): SurfaceTriangle[] {
  const triangles: SurfaceTriangle[] = [];
  for (const shape of surface) {
    const rings = [shape.outer, ...shape.holes];
    const ys = [...new Set(rings.flatMap(r => r.map(p => p.y)))].sort((a, b) => a - b);
    // Keep the direct traversal for shapes with few bands or boundary edges.
    const edges = ys.length > 8 && rings.reduce((count, ring) => count + ring.length, 0) > 32 ? sweepSurfaceEdges(rings) : undefined;
    if (edges) sweepSurfaceBands(edges, ys, triangles);
    else directSurfaceBands(rings, ys, triangles);
  }
  return triangles;
}

/** One display mesh iterator shared by GPU preparation and picking. All z are
 * absolute physical metres; roof faces are copied from native geometry. `yardStrips`: the coarse levels of a lot
 * boundary are strips (the tilted map) instead of ribbons of a fixed width per level. */
export function eachBuildingTriangle(
  building: Building3dVisual,
  emit: (triangle: BuildingTriangle) => void,
  overview = false,
  featureLod?: BuildingFeatureLod,
  yardLevel = overview ? 1 : 0,
  yardStrips = false,
  crafted = false,
  roofFittings = false,
  ruinDetail: RuinDetail = overview ? 0 : crafted ? 2 : 1,
  /** What Extra (1) and Ultra (2) add to the houses next to the camera. */
  trimmed: Trim = 0,
): void {
  const boundary = crafted && !overview && !isBuildingProjection(building) ? boundaryOf(building) : undefined;
  if (isYardMesh(building)) {
    const {
      yard,
      volumes: [{ roof_mesh: mesh, materials }],
    } = building as PlacedBuilding & { yard: YardMesh };
    if (yardLevel > 0) {
      for (const line of yard.lines) {
        if (yardStrips) yardStrip(line, yardLevel === 1, materials, emit);
        else yardRibbon(line, yardLevel, materials, emit);
      }
      return;
    }
    if (boundary) emitBoundary(building as PlacedBuilding, boundary, emit);
    const skip = boundary ? yard.sheetFaces : undefined;
    let range = 0;
    for (let fi = 0; fi < mesh.faces.length; fi++) {
      while (skip && range < skip.length && fi >= skip[range][1]) range++;
      if (skip && range < skip.length && fi >= skip[range][0]) continue;
      const face: RoofMesh['faces'][number] = mesh.faces[fi];
      for (let i = 1; i + 1 < face.vertices.length; i++) {
        const v = [face.vertices[0], face.vertices[i], face.vertices[i + 1]];
        const triangle: BuildingTriangle = {
          points: v.map(k => [mesh.vertices[k].x, mesh.vertices[k].y, mesh.vertices[k].z]) as BuildingTriangle['points'],
          normal: face.normal,
          materials,
          material: face.material,
          surface: 'yard',
          ground: v.map(k => yard.ground[k]) as [number, number, number],
        };
        if (face.chart) triangle.chart = chartAt(face, v);
        emit(triangle);
      }
    }
    return;
  }
  if (boundary) {
    emitBoundary(building as PlacedBuilding, boundary, emit);
    if (boundary.replace) return;
    // These volumes already carry their curtain or gate mesh.
    crafted = false;
  }
  // `out` is `emit`, or for a seated volume `emit` with the volume's own ground.
  let out = emit;
  const extrude = (surface: Surface, z: number, height: number, materials: MaterialSlots, cap: boolean, plainMaterial?: string, far?: OverviewVolume['farWalls']): void => {
    if (height <= 1e-8) return;
    for (const shape of surface)
      for (const [ri, ring] of [shape.outer, ...shape.holes].entries()) {
        let area = 0;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i],
            b = ring[(i + 1) % ring.length];
          area += a.x * b.y - b.x * a.y;
        }
        const sign = (area >= 0 ? 1 : -1) * (ri === 0 ? 1 : -1);
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i],
            b = ring[(i + 1) % ring.length],
            dx = b.x - a.x,
            dy = b.y - a.y,
            length = Math.hypot(dx, dy);
          if (length < 1e-8) continue;
          const normal: BuildingVector = [(sign * dy) / length, (-sign * dx) / length, 0],
            material = far?.fronts.some(([x, y]) => x * normal[0] + y * normal[1] > 0.985) ? far.street : plainMaterial;
          out({
            points: [
              [a.x, a.y, z],
              [b.x, b.y, z],
              [b.x, b.y, z + height],
            ],
            normal,
            materials,
            material,
            surface: 'wall',
          });
          out({
            points: [
              [a.x, a.y, z],
              [b.x, b.y, z + height],
              [a.x, a.y, z + height],
            ],
            normal,
            materials,
            material,
            surface: 'wall',
          });
        }
      }
    if (cap) for (const triangle of surfaceTriangles(surface)) out({ points: triangle.map(p => [p.x, p.y, z + height]) as BuildingTriangle['points'], normal: [0, 0, 1], materials, material: plainMaterial, surface: 'wall' });
  };
  if (isBuildingProjection(building)) {
    // Display-only height extrusion and horizontal roof-outline cap. These are
    // explicitly cartographic proxies, never fabricated native walls, volumes,
    // foundations, gables or source draws. Picking uses these same triangles.
    const height = building.height_m,
      materials = building.materials ?? PROXY_MATERIALS,
      base = Math.min(building.ground_z_m, (building as FootedProjection).base_z_m ?? Infinity);
    extrude(building.footprint, base, building.ground_z_m + height - base, materials, false);
    for (const triangle of surfaceTriangles(building.roof_footprint)) emit({ points: triangle.map(p => [p.x, p.y, building.ground_z_m + height]) as BuildingTriangle['points'], normal: [0, 0, 1], materials, material: materials.cladding, surface: 'roof' });
    return;
  }
  const ruined = building.volumes.length > 0 && building.volumes.every((v: OverviewVolume) => v.ruin);
  if (ruined) crafted = false;
  if (crafted && building.culture?.culture === 'wizard-city') building = craftedMageCity(building);
  if (!overview) building = typedHouse(building, crafted ? ((1 + trimmed) as Closeness) : 0);
  const relief = crafted && !overview ? houseRelief(building, trimmed) : null;
  const works = crafted && !overview ? ruralSiteDetails(building) : undefined;
  // A building drawn from its own plan has its entrance, its awnings and its crown in it.
  const shaped = building.volumes.some((v: OverviewVolume) => v.shapePlan);
  const front = crafted && !overview && !relief && !shaped ? detailedHouseFront(building) : null;
  const use = crafted && !overview ? architectureUse(building) : undefined;
  const crown = crafted && !overview && !shaped ? siteCrown(building) : undefined;
  const roofRoom = crafted && !overview && !relief && !building.volumes.some((v: OverviewVolume) => v.planned) ? craftedRoofRoom(building) : null;
  for (const straight of building.volumes as OverviewVolume[]) {
    const volume = crafted && !overview ? settledRoof(straight) : straight;
    // Chimneys, dormers and porches are far below a pixel where the overview is shown.
    if (overview && volume.role === MINOR_VOLUME_ROLE) continue;
    const seat = (volume as SeatedVolume).ground_m;
    out =
      seat === undefined
        ? emit
        : t => {
            t.seat = seat;
            emit(t);
          };
    if (volume.ruin) {
      emitRuin(volume, volume.ruin, out, ruinDetail);
      continue;
    }
    const rural = works?.get(volume);
    if (rural) {
      if (rural.volume === volume) emitRoofFaces(rural.mesh, volume.materials, out);
      if (rural.replace) continue;
    }
    const foundation = volume.foundation;
    // A footing right under its walls needs no top: its edge would show as a line around the house.
    if (foundation)
      extrude(foundation.footprint, foundation.z_min_m, foundation.z_max_m - foundation.z_min_m, volume.materials, volume.envelope === 'open' || foundation.footprint[0] !== volume.levels[0]?.footprint[0], volume.bareFrame || volume.farWalls?.footing ? RUBBLE : undefined);
    if (volume.shapePlan) {
      emitRoofFaces(shapeMesh(volume.shapePlan, volume.materials, volume.z_m, SHAPE_DETAIL[ruinDetail]), volume.materials, out, 0, Infinity, true);
      continue;
    }
    if (volume.authoredExterior) {
      emitRoofFaces(volume.roof_mesh, volume.authoredExterior.materials, out, ...(overview ? volume.authoredExterior.overview : volume.authoredExterior.near), true);
      continue;
    }
    if (volume.envelope !== 'open') for (const level of volume.levels) extrude(level.footprint, level.z_m, level.height_m, level.materials ?? volume.materials, false, undefined, volume.farWalls?.street ? volume.farWalls : undefined);
    const mesh = overview ? overviewRoof(volume) : volume.roof_mesh;
    if (!overview) {
      if (crown?.volume === volume) emitRoofFaces(crown.mesh, volume.materials, out);
      if (front?.volume === volume) emitRoofFaces(front.mesh, volume.materials, out);
      if (relief?.volume === straight) {
        emitRoofFaces(relief.near, volume.materials, out);
        if (ruinDetail > 2) emitRoofFaces(relief.fine, volume.materials, out);
      }
      if (crafted && craftedYurt(volume, building.culture?.culture ?? '', out)) continue;
      // A myconid dwelling's bodies are Extra's at every detail, coarser below it (fungalForm.ts).
      if (mesh) emitRoofFaces(crafted ? craftedRoofMesh(volume, building.culture?.culture ?? '') : (fungalRoofMesh(volume, building.culture?.culture ?? '', 'standard') ?? mesh), volume.materials, out);
      if (roofFittings && mesh && !crafted && !volume.displayTree) emitRoofFaces(compactRoofFittings(volume, building.culture?.culture ?? ''), volume.materials, out);
      if (crafted && mesh && !volume.displayTree) {
        const hasRoom = roofRoom?.volume === volume;
        if (roofRoom && hasRoom) emitRoofFaces(roofRoom.mesh, volume.materials, out);
        craftedArchitecture(volume, building.culture?.culture ?? '', out, hasRoom || !!relief, front?.volume === volume ? front.frame : undefined, use);
        if (!relief) craftedIndianMassing(building, volume, out);
      }
      continue;
    }
    const fungal = mesh && fungalRoofMesh(volume, building.culture?.culture ?? '', 'overview');
    if (fungal) emitRoofFaces(fungal, volume.materials, out);
    else if (mesh && volume.overview_roof_faces) {
      emitRoofFaces(mesh, volume.materials, out, ...volume.overview_roof_faces);
      if (roofFittings && !crafted && !volume.displayTree) emitRoofFaces(compactRoofFittings(volume, building.culture?.culture ?? ''), volume.materials, out);
    } else {
      // Complex subpixel facets become a capped native body outline with the same holes and height.
      const eaves = volume.z_m + volume.wall_height_m,
        top = eaves + volume.roof_height_m;
      if (volume.envelope !== 'open') extrude(volume.footprint, eaves, volume.roof_height_m, volume.materials, false, volume.materials.cladding);
      for (const triangle of surfaceTriangles(volume.footprint)) out({ points: triangle.map(p => [p.x, p.y, top]) as BuildingTriangle['points'], normal: [0, 0, 1], materials: volume.materials, material: volume.materials.cladding, surface: 'roof' });
    }
    // Keep the sails of a windmill and other standing works at the overview scale.
    if (mesh && volume.overview_faces) emitRoofFaces(mesh, volume.materials, out, ...volume.overview_faces);
  }
  if (ruined) return;
  out = emit;
  const materials = building.volumes[0]?.materials;
  if (materials) for (const foundation of building.structural_foundations ?? []) extrude(foundation.footprint, foundation.z_min_m, foundation.z_max_m - foundation.z_min_m, materials, true, materials.base);
  if (materials)
    for (const feature of building.structural_features ?? []) {
      if (!retainBuildingFeature(feature, overview, featureLod)) continue;
      if (['stair', 'ladder'].includes(feature.kind) && feature.vertices3d.length >= 3) {
        const vertices = feature.vertices3d;
        for (let i = 1; i + 1 < vertices.length; i++) {
          const [a, b, c] = [vertices[0], vertices[i], vertices[i + 1]];
          const ab = [b.x - a.x, b.y - a.y, b.z - a.z],
            ac = [c.x - a.x, c.y - a.y, c.z - a.z];
          const cross: BuildingVector = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]],
            length = Math.hypot(...cross);
          if (length > 1e-9)
            emit({
              points: [
                [a.x, a.y, a.z],
                [b.x, b.y, b.z],
                [c.x, c.y, c.z],
              ],
              normal: cross.map(v => v / length) as BuildingVector,
              materials,
              material: feature.material,
              surface: 'wall',
            });
        }
      } else extrude(feature.surface, feature.z_m, feature.height_m, materials, true, feature.material);
    }
}

/** Moller-Trumbore ray/triangle intersection, double-sided and in metric space. */
export function buildingRayDistance(origin: BuildingVector, direction: BuildingVector, triangle: BuildingTriangle['points']): number | null {
  const [a, b, c] = triangle;
  const sub = (u: BuildingVector, v: BuildingVector): BuildingVector => [u[0] - v[0], u[1] - v[1], u[2] - v[2]];
  const cross = (u: BuildingVector, v: BuildingVector): BuildingVector => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const dot = (u: BuildingVector, v: BuildingVector): number => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const ab = sub(b, a),
    ac = sub(c, a),
    p = cross(direction, ac),
    determinant = dot(ab, p);
  if (Math.abs(determinant) < 1e-10) return null;
  const inv = 1 / determinant,
    s = sub(origin, a),
    u = dot(s, p) * inv;
  if (u < 0 || u > 1) return null;
  const q = cross(s, ab),
    v = dot(direction, q) * inv;
  if (v < 0 || u + v > 1) return null;
  const distance = dot(ac, q) * inv;
  return distance >= 0 ? distance : null;
}
