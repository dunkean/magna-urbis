/** One building of a town drawn by hand in the workshop: its document placed on its lot. */
import type { Parcel } from '../../../../rust/bridge/urban';
import type { World } from '../../gen/types';
import { buildingSignature, followRebuiltHouses, generatedTownUrban, isBuildingEdit, type BuildingEdit } from '../edits';
import type { WorkshopEdit } from '../houseRecords';
import { getLanguage } from '../i18n';
import { nativeCityRecords } from '../nativeProducts';
import { withHandEdits } from '../nativeSceneEdits';
import { standaloneFarmstead } from '../standaloneBuildings';
import { HouseFitError } from '../urbanEditOptions';
import { readDesign } from './document';
import { visualUse, type Source } from './lotFit';
import { insidePlot, type Plot } from './plotLimit';
import { projectCity } from './projection';
import { cellarLand, editingPlot } from './sharedPlot';
import { engineScene, keepSource, withTownScene } from './townScene';

const say = (fr: string, en: string): string => (getLanguage() === 'fr' ? fr : en);

/** `b` with the walls, the roofs and the rooms of its document. Refuses a document that leaves the lot. */
export function projectWorkshopEdit(b: Source, parcel: Parcel, edit: WorkshopEdit) {
  const d = readDesign(edit.source);
  const model = projectCity(d, edit.center, edit.source);
  const site = standaloneFarmstead({ ...model, angle: edit.angle });
  const parts = site.parts ?? [];
  const footprint = parts.map(p => ({ outer: p.poly, holes: p.holes ?? [] }));
  const workshopCellars = cellarLand(d, edit.center, edit.angle);
  if (!parts.length || parts.some(p => p.massing?.length !== 1) || !insidePlot(footprint.concat(workshopCellars), parcel.shape))
    throw new HouseFitError(
      (parcel.shape as Plot).neighbours
        ? say('Le bâtiment sort de la sous-parcelle disponible. Vérifiez le contour et les bâtiments voisins.', 'The building extends beyond the available sublot. Check the boundary and adjacent buildings.')
        : say('Le bâtiment déborde de la parcelle. Réduisez son emprise.', 'The building extends beyond its plot.'),
    );
  const programme = { ...b.programme, role: d.role, atelierSeed: d.massingSeed ?? d.seed, workshop: model.atelier, workshopCellars, workshopFrame: { center: edit.center, angle: edit.angle }, massing: parts.map(p => p.massing![0]) };
  return { ...b, function: visualUse(b) ?? b.function, culture: { ...b.culture, culture: d.culture }, transform: { ...b.transform, orientation_deg: edit.angle }, footprint, roof_footprint: footprint, entrance: site.entry ?? b.entrance, programme };
}

/** The map with the building `id` of a town replaced by its document. The other buildings of the lot count where they are
 * shown, moved by hand or not; the building itself is placed in the generated town, before its own moves. */
export function changeWorkshopBuilding(world: World, town: string, id: string, edit: WorkshopEdit): World {
  const city = nativeCityRecords(world)?.[town],
    scene = city?.scene,
    parcel = city?.partitions?.flatMap(p => p.parcels).find(p => p.id === edit.parcel),
    before = scene?.buildings.find(b => b.id === id);
  if (!scene || !parcel || !before || before.parcel_id !== edit.parcel) throw Error(say('La parcelle a changé.', 'The plot changed.'));
  const shape = editingPlot(parcel.shape, before, withHandEdits(world, town, scene).buildings);
  const building = projectWorkshopEdit(before, { ...parcel, shape }, edit);
  const after = { ...scene, buildings: scene.buildings.map(b => (b === before ? building : b)) };
  keepSource(after, engineScene(city)!);
  return withTownScene(world, town, after);
}

/** The hand edits of the map after a building took another shape in the workshop: its moves follow it, its protection
 * keeps the new building, a footprint drawn on the old one goes. */
export function followWorkshopChange(mods: unknown[], before: World, after: World, town: string, id: string): unknown[] {
  const own = (m: unknown): m is BuildingEdit => isBuildingEdit(m) && m.settlement === town && m.nativeId === id;
  const kept = mods.filter(m => !own(m) || (m.op !== 'protect' && !m.patch?.poly));
  const followed = followRebuiltHouses(kept, before, after);
  if (!mods.some(m => own(m) && m.op === 'protect')) return followed;
  const protections = (generatedTownUrban(after, town)?.buildings ?? []).flatMap((building, index): BuildingEdit[] =>
    (building as { nativeId?: string }).nativeId === id ? [{ type: 'building', op: 'protect', settlement: town, index, nativeId: id, signature: buildingSignature(building), patch: {}, keep: structuredClone(building) }] : [],
  );
  return [...protections, ...followed];
}
