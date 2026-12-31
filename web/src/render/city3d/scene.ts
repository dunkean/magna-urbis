import type { PlacementBatch, PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { Building3dScene, Building3dVisual } from '../urbanBuildingGeometry';
import { City3dHeight } from './types';
import { silhouetteBuilding, silhouetteSeats } from './silhouette';
import { CITY3D_MATERIALS } from './materials';
import { withRoleModel } from './authoredModels';
import { type PieceSeat, type SeatGround } from './terrainSeat';

export interface City3dDisplayScene extends Building3dScene {
  buildings: Building3dVisual[];
}

/** Above this many tree dwellings in a town, each one uses its light mesh. */
const LIGHT_TREES_FROM = 400;

const hasTreeDwelling = (b: PlacedBuilding): boolean => {
  const massing = (b as PlacedBuilding & { programme?: { massing?: { volumes?: { form?: string }[] }[] } }).programme?.massing;
  return Array.isArray(massing) && massing.some(m => m?.volumes?.some(v => v.form === 'tree'));
};

export interface City3dSceneOptions {
  heightAt?: City3dHeight;
  ground?: SeatGround;
  waterAt?: City3dHeight;
  terraces?: boolean;
  /** World display only. Distant blocks need the body before any roof faces. */
  deferRoofs?: boolean;
}

/** Seats of the footprint pieces of a building on the natural ground, as city3dScene seats it: what the ground is shaped to
 * (ui/urbanGroundShape.ts). */
export function buildingSeats(source: PlacedBuilding, ground: SeatGround, waterAt?: City3dHeight): PieceSeat[] {
  return silhouetteSeats(source, ground, waterAt);
}

/** A card opened from the source scene can read the seated facade without retaining old meshes. */
const facades = new WeakMap<PlacedBuilding, WeakRef<PlacedBuilding>>();
export const streetBuilding = (source: PlacedBuilding) => facades.get(source)?.deref();

export function city3dScene(scene: PlacementBatch, options: City3dSceneOptions = {}): PlacementBatch {
  // Thousands of full tree meshes exceed the page's 4 GB and kill it (elven 10k).
  const lightTrees = scene.buildings.filter(hasTreeDwelling).length > LIGHT_TREES_FROM;
  const { heightAt, waterAt, ground } = options;
  const buildings = scene.buildings.map(source => withRoleModel(source, silhouetteBuilding(source, heightAt, waterAt, lightTrees, options.terraces ?? true, ground, options.deferRoofs)));
  if (heightAt) buildings.forEach((b, i) => facades.set(scene.buildings[i], new WeakRef(b)));
  return { ...scene, materials: [...(scene.materials ?? []), ...CITY3D_MATERIALS], buildings };
}
