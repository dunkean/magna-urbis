/** The native exterior of a retained plan in world space: the houses crate's realized unit (roof mesh, structural
 * features) mapped onto the plan's transform, checked against its retained bodies. Render-only: shared by the town
 * detail controller (urbanBuildingDetails.ts) and the V2 building window. */
import type { Feature, HouseBatch, HouseUnit, Point, Surface, Vertex3 } from '../../../rust/bridge/housesContract';
import type { ArchitectureVolume, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';

/** Vertex budget of one realized exterior. */
export const NATIVE_EXTERIOR_MAX_VERTICES = 150_000;
export interface NativeExteriorDetail {
  building: PlacedBuilding;
  geometryBytes: number;
  vertices: number;
  diagnostics: string[];
}
const EMPTY_MESH: ArchitectureVolume['roof_mesh'] = { vertices: [], faces: [], edges: [], groups: [] };

function transformSurface(surface: Surface, map: (point: Point) => Point): Surface {
  return surface.map(polygon => ({ outer: polygon.outer.map(map), holes: polygon.holes.map(ring => ring.map(map)) }));
}
function pointsIn(surface: Surface): number {
  return surface.reduce((count, polygon) => count + polygon.outer.length + polygon.holes.reduce((n, ring) => n + ring.length, 0), 0);
}
function assertRetainedBody(local: Surface, world: Surface, map: (point: Point) => Point): void {
  if (local.length !== world.length) throw new Error('Native exterior changed retained body polygons.');
  for (let i = 0; i < local.length; i++) {
    const a = [local[i].outer, ...local[i].holes],
      b = [world[i].outer, ...world[i].holes];
    if (a.length !== b.length) throw new Error('Native exterior changed retained body holes.');
    for (let j = 0; j < a.length; j++) {
      if (a[j].length !== b[j].length) throw new Error('Native exterior changed retained body vertices.');
      for (let k = 0; k < a[j].length; k++) {
        const p = map(a[j][k]),
          q = b[j][k];
        if (Math.hypot(p.x - q.x, p.y - q.y) > 1e-4) throw new Error('Native exterior moved the retained body footprint.');
      }
    }
  }
}

/** Exact native local → world conversion. The complete roof mesh is installed
 * once on the first retained volume (faces retain their body/group/material IDs)
 * to avoid duplicating shared roof vertices. No footprint is regenerated. */
export type NativeExteriorGeometryBase = Pick<PlacedBuilding, 'recipe_id' | 'variant_id' | 'transform' | 'ground_z_m' | 'volumes'>;
/** Native geometry conversion shared by real legacy plans and real member plans.
 * No programme/capacity/Single identity is manufactured by this helper. */
export function nativeExteriorGeometry(base: NativeExteriorGeometryBase, result: HouseBatch, maxVertices = NATIVE_EXTERIOR_MAX_VERTICES) {
  if (result.units.length !== 1) throw new Error('Native detail must contain exactly one retained unit.');
  const unit: HouseUnit = result.units[0];
  if (unit.recipe_id !== base.recipe_id || unit.variant_id !== base.variant_id || unit.bodies.length !== base.volumes.length || !unit.bodies.length) {
    throw new Error('Native detail does not match the retained recipe, variant and bodies.');
  }
  const transform = unit.transform;
  if (Math.abs(transform.orientation_deg - base.transform.orientation_deg) > 1e-7 || Math.hypot(transform.origin.x - base.transform.origin.x, transform.origin.y - base.transform.origin.y) > 1e-6) {
    throw new Error('Native detail changed the retained world transform.');
  }
  const angle = (transform.orientation_deg * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const map = (p: Point): Point => ({ x: transform.origin.x + p.x * c - p.y * s, y: transform.origin.y + p.x * s + p.y * c });
  const map3 = (p: Vertex3): Vertex3 => {
    const point = { ...map(p), z: base.ground_z_m + p.z };
    if (![point.x, point.y, point.z].every(Number.isFinite)) throw new Error('Native exterior contains a non-finite vertex.');
    return point;
  };
  for (let i = 0; i < unit.bodies.length; i++) assertRetainedBody(unit.bodies[i].footprint, base.volumes[i].footprint, map);
  const mesh = unit.roofs;
  let vertices = mesh.vertices.length;
  for (const group of mesh.groups ?? []) vertices += pointsIn(group.domain);
  for (const feature of unit.features) {
    vertices += pointsIn(feature.surface) + feature.vertices3d.length;
    if (feature.roof) {
      vertices += pointsIn(feature.roof.domain);
      for (const arm of feature.roof.arms) vertices += pointsIn(arm.domain) + 1;
    }
  }
  if (vertices > maxVertices) throw new Error(`Native exterior exceeds the detail vertex budget (${vertices}).`);
  let indices = 0;
  const worldMesh: ArchitectureVolume['roof_mesh'] = {
    vertices: mesh.vertices.map(map3),
    faces: mesh.faces.map(face => {
      if (!face.normal.every(Number.isFinite) || face.vertices.some(index => !Number.isInteger(index) || index < 0 || index >= mesh.vertices.length)) throw new Error('Native exterior has invalid roof indices or normal.');
      indices += face.vertices.length;
      const [nx, ny, nz] = face.normal;
      return { ...face, normal: [nx * c - ny * s, nx * s + ny * c, nz] };
    }),
    edges: mesh.edges,
    groups: mesh.groups.map(group => ({ ...group, domain: transformSurface(group.domain, map) })),
  };
  const features: Feature[] = unit.features.map(feature => ({
    ...feature,
    surface: transformSurface(feature.surface, map),
    z_m: base.ground_z_m + feature.z_m,
    vertices3d: feature.vertices3d.map(map3),
    ...(feature.roof
      ? {
          roof: {
            ...feature.roof,
            domain: transformSurface(feature.roof.domain, map),
            support_z_m: base.ground_z_m + feature.roof.support_z_m,
            arms: feature.roof.arms.map(arm => ({ ...arm, origin: map(arm.origin), domain: transformSurface(arm.domain, map), axis: [arm.axis[0] * c - arm.axis[1] * s, arm.axis[0] * s + arm.axis[1] * c] })),
          },
        }
      : {}),
  }));
  // Per-body bounds from actual native roof faces, without copying the mesh N times.
  const tops = new Map<string, number>();
  for (const face of worldMesh.faces) for (const index of face.vertices) tops.set(face.body_id ?? '', Math.max(tops.get(face.body_id ?? '') ?? -Infinity, worldMesh.vertices[index].z));
  const volumes = base.volumes.map((volume, i) => ({
    ...volume,
    roof_system: unit.bodies[i].roof_system,
    roof_height_m: Math.max(0, (tops.get(unit.bodies[i].id) ?? volume.z_m + volume.wall_height_m + volume.roof_height_m) - volume.z_m - volume.wall_height_m),
    roof_mesh: i === 0 ? worldMesh : EMPTY_MESH,
  }));
  const diagnostics = [...unit.diagnostics, ...result.diagnostics];
  const geometryBytes = vertices * 64 + indices * 8 + mesh.faces.length * 192 + mesh.edges.length * 80 + mesh.groups.length * 128 + features.length * 192 + diagnostics.reduce((n, line) => n + line.length * 2, 0);
  return { volumes, structural_features: features, geometryBytes, vertices, diagnostics };
}
/** The plan with its native exterior in place of its volumes and features; plan, programme and report kept. */
export function nativeExteriorDetail(base: PlacedBuilding, result: HouseBatch, maxVertices = NATIVE_EXTERIOR_MAX_VERTICES): NativeExteriorDetail {
  const detail = nativeExteriorGeometry(base, result, maxVertices);
  const building: PlacedBuilding = { ...base, volumes: detail.volumes, structural_features: detail.structural_features, cartographic: undefined, diagnostics: [...base.diagnostics, ...detail.diagnostics] };
  return { building, geometryBytes: detail.geometryBytes, vertices: detail.vertices, diagnostics: detail.diagnostics };
}
