import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { readMassing } from '../../render/cityMassing';
import { buildingTint } from '../../render/buildingPalette';
import { roleOf } from './card';

/** The colour of the walls of a building, as the map paints them. */
export function facadeOf(building: PlacedBuilding | undefined, culture = building?.culture.culture ?? ''): string {
  const [piece] = (building && readMassing((building as { programme?: unknown }).programme, building.footprint, building.id)) ?? [];
  if (piece?.tint) return piece.tint;
  const { wall } = buildingTint(culture, piece?.wall ?? 'plaster', piece?.cover ?? 'tile', piece?.tone ?? 0.5, building && roleOf(building));
  return `#${wall
    .map(c =>
      Math.round(255 * Math.max(0, Math.min(1, c)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}
