import type { Point, Shape } from '../../../rust/bridge/urban';
import type { PlacementBatch, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';

export const translatePoint = <T extends Point>(p: T, dx: number, dy: number): T => ({ ...p, x: p.x + dx, y: p.y + dy });
const shape = (s: Shape, dx: number, dy: number): Shape => ({ ...s, outer: s.outer.map(p => translatePoint(p, dx, dy)), holes: s.holes.map(h => h.map(p => translatePoint(p, dx, dy))) });
const surface = (s: Shape[], dx: number, dy: number): Shape[] => s.map(p => shape(p, dx, dy));

/** The massing sent by the city writes its plan as plain numbers: rings and ridges [x, y, …], roof faces [x, y, z, …].
 * It is what the roofs of the map and the volumes in 3D are drawn from. */
const flat = (values: number[], stride: number, dx: number, dy: number): number[] => values.map((v, i) => (i % stride === 0 ? v + dx : i % stride === 1 ? v + dy : v));
const MASSING_STRIDE: Record<string, number> = { ring: 2, ridges: 2, pans: 3, gables: 3, pan_snow_sources: 3 };
function translateMassing(value: unknown, dx: number, dy: number): unknown {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(child => translateMassing(child, dx, dy));
  const moved = Object.fromEntries(
    Object.entries(value).map(([key, child]) => {
      const stride = MASSING_STRIDE[key];
      return [key, stride && Array.isArray(child) ? child.map(face => (Array.isArray(face) ? flat(face as number[], stride, dx, dy) : face)) : translateMassing(child, dx, dy)];
    }),
  );
  return typeof moved.x === 'number' && typeof moved.y === 'number' ? { ...moved, x: moved.x + dx, y: moved.y + dy } : moved;
}

export function translateBuilding(building: PlacedBuilding, dx: number, dy: number): PlacedBuilding {
  const { programme } = building as PlacedBuilding & { programme?: object };
  return {
    ...building,
    ...(programme && { programme: translateLand(programme, dx, dy) }),
    transform: { ...building.transform, origin: translatePoint(building.transform.origin, dx, dy) },
    footprint: surface(building.footprint, dx, dy),
    roof_footprint: surface(building.roof_footprint, dx, dy),
    courtyards: surface(building.courtyards, dx, dy),
    circulation: surface(building.circulation, dx, dy),
    entrance: translatePoint(building.entrance, dx, dy),
    ...(building.cartographic && { cartographic: { ...building.cartographic, ridges: building.cartographic.ridges.map(([a, b]) => [translatePoint(a, dx, dy), translatePoint(b, dx, dy)] as [Point, Point]) } }),
    structural_foundations: building.structural_foundations?.map(foundation => ({ ...foundation, footprint: surface(foundation.footprint, dx, dy) })),
    structural_features: building.structural_features.map(feature => ({
      ...feature,
      surface: surface(feature.surface, dx, dy),
      vertices3d: feature.vertices3d.map(p => translatePoint(p, dx, dy)),
      roof: feature.roof && { ...feature.roof, domain: surface(feature.roof.domain, dx, dy), arms: feature.roof.arms.map(arm => ({ ...arm, origin: translatePoint(arm.origin, dx, dy), domain: surface(arm.domain, dx, dy) })) },
    })),
    volumes: building.volumes.map(volume => ({
      ...volume,
      foundation: { ...volume.foundation, footprint: surface(volume.foundation.footprint, dx, dy) },
      footprint: surface(volume.footprint, dx, dy),
      levels: volume.levels.map(level => ({ ...level, footprint: surface(level.footprint, dx, dy) })),
      roof_mesh: { ...volume.roof_mesh, vertices: volume.roof_mesh.vertices.map(p => translatePoint(p, dx, dy)), groups: volume.roof_mesh.groups?.map(group => ({ ...group, domain: surface(group.domain, dx, dy) })) },
    })),
  };
}
export function translateBuildingScene(scene: PlacementBatch, dx: number, dy: number): PlacementBatch {
  return { ...scene, buildings: scene.buildings.map(building => translateBuilding(building, dx, dy)), open_spaces: scene.open_spaces.map(space => ({ ...space, surface: surface(space.surface, dx, dy) })) };
}
/** Layout and cadastral contracts contain points plus axis vectors. All coordinates
 * in programmes/reservations/contacts/envelopes obey the same local metric frame. */
export function translateLand<T>(value: T, dx: number, dy: number): T {
  if (!value || typeof value !== 'object') return value;
  if (ArrayBuffer.isView(value)) return value;
  if (Array.isArray(value)) return value.map(child => translateLand(child, dx, dy)) as T;
  const obj = value as Record<string, unknown>;
  if (typeof obj.x === 'number' && typeof obj.y === 'number') return translatePoint(obj as unknown as Point, dx, dy) as T;
  return Object.fromEntries(Object.entries(obj).map(([key, child]) => [key, key === 'massing' ? translateMassing(child, dx, dy) : ['axis', 'dir', 'direction', 'resolved', 'densityGrid'].includes(key) ? child : translateLand(child, dx, dy)])) as T;
}
