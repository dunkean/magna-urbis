/** The way into a house, from the building selected on the map or drawn in the building window. */
import type { PageActions, PageState } from '../page/contract';
import type { PlacementBatch } from '../../../../rust/bridge/urbanArchitecture';
import type { UrbanBuildingAppearance } from '../../render/urbanBuildingStyle';
import { city3dPlanOptions } from '../../render/cityDrawOptions';
import { city3dScene } from '../../render/city3d/scene';
import { readMassing } from '../../render/cityMassing';
import { buildingTint } from '../../render/buildingPalette';
import { resolveSettingsAppearance } from '../appearance';
import { nativeCityRecords } from '../nativeProducts';
import type { TownHit } from '../entityPick';
import { houseAt, roleOf, type House } from './card';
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

/** `scene`: the house alone, for the view with its roof. */
export async function openHouse(state: PageState, actions: PageActions, house: House, title: string, scene?: PlacementBatch, battle?: () => void): Promise<void> {
  const building = scene?.buildings[0],
    [piece] = (building && readMassing((building as { programme?: unknown }).programme, building.footprint, building.id)) ?? [],
    tint = piece?.tint,
    { wall } = buildingTint(building?.culture.culture ?? state.settings.options.culture, piece?.wall ?? 'plaster', piece?.cover ?? 'tile', piece?.tone ?? 0.5, house.card.role),
    hex = `#${wall
      .map(c =>
        Math.round(255 * Math.max(0, Math.min(1, c)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')}`;
  try {
    const { openInterior } = await import('./window');
    openInterior(state, actions, { house, title, facade: tint ?? hex, outside: scene && { scene: city3dScene(scene), appearance: buildingAppearance(state) }, battle });
  } catch (error) {
    actions.toast(String(error instanceof Error ? error.message : error), true);
  }
}
/** Opens a building of a town; false when its use has no rooms yet. */
export function openInteriorOf(state: PageState, actions: PageActions, hit: TownHit, title: string, battle?: () => void): boolean {
  const house = state.world && houseAt(state.world, hit);
  if (!house) {
    actions.toast(M.unplanned, true);
    return false;
  }
  const { nativeId } = hit.building as TownHit['building'] & { nativeId?: string },
    batch = nativeId ? nativeCityRecords(state.world!)?.[hit.settlement]?.scene : undefined,
    placed = batch?.buildings.find(building => building.id === nativeId);
  void openHouse(state, actions, house, title, batch && placed && roleOf(placed) ? { ...batch, buildings: [placed] } : undefined, battle);
  return true;
}
