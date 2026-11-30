import type { Point, Shape } from '../../../rust/bridge/urban';
import type { PlacementBatch, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';

export const translatePoint = <T extends Point>(p: T, dx: number, dy: number): T => ({ ...p, x: p.x + dx, y: p.y + dy });
const shape = (s: Shape, dx: number, dy: number): Shape => ({ ...s, outer: s.outer.map(p => translatePoint(p, dx, dy)), holes: s.holes.map(h => h.map(p => translatePoint(p, dx, dy))) });
const surface = (s: Shape[], dx: number, dy: number): Shape[] => s.map(p => shape(p, dx, dy));

export function translateBuilding(building: PlacedBuilding, dx: number, dy: number): PlacedBuilding {
  return {
    ...building,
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
  return Object.fromEntries(Object.entries(obj).map(([key, child]) => [key, ['axis', 'dir', 'direction', 'resolved', 'densityGrid'].includes(key) ? child : translateLand(child, dx, dy)])) as T;
}
