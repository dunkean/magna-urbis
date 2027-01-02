/**
 * The meshes of a few houses next to the camera, made in another thread. The page sends the houses as the town raised them, already
 * seated: no relief, no town and no colour is needed to mesh them. They come back as the vertices the page would have made, written
 * in the colour slots it chose for them. Used by houseMeshers.ts (page), houseMesher.worker.ts.
 */
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { receivedRoof, sentRoof, type PackedRoof } from '../city3d/packedRoof';
import type { RoofMesh } from '../city3d/types';
import { neighbourhoodOf, seatAmong, type Party } from '../houseNeighbours';
import { drawingSet, houseSurfacesFrom, setHouseSurfaces, type HouseSurface } from '../houseSurfaceTexture';
import type { MaterialSlots } from '../../../../rust/bridge/housesContract';
import { isBuildingProjection, type Building3dVisual, type OverviewVolume } from '../urbanBuildingGeometry';
import type { UrbanBuildingAppearance } from '../urbanBuildingStyle';
import type { RoofMode } from '../roofMode';
import { blockPart, worldSeat, type BuildingBlock } from './buildingsBlocks';
import { indexBuildingPart, type BuildingPart } from './buildingsIndex';
import { BUILDING_STRIDE, buildingGround, buildingPainted, type BuildingPaint, type BuildingSeat } from './buildingsMesh';
import type { WorldRelief } from './contract';
import { FacadePanels, PANEL_STRIDE, type SentPanels } from './buildingsPanels';
import { BuildingColorSlots, type ColorSlot, type PaintTier } from './buildingsSlots';

/** What every house of a town is painted with, the same object from one task to the next. */
export interface HouseLook {
  appearance: UrbanBuildingAppearance;
  palette?: string;
  materials: { id: string; pattern: string }[];
  planRoofs?: boolean;
  exaggeration: number;
  scaleInShader: boolean;
  /** The effects ticked at each level (visualEffects.ts). */
  effects: [RoofMode, Record<string, boolean>][];
}
interface SentHouse {
  building: object;
  roofs: (PackedRoof | RoofMesh)[];
  /** The paint its town gives it, whose wear shows on its walls. */
  paint?: object;
  walls: Party[];
  beside: string;
}
export interface HouseTask {
  id: number;
  level: number;
  origin: [number, number];
  nearest: number;
  levels: number;
  houses: SentHouse[];
  slots: Uint32Array;
  /** The house drawings of the page, in its order. */
  surfaces: HouseSurface[];
}
/** To a worker. */
export type HouseRequest = { look: HouseLook } | { task: HouseTask };
/** From a worker; `error`: 'slots' when those given were not enough. */
export interface HouseReply {
  id: number;
  mesh?: HouseMesh;
  error?: string;
}
export interface HouseMesh {
  part: BuildingPart;
  panels: SentPanels;
  drawings: Uint32Array;
  slots: SentSlots;
  /** Drawings the page did not have yet, numbered after the `surfacesFrom` it had. */
  surfaces: HouseSurface[];
  surfacesFrom: number;
  ms: number;
}
/** The slots written, in the order of `HouseTask.slots`. */
interface SentSlots {
  /** The house, the volume whose materials it takes (-1 - n: `others[n]`), its raw material, and its flags. */
  house: Uint16Array;
  volume: Int16Array;
  raw: Uint16Array;
  flags: Uint16Array;
  normals: Float64Array;
  raws: string[];
  others: MaterialSlots[];
}

/** Whether a house can be meshed away from the page: it stands on its own ground. */
export const canLeave = (building: Building3dVisual): boolean => !isBuildingProjection(building) && Number.isFinite(buildingGround(building)) && !building.id.startsWith('city3d-');

export function sendHouse(building: PlacedBuilding, paint: BuildingPaint): SentHouse {
  const town = neighbourhoodOf(building),
    roofs: SentHouse['roofs'] = [],
    volumes = (building.volumes as OverviewVolume[]).map(volume => {
      roofs.push(sentRoof(volume));
      const { roof_mesh: _, ...plain } = volume;
      return plain;
    });
  return { building: { ...building, volumes }, roofs, paint: paint.look?.item(building.id)?.paint, walls: town?.party(building, 0) ?? [], beside: town?.beside(building) ?? '' };
}
function receiveHouse({ building, roofs, walls, beside }: SentHouse): PlacedBuilding {
  const house = building as PlacedBuilding;
  house.volumes.forEach((volume, i) => receivedRoof(volume, roofs[i]));
  seatAmong(house, walls, beside);
  return house;
}

/** A house asks for the ground around it only when it must stay on the page. */
const NO_RELIEF: WorldRelief = {
  width: 0,
  low: 0,
  high: 0,
  heightAt() {
    throw new Error('needs the relief');
  },
};
const SURFACES = ['roof', 'wall', 'yard'] as const satisfies readonly ColorSlot['surface'][],
  APERTURES = [undefined, 'door', 'window', 'entry', 'light'] as const,
  TIERS: readonly (PaintTier | undefined)[] = [undefined, 'near', 'far'];

function sendSlots(slots: BuildingColorSlots, houses: readonly PlacedBuilding[]): SentSlots {
  const count = slots.taken.length,
    out: SentSlots = { house: new Uint16Array(count), volume: new Int16Array(count), raw: new Uint16Array(count), flags: new Uint16Array(count), normals: new Float64Array(3 * count), raws: [], others: [] },
    raws = new Map<string, number>(),
    numbers = new Map(houses.map((house, i) => [house.id, i])),
    materials = new Map<MaterialSlots, number>();
  for (const house of houses) house.volumes.forEach((volume, i) => materials.has(volume.materials) || materials.set(volume.materials, i));
  slots.taken.forEach((index, i) => {
    const slot = slots.list[index]!;
    let volume = materials.get(slot.materials),
      raw = raws.get(slot.raw);
    if (volume === undefined) materials.set(slot.materials, (volume = -out.others.push(slot.materials)));
    if (raw === undefined) raws.set(slot.raw, (raw = out.raws.push(slot.raw) - 1));
    out.house[i] = numbers.get(slot.building.id)!;
    out.volume[i] = volume;
    out.raw[i] = raw;
    out.flags[i] = SURFACES.indexOf(slot.surface) + 4 * APERTURES.indexOf(slot.aperture) + 32 * TIERS.indexOf(slot.tier) + 128 * +slot.project + 256 * slot.share;
    out.normals.set(slot.normal, 3 * i);
  });
  return out;
}
/** Writes the slots of a mesh in those of the page, and gives back the ones it did not need. */
export function receiveSlots(slots: BuildingColorSlots, given: Uint32Array, houses: readonly Building3dVisual[], level: number, sent: SentSlots, paint: BuildingPaint): void {
  const painted = houses.map(house => buildingPainted(house, paint)),
    { normals } = sent;
  for (let i = 0; i < sent.house.length; i++) {
    const at = sent.house[i],
      building = painted[at],
      volume = sent.volume[i],
      flags = sent.flags[i],
      tier = TIERS[(flags >> 5) & 3];
    slots.adopt(houses[at], level, given[i], {
      building,
      surface: SURFACES[flags & 3],
      materials: volume < 0 ? sent.others[-1 - volume] : (houses[at] as PlacedBuilding).volumes[volume].materials,
      normal: [normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]],
      raw: sent.raws[sent.raw[i]],
      aperture: APERTURES[(flags >> 2) & 7],
      share: flags >> 8,
      project: !!(flags & 128),
      ...(tier ? { tier } : {}),
    });
  }
  slots.give(given.subarray(sent.house.length));
}

export function meshHouses(task: HouseTask, look: HouseLook): HouseMesh {
  const started = performance.now(),
    houses = task.houses.map(receiveHouse),
    paints = new Map(task.houses.map(({ building, paint }) => [(building as PlacedBuilding).id, paint])),
    slots = new BuildingColorSlots(task.slots),
    panels = new FacadePanels(1),
    drawings = drawingSet(),
    paint = {
      appearance: look.appearance,
      materials: look.materials,
      collectPalette: false,
      planRoofs: look.planRoofs,
      roofInk: true,
      yardStrips: true,
      snowAltitudes: { get: () => undefined },
      look: look.planRoofs ? { frame: { palette: look.palette }, item: (id: string) => ({ paint: paints.get(id) }) } : undefined,
      slots,
    } as unknown as BuildingPaint,
    block = { buildings: houses, origin: task.origin, yard: false, nearest: task.nearest, levels: task.levels } as unknown as BuildingBlock;
  setHouseSurfaces(task.surfaces);
  const data = blockPart(block, task.level, paint, worldSeat(NO_RELIEF, look.exaggeration, undefined, look.scaleInShader), 0, houses.length, panels, drawings),
    part = indexBuildingPart(data, 0);
  // The unique vertices alone.
  part.data = part.data.slice(0, part.unique * BUILDING_STRIDE);
  return {
    part,
    panels: { data: panels.data.slice(0, panels.count * PANEL_STRIDE), low: panels.low, high: panels.high },
    drawings,
    slots: sendSlots(slots, houses),
    surfaces: houseSurfacesFrom(task.surfaces.length),
    surfacesFrom: task.surfaces.length,
    ms: performance.now() - started,
  };
}
export const lookOf = (paint: BuildingPaint, seat: NonNullable<BuildingSeat['own']>, effects: HouseLook['effects']): HouseLook => ({
  appearance: structuredClone(paint.appearance),
  palette: paint.look?.frame.palette as string | undefined,
  materials: paint.materials.map(({ id, pattern }) => ({ id, pattern })),
  planRoofs: paint.planRoofs,
  ...seat,
  effects,
});
