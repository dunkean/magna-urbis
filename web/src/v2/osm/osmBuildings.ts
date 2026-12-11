import type { ProgressCallback } from '../contracts';
import { generateRustTown, type RustTownSnapshot } from '../rustUrban';
import { recordGenerationValidity } from '../stageValidity';
import type { OsmImport } from './osmImport';
import { osmStreetLayout } from './osmStreetLayout';

/** Keep the surveyed town's roads, names and buildings and take the cadastre and the other buildings from the native
 * city generator. Imported buildings take priority over the generator's rules: they are neither removed nor reshaped,
 * and the generated lots only fill the gaps between them. */
export async function generateOsmBuildings(result: OsmImport, onProgress: ProgressCallback): Promise<void> {
  const { world, settings, summary } = result;
  const towns = world.debug!.v2RustCities as Record<string, RustTownSnapshot>;
  const imported = towns.main;
  const surveyed = world.urban!;
  const layout = osmStreetLayout(world, imported.layouts[0], result.buildingArea);
  delete result.buildingArea;
  world.stats['osm.buildings'] = surveyed.buildings.length ? 'imported+generated' : 'generated';
  if (!layout.blocks.length) {
    if (!surveyed.buildings.length) towns.main = { ...imported, stage: 'layout', importedLayout: layout };
    return;
  }

  const place = world.settlements![0];
  const population = layout.programme!.population;
  summary.population = place.population = settings.options.population = world.options.population = population;
  settings.region!.placement!.list![0].population = population;
  towns.main = { ...imported, stage: 'layout', importedLayout: layout };
  const generated = await generateRustTown(world, settings, place.key, onProgress, 'buildings');
  const { urban, snapshot, stats } = generated;
  if (imported.partitions?.[0] && snapshot.partitions?.[0]) snapshot.partitions[0] = { ...imported.partitions[0], ...snapshot.partitions[0] };
  // Imported buildings go after the generated ones, so the native site indexes stay valid.
  const importedScene = imported.scene?.buildings ?? [];
  if (snapshot.scene && importedScene.length) {
    snapshot.scene = { ...snapshot.scene, buildings: [...snapshot.scene.buildings, ...importedScene] };
    snapshot.buildingIds = [...snapshot.buildingIds, ...importedScene.map(b => b.id)];
  }
  world.urban = place.urban = { ...urban, buildings: [...urban.buildings, ...surveyed.buildings], walls: surveyed.walls, squares: surveyed.squares, landmarks: surveyed.landmarks, streets: surveyed.streets };
  towns.main = snapshot;
  Object.assign(world.stats, stats);
  summary.buildings = world.urban.buildings.length;
  recordGenerationValidity(world, settings, 'region');
  recordGenerationValidity(world, settings, 'town', place.key, 'buildings');
}
