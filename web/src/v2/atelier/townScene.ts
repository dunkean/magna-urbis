/**
 * The buildings of a town with those the workshop drew. The engine owns the lots and draws every building; the workshop
 * replaces some of them, for display. Each replaced scene remembers the scene of the engine, the only one a run may
 * start from.
 */
import type { PlacementBatch, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { World } from '../../gen/types';
import { siteVisualScene } from '../../ui/urbanSilhouettes';
import { nativeCityRecords } from '../nativeProducts';
import { projectTownEdit } from '../rustTownProjection';
import type { RustTownSnapshot } from '../rustUrban';

type Drawn = PlacedBuilding & { programme?: { atelierSeed?: number } };
export const drawnByWorkshop = (b: PlacedBuilding): boolean => (b as Drawn).programme?.atelierSeed != null;

const sources = new WeakMap<PlacementBatch, PlacementBatch>();
export function keepSource(scene: PlacementBatch, source: PlacementBatch): void {
  sources.set(scene, sources.get(source) ?? source);
}

/** The scene of the engine under the one of a town. */
export function engineScene(town: RustTownSnapshot | undefined): PlacementBatch | undefined {
  const scene = town?.scene;
  if (!scene) return;
  const known = sources.get(scene);
  if (known || !town.sites?.length) return known ?? scene;
  // A worker and a saved map lose the link: the sites still hold the outlines of the engine.
  const ids = new Set(scene.buildings.filter(drawnByWorkshop).map(b => b.id));
  if (!ids.size) return scene;
  const native = new Map(siteVisualScene(town.sites.filter(site => ids.has(site.id))).buildings.map(b => [b.id, b]));
  const source = { ...scene, buildings: scene.buildings.map(b => native.get(b.id) ?? b) };
  sources.set(scene, source);
  return source;
}

/** The map with another scene for the town `key`, its lots and streets untouched. */
export function withTownScene(world: World, key: string, scene: PlacementBatch): World {
  const records = nativeCityRecords(world),
    town = records?.[key],
    place = world.settlements?.find(p => p.key === key);
  if (!town || !place || town.scene === scene) return world;
  const snapshot = { ...town, scene };
  const urban = projectTownEdit(snapshot, town, place.urban, place.population, place.culture);
  const main = place.main || place.key === 'main';
  return { ...world, urban: main ? urban : world.urban, settlements: world.settlements!.map(p => (p === place ? { ...p, urban } : p)), debug: { ...world.debug, v2RustCities: { ...records, [key]: snapshot } } };
}

/** The map a run starts from: the towns it draws (`keys`, all of them without a list) as the engine left them. */
export function engineWorld(world: World, keys?: readonly string[]): World {
  let out = world;
  for (const [key, town] of Object.entries(nativeCityRecords(world) ?? {})) {
    if (keys && !keys.includes(key)) continue;
    const source = engineScene(town);
    if (source) out = withTownScene(out, key, source);
  }
  return out;
}
