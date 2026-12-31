/** What stands on the ground of a battle, in map metres: read from the world once, when the file is made. */
import type { World } from '../../../gen/types';
import type { V2Settings } from '../../contracts';
import type { Building3dVisual } from '../../../render/urbanBuildingGeometry';
import type { ExportRect } from '../../../ui/exportCropGeometry';
import { captureScene } from '../captureScene';
import type { BattlemapScene, Domain, Ring } from '../scene';
import { farmId, farmTrees } from '../../../render/farmTrees';
import { activityScene } from '../../activitySites';
import { withOpenHouses, type OpenHouse } from '../../interiors/battle';
import { battleObjects, type BattleDoor, type BattleLight, type BattleLine } from '../../vttScene';
import { drawnNativeCities } from '../../nativeSceneEdits';

type Points = readonly { x: number; y: number }[];
export interface Way {
  path: Points;
  half: number;
  /** A street of the town, busier than a track. */
  street: boolean;
}
export interface House {
  id: string;
  rings: Domain;
  role: string;
  use: string;
}
export interface BattleScene {
  rect: ExportRect;
  houses: House[];
  ways: Way[];
  waters: Domain[];
  rivers: readonly (readonly [number, number, number, number, number, number])[];
  crowns: readonly (readonly [number, number, number])[];
  /** Ring, drawn bare by the map: its roof gets its courses here. */
  sheds: Domain[];
  /** x, y, radius, shape 0..1 of the orchard trees the map draws as facets. */
  orchard: (readonly [number, number, number, number])[];
  /** The doors and lamps of the scene's file, so that the picture agrees with its walls and lights. */
  doors: readonly BattleDoor[];
  lights: readonly BattleLight[];
  fences: readonly BattleLine[];
  /** Wells, fountains, monuments: nothing is put on them. */
  fixtures: Ring[];
  /** Open places where goods and stalls stand. */
  markets: Domain[];
}
const MARGIN = 14;
const flat = (ring: Points): Ring => ring.flatMap(p => [p.x, p.y]);

export async function battleScene(world: World, settings: V2Settings, rect: ExportRect, opened: readonly OpenHouse[] = [], captured?: BattlemapScene): Promise<BattleScene> {
  const { doors, lights, low, high } = withOpenHouses(battleObjects(world, rect), opened);
  const near = (points: Points, pad = MARGIN): boolean => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of points) ((x0 = Math.min(x0, p.x)), (y0 = Math.min(y0, p.y)), (x1 = Math.max(x1, p.x)), (y1 = Math.max(y1, p.y)));
    return x0 <= rect.x + rect.width + pad && x1 >= rect.x - pad && y0 <= rect.y + rect.height + pad && y1 >= rect.y - pad;
  };
  // Capture and paint share the same frame in metres, even at different resolutions.
  // Keep the extra farm ponds local to this picture, away from the saved animation.
  const { waters, rivers, crowns } = captured ?? (await captureScene(world, settings, { x0: rect.x, y0: rect.y, width: rect.width, height: rect.height }));
  const scene: BattleScene = { rect, houses: [], ways: [], waters: [...waters], rivers, crowns, markets: [], sheds: [], orchard: [], fixtures: [], doors, lights, fences: [...low, ...high] };
  const house = (building: Building3dVisual): void => {
    const surfaces = 'roof_footprint' in building && building.roof_footprint?.length ? [...building.footprint, ...building.roof_footprint] : building.footprint;
    const rings: Domain[] = surfaces.filter(s => s.outer.length > 2 && near(s.outer)).map(s => [flat(s.outer), ...s.holes.map(flat)]);
    if (!rings.length) return;
    const programme = 'programme' in building ? (building.programme as { role?: string } | undefined) : undefined;
    // One entry per wing: courts stay open, wings overlap.
    rings.forEach((part, i) => scene.houses.push({ id: `${building.id}/${i}`, rings: part, role: programme?.role ?? '', use: building.function ?? '' }));
  };
  for (const town of drawnNativeCities(world)) {
    for (const building of town.scene?.buildings ?? []) house(building);
    for (const layout of town.layouts) for (const { path, widths } of layout.streets) if (near(path)) scene.ways.push({ path, half: Math.max(...widths) / 2, street: true });
    for (const layout of town.layouts) for (const { shape } of [...(layout.structure?.furniture ?? []), ...(layout.structure?.quays ?? [])]) if (near(shape.outer)) scene.fixtures.push(flat(shape.outer));
    for (const partition of town.programmePartitions ?? town.partitions ?? []) for (const { use, shape } of partition.parcels) if ((use === 'market' || use === 'place') && near(shape.outer)) scene.markets.push([flat(shape.outer), ...shape.holes.map(flat)]);
  }
  for (const building of activityScene(world)?.buildings ?? []) house(building);
  for (const farm of world.landuse?.farmsteads ?? []) {
    if (!near([farm.pos], 200)) continue;
    for (const plot of farm.plots ?? []) if (plot.kind === 'pond' && near(plot.poly)) scene.waters.push([flat(plot.poly)]);
    for (const tree of farmTrees(farm)) if (near([tree])) scene.orchard.push([tree.x, tree.y, tree.radius, tree.shape]);
    for (const poly of farm.buildings) if (near(poly)) scene.sheds.push([flat(poly)]);
    farm.buildings.forEach((poly, i) => near(poly) && scene.houses.push({ id: `${farmId(farm)}:${i}`, rings: [flat(poly)], role: farm.parts?.[i]?.use ?? 'farm', use: 'farm' }));
    if (near(farm.drive)) scene.ways.push({ path: farm.drive, half: 1.6, street: false });
  }
  for (const road of world.roads ?? []) if (!road.urban && near(road.path)) scene.ways.push({ path: road.path, half: road.width / 2, street: road.kind === 'major' });
  return scene;
}
