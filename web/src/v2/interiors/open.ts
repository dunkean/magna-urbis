/** The way into a house, from the building selected on the map or drawn in the building window. */
import type { PageActions, PageState } from '../page/contract';
import type { PlacedBuilding, PlacementBatch } from '../../../../rust/bridge/urbanArchitecture';
import type { UrbanBuildingAppearance } from '../../render/urbanBuildingStyle';
import { city3dPlanOptions } from '../../render/cityDrawOptions';
import type { Building3dScene } from '../../render/urbanBuildingGeometry';
import { city3dScene } from '../../render/city3d/scene';
import { readMassing } from '../../render/cityMassing';
import { buildingTint } from '../../render/buildingPalette';
import { resolveSettingsAppearance } from '../appearance';
import type { Entity } from '../entityPick';
import { refreshedBuildingPick } from '../page/buildingWindow';
import type { World } from '../../gen/types';
import { hasInterior, houseAt, houseOf, loneAt, loneBuildings, placedAt, placedHouse, roleOf, shownScene, type House } from './card';
import { M } from './messages';

/** From the click on a gate to the middle of its passage (m). */
const GATE_REACH = 25;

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

/** A building as it is shown opened, or whole under its roof. */
export interface Inside {
  house: House;
  /** The colour of its walls. */
  facade: string;
  /** The building alone, for the view with its roof. */
  outside?: { scene: Building3dScene; appearance: UrbanBuildingAppearance };
  /** Nobody goes into it: it is only seen from outside. */
  closed?: boolean;
}
function insideHouse(state: PageState, house: House, scene?: PlacementBatch, building = scene?.buildings[0]): Inside {
  return { house, facade: facadeOf(building, building?.culture.culture ?? state.settings.options.culture), outside: scene && { scene: city3dScene(scene), appearance: buildingAppearance(state) } };
}
/** A building of town `key` that is not on the map yet (`scene`: that building alone). */
export function insideOfPreview(state: PageState, key: string, scene: PlacementBatch): Inside | undefined {
  const [building] = scene.buildings,
    others = (state.world && shownScene(state.world, key)?.buildings.filter(other => other.parcel_id !== building.parcel_id)) ?? [],
    open = placedHouse(building, others),
    house = open ?? houseOf(building, roleOf(building));
  return house && { ...insideHouse(state, house, scene), closed: !open };
}
/** `scene`: the house alone, for the view with its roof. */
export async function openHouse(state: PageState, actions: PageActions, house: House, title: string, scene?: PlacementBatch, battle?: () => void, building?: PlacedBuilding): Promise<void> {
  try {
    const { openInterior } = await import('./window');
    openInterior(state, actions, { ...insideHouse(state, house, scene, building), title, battle });
  } catch (error) {
    actions.toast(String(error instanceof Error ? error.message : error), true);
  }
}
/** The lone building of a click. The passage of a gate stands for its gatehouse, whose entrance is in its middle. */
function aloneAt(world: World, { kind, point }: Entity): PlacedBuilding | undefined {
  if (!['farm', 'isolated', 'tower', 'gate'].includes(kind)) return;
  const under = loneAt(world, point);
  if (under || kind !== 'gate') return under;
  const far = (gate: PlacedBuilding): number => Math.hypot(gate.entrance.x - point.x, gate.entrance.y - point.y),
    [near] = loneBuildings(world)
      .filter(building => roleOf(building) === 'defence.gate' && far(building) < GATE_REACH)
      .sort((a, b) => far(a) - far(b));
  return near;
}
/** What has rooms to show: a building of a town, or the farm, the lone building or the tower of the walls under the click. */
export const canOpen = (world: World, entity: Entity): boolean => {
  if (entity.hit) return !!houseAt(world, entity.hit);
  const alone = aloneAt(world, entity);
  return !!alone && hasInterior(roleOf(alone));
};
/** The building of a click as it stands now; undefined when nobody goes into it. */
export function insideOf(state: PageState, entity: Entity): Inside | undefined {
  const { world } = state;
  if (!world || !canOpen(world, entity)) return;
  const alone = entity.hit ? undefined : aloneAt(world, entity),
    // An edit may have replaced the one that was clicked.
    hit = (entity.hit && refreshedBuildingPick(world, entity.hit)) ?? entity.hit,
    house = hit ? houseAt(world, hit) : alone && placedHouse(alone, loneBuildings(world));
  if (!house) return;
  const batch = hit ? shownScene(world, hit.settlement) : undefined,
    placed = hit && placedAt(batch, hit.building);
  return insideHouse(state, house, batch && placed && roleOf(placed) ? { ...batch, buildings: [placed] } : undefined, alone);
}
/** Opens the building of a click; false when nobody goes into it. */
export function openInteriorOf(state: PageState, actions: PageActions, entity: Entity, title: string, battle?: () => void): boolean {
  const inside = insideOf(state, entity);
  if (!inside) {
    actions.toast(M.unplanned, true);
    return false;
  }
  void import('./window').then(({ openInterior }) => openInterior(state, actions, { ...inside, title, battle })).catch(error => actions.toast(String(error instanceof Error ? error.message : error), true));
  return true;
}
