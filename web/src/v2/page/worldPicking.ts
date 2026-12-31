/**
 * Picking on the map with one camera: what a click selects at a pixel, in the top view or tilted, as world
 * coordinates and the town building the inspectors expect. The top view keeps the 2D mapping and the footprint test
 * (`buildingAt`); a tilted view takes the camera's ray: the building volume in front of the ground (render/world/
 * buildingsPick.ts), else the ground point under the pixel. Called by toolbar.ts for the map click.
 */
import type { UrbanBuilding, Vec2, World } from '../../gen/types';
import { inscribed } from '../../gen/geo/poly';
import { buildingAt, buildingOrigin, townUrban } from '../edits';
import type { PageState } from './contract';

type TownBuilding = { settlement: string; index: number; building: UrbanBuilding };
type NativeBuilding = UrbanBuilding & { nativeId?: string };

/** What a click on the map means: the point under the pixel (on the volume's box when one stands in front of the
 * ground), the town building of that volume, a point inside the volume's footprint (`site`: the lot, block, quarter and
 * town the building stands in, wherever the ray met its box) and the metres a pixel spans there. */
export interface MapPoint {
  point: Vec2;
  building?: TownBuilding;
  site?: Vec2;
  metresPerPixel: number;
}

/** The id of the volume that stands for a town building in the tilted view: the native building's (`nativeId`).
 * Buildings of the other engines have no volume. */
export const buildingVolumeId = (building: UrbanBuilding): string | undefined => (building as NativeBuilding).nativeId ?? buildingOrigin(building)?.copyVolume;

// A native building can have several projected roof polygons. A pick
// identifies a single polygon, but the outline belongs to the whole house.
export function buildingRings(world: World | null | undefined, hit: TownBuilding) {
  const id = buildingVolumeId(hit.building);
  const pieces = world && id && townUrban(world, hit.settlement)?.buildings.filter(b => buildingVolumeId(b) === id);
  return (pieces && pieces.length ? pieces : [hit.building]).flatMap(b => [b.poly, ...(b.courtyards ?? [])]);
}

/** The town buildings by the id their volume carries. */
function townBuildingsById(world: World): Map<string, TownBuilding> {
  const byId = new Map<string, TownBuilding>();
  for (const settlement of world.settlements ?? []) {
    const urban = townUrban(world, settlement.key);
    urban?.buildings.forEach((building, index) => {
      const id = buildingVolumeId(building);
      if (id !== undefined && !byId.has(id)) byId.set(id, { settlement: settlement.key, index, building });
    });
  }
  return byId;
}

/** A point well inside a footprint (its pole of inaccessibility), even for an L or a ring. */
const inside = (outer: Vec2[], holes: Vec2[][] = []): Vec2 => inscribed(outer, holes, 0.25).c;

/** Beyond this (m) the middle of a clicked piece no longer says where the click was. */
const PIECE_REACH = 40;

/** What the map shows under the CSS pixel (sx, sy) of a `w` x `h` map. Every volume stops the ray; its town building is
 * the one with its id, else the one whose footprint holds the volume's (a volume of another id over a town lot).
 * Undefined when the pixel shows no ground. */
export function pickOnMap(state: PageState, sx: number, sy: number, w: number, h: number): MapPoint | undefined {
  const world = state.world;
  if (!world) return undefined;
  const picked = state.client.pickAt(sx, sy, w, h);
  if (!picked) return undefined;
  const point = { x: picked.x, y: picked.y },
    volume = picked.building,
    metresPerPixel = picked.metresPerPixel;
  if (!volume) return { point, metresPerPixel };
  const shape = picked.piece ?? volume.footprint.find(polygon => polygon.outer.length >= 3),
    middle = shape ? inside(shape.outer, shape.holes) : point,
    // A run of wall or the bank of a moat goes on far from the click: the place meant is where it was clicked.
    under = Math.hypot(middle.x - point.x, middle.y - point.y) > PIECE_REACH ? point : middle,
    at = buildingAt(world, middle) ?? undefined,
    // One volume may hold several houses of the plan: the one under the clicked piece, not the first of them.
    building = at && buildingVolumeId(at.building) === volume.id ? at : (townBuildingsById(world).get(volume.id) ?? at);
  return { point, building, site: building ? inside(building.building.poly, building.building.courtyards) : under, metresPerPixel };
}
