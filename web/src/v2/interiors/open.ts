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
import { cityVolumePreview, refreshedBuildingPick } from '../page/buildingWindow';
import type { World } from '../../gen/types';
import { houseAt, loneBuildings, placedAt, placedHouse, roleOf, shownScene, type House } from './card';
import { housePreview } from '../page/housePreview';
import { activityScene, activitySitesOf } from '../activitySites';
import { farmId } from '../../render/farmTrees';
import { polygonContains } from '../../gen/core/geom';
import { ringCentroid } from '../buildingPlacement';
import { familyOf, isSite } from './families';
import { rampart, rampartScene } from './ramparts';
import { standaloneBuildingsOf, standaloneIdOf, type StandaloneBuilding } from '../standaloneBuildings';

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
}
export const displayScene = (scene: PlacementBatch): PlacementBatch => (scene.buildings.length === 1 && rampartScene(scene.buildings[0])) || city3dScene(scene);
function insideHouse(state: PageState, house: House, scene?: PlacementBatch, building = scene?.buildings[0]): Inside {
  return { house, facade: facadeOf(building, building?.culture.culture ?? state.settings.options.culture), outside: scene && { scene: displayScene(scene), appearance: buildingAppearance(state) } };
}
/** A building of town `key` that is not on the map yet (`scene`: that building alone). */
export function insideOfPreview(state: PageState, key: string, scene: PlacementBatch): Inside | undefined {
  const [building] = scene.buildings;
  if (!building) return;
  const others = (state.world && shownScene(state.world, key)?.buildings.filter(other => other.parcel_id !== building.parcel_id)) ?? [],
    house = placedHouse(building, others);
  return house && insideHouse(state, house, scene);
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
const single = (buildings: PlacedBuilding[]): PlacementBatch => ({ schema_version: '1', generator_version: 'silhouette', buildings, refusals: [], open_spaces: [] });

/** A farm lot can hold several buildings. A standalone building can itself have several pieces. */
export function aloneAt(world: World, entity: Entity): { scene: PlacementBatch; home: PlacedBuilding } | undefined {
  const { kind, point, index } = entity;
  if (!['farm', 'isolated', 'tower', 'gate'].includes(kind)) return;
  const list = loneBuildings(world);
  const under = (b: PlacedBuilding): boolean => b.footprint.some(({ outer, holes }) => polygonContains(outer, point) && !holes?.some(h => polygonContains(h, point)));
  const distance = (b: PlacedBuilding, p = point): number => {
    const c = ringCentroid(b.footprint[0].outer);
    return Math.hypot(c.x - p.x, c.y - p.y);
  };
  if (kind === 'tower' || kind === 'gate') {
    const centre = entity.rings[0]?.length ? ringCentroid(entity.rings[0]) : point;
    const far = (b: PlacedBuilding): number => (kind === 'tower' ? distance(b, centre) : Math.hypot(b.entrance.x - centre.x, b.entrance.y - centre.y));
    let home = list.filter(b => b.id.startsWith('city3d-wall:') && roleOf(b) === 'defence.' + kind && (under(b) || far(b) < GATE_REACH)).sort((a, b) => far(a) - far(b))[0];
    if (!home && entity.rings[0]?.length >= 3) {
      const wall = world.settlements?.find(t => t.key === entity.town);
      home = rampart([entity.town, index, kind, centre.x, centre.y].join('/'), 'defence.' + kind, wall?.culture ?? '', [{ outer: entity.rings[0], holes: entity.rings.slice(1) }], centre, kind === 'tower' ? 10 : 7);
    }
    return home && { home, scene: single([home]) };
  }
  const farm = kind === 'farm' ? world.landuse?.farmsteads?.[index] : undefined,
    site = kind === 'isolated' ? activitySitesOf(world)[index] : undefined,
    id = farm ? farmId(farm) : site?.id,
    parts = id ? list.filter(b => b.parcel_id === id) : list.filter(under);
  if (site) {
    // An imported site can mix surveyed outlines and readable massing. Never
    // substitute an adjacent workshop for the clicked installation.
    const selected = site.buildings.findIndex(b => polygonContains(b.ring, point));
    const k = selected < 0 && !parts.length ? 0 : selected;
    const record = site.buildings[k],
      key = site.id + '/' + k;
    if (record && !parts.some(b => b.id === key)) {
      const installation = isSite(familyOf(record.archetype));
      const scene = cityVolumePreview({ poly: record.ring, kind: 'workshop', roof: installation ? 'none' : undefined }, key, site.culture)?.scene;
      if (scene) {
        const home = Object.assign(scene.buildings[0], { sitePart: { use: record.archetype, installation } });
        return { scene, home };
      }
    }
  }
  if (!parts.length) return;
  if (farm?.tags?.includes('standalone')) {
    const home = compound(parts, farm.entry);
    return { scene: single(parts), home };
  }
  const plot = farm?.plots?.findIndex(p => ['pen', 'paddock'].includes(p.kind) && polygonContains(p.poly, point)) ?? -1;
  if (farm && plot >= 0) {
    const rails = parts.filter(b => b.id.startsWith(id + ':fence:' + plot + ':'));
    if (rails.length) return { scene: single(rails), home: { ...rails[0], footprint: [{ outer: farm.plots![plot].poly, holes: [] }] } };
  }
  const home = parts.find(under) ?? parts.reduce((a, b) => (distance(a) < distance(b) ? a : b));
  const batch = site && activityScene(world);
  return { home, scene: batch ? { ...batch, buildings: [home] } : single([home]) };
}

/** Standalone map parts are silhouette records of a single generated building. */
export function compound(parts: PlacedBuilding[], entrance?: House['card']['entrance']): PlacedBuilding {
  return { ...parts[0], footprint: parts.flatMap(b => b.footprint), entrance: entrance ?? parts[0].entrance, programme: { massing: parts.flatMap(b => readMassing((b as { programme?: unknown }).programme, b.footprint, b.id) ?? []) } } as PlacedBuilding;
}
// On a free plot each roof is a separate farm rendering record. Open
// them together or a neighbouring piece keeps its roof above the rooms.
export function workshopSites(list: PlacedBuilding[], settings: object): PlacedBuilding[] {
  const sources = standaloneBuildingsOf(settings).filter(b => b.atelier && !b.ruin);
  if (!sources.length) return list;
  const sites = new Map(sources.map(b => [farmId({ pos: b.center }), b]));
  const parts = new Map<string, PlacedBuilding[]>();
  for (const piece of list) {
    if (!sites.has(piece.parcel_id)) continue;
    const group = parts.get(piece.parcel_id) ?? [];
    group.push(piece);
    parts.set(piece.parcel_id, group);
  }
  return list.flatMap(piece => {
    const group = parts.get(piece.parcel_id);
    const site = sites.get(piece.parcel_id);
    if (!site || !group) return [piece];
    if (piece !== group[0]) return [];
    const home = compound(group);
    const { center, angle } = site;
    return [Object.assign(home, { programme: { ...(home as { programme?: object }).programme, role: site.role, workshop: site.atelier, workshopFrame: { center, angle }, workshopParts: group.map(p => p.id) } })];
  });
}
export const canOpen = (world: World, entity: Entity): boolean => (entity.hit ? !!houseAt(world, entity.hit) : !!aloneAt(world, entity));
export function selectedStandalone(state: PageState, entity: Entity): StandaloneBuilding | undefined {
  const farm = entity.kind === 'farm' && state.world?.landuse?.farmsteads?.[entity.index];
  const id = farm && standaloneIdOf(farm);
  return id ? standaloneBuildingsOf(state.settings).find(b => b.id === id) : undefined;
}
export function insideOf(state: PageState, entity: Entity): Inside | undefined {
  const { world } = state;
  if (!world) return;
  if (!entity.hit) {
    const alone = aloneAt(world, entity);
    if (!alone) return;
    const house = placedHouse(
      alone.home,
      loneBuildings(world).filter(b => !alone.scene.buildings.includes(b)),
    );
    if (house) house.atelier = selectedStandalone(state, entity)?.atelier;
    return house && insideHouse(state, house, alone.scene);
  }
  const hit = refreshedBuildingPick(world, entity.hit) ?? entity.hit;
  const next = housePreview(state, hit)?.scene;
  if (next) return insideOfPreview(state, hit.settlement, next);
  const house = houseAt(world, hit);
  if (!house) return;
  const batch = shownScene(world, hit.settlement),
    placed = placedAt(batch, hit.building);
  const scene = batch && placed ? { ...batch, buildings: [placed] } : cityVolumePreview(hit.building, house.card.id, house.card.culture || state.settings.options.culture)?.scene;
  return insideHouse(state, house, scene);
}
export function openInteriorOf(state: PageState, actions: PageActions, entity: Entity, title: string, battle?: () => void): boolean {
  const inside = insideOf(state, entity);
  if (!inside) return false;
  void import('./window')
    .then(({ openInterior }) => openInterior(state, actions, { ...inside, title: inside.house.atelier?.name ?? title, battle, mapEntity: entity.hit ? entity : undefined }))
    .catch(error => actions.toast(String(error instanceof Error ? error.message : error), true));
  return true;
}
