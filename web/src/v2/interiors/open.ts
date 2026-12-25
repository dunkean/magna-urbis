/** The way into a house, from the building selected on the map or drawn in the building window. */
import type { PageActions, PageState } from '../page/contract';
import type { PlacedBuilding, PlacementBatch } from '../../../../rust/bridge/urbanArchitecture';
import type { UrbanBuildingAppearance } from '../../render/urbanBuildingStyle';
import { city3dPlanOptions } from '../../render/cityDrawOptions';
import { city3dScene } from '../../render/city3d/scene';
import { readMassing } from '../../render/cityMassing';
import { buildingTint } from '../../render/buildingPalette';
import { resolveSettingsAppearance } from '../appearance';
import type { Entity } from '../entityPick';
import { refreshedBuildingPick } from '../page/buildingWindow';
import type { World } from '../../gen/types';
import { hasInterior, houseAt, loneAt, loneBuildings, placedAt, placedHouse, roleOf, shownScene, type House } from './card';
import { M } from './messages';

/** The materials of a house of the 3D map. */
export function buildingAppearance(state: PageState): UrbanBuildingAppearance {
  try {
    const look = city3dPlanOptions(resolveSettingsAppearance(state.settings, state.world ?? undefined, 'view3d')).appearance;
    return { roof: look.roof, colors: look.colors, style: look.style ?? 'cartographic', diagnostic: look.diagnostic === 'uses' ? 'none' : (look.diagnostic ?? 'none') };
  } catch {
    return { style: 'cartographic', diagnostic: 'none' };
  }
}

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

/** `scene`: the house alone, for the view with its roof. */
export async function openHouse(state: PageState, actions: PageActions, house: House, title: string, scene?: PlacementBatch, battle?: () => void, building = scene?.buildings[0]): Promise<void> {
  try {
    const { openInterior } = await import('./window');
    openInterior(state, actions, { house, title, facade: facadeOf(building, building?.culture.culture ?? state.settings.options.culture), outside: scene && { scene: city3dScene(scene), appearance: buildingAppearance(state) }, battle });
  } catch (error) {
    actions.toast(String(error instanceof Error ? error.message : error), true);
  }
}
/** What has rooms to show: a building of a town, or the farm, the lone building or the tower of the walls under the click. */
export const canOpen = (world: World, { kind, hit, point }: Entity): boolean => {
  if (hit) return !!houseAt(world, hit);
  const alone = ['farm', 'isolated', 'tower', 'gate'].includes(kind) ? loneAt(world, point) : undefined;
  return !!alone && hasInterior(roleOf(alone));
};
/** Opens the building of a click; false when nobody goes into it. */
export function openInteriorOf(state: PageState, actions: PageActions, entity: Entity, title: string, battle?: () => void): boolean {
  const { world } = state,
    alone = world && !entity.hit ? loneAt(world, entity.point) : undefined,
    // The house as it stands now: an edit may have replaced the one that was clicked.
    hit = (world && entity.hit && refreshedBuildingPick(world, entity.hit)) ?? entity.hit,
    house = world && (hit ? houseAt(world, hit) : alone && placedHouse(alone, loneBuildings(world)));
  if (!house) {
    actions.toast(M.unplanned, true);
    return false;
  }
  const batch = hit ? shownScene(world, hit.settlement) : undefined,
    placed = hit && placedAt(batch, hit.building);
  void openHouse(state, actions, house, title, batch && placed && roleOf(placed) ? { ...batch, buildings: [placed] } : undefined, battle, alone);
  return true;
}
