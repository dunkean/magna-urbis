/**
 * The building volume under a pixel of a tilted view, on the CPU and only on a click: the ray of the pixel
 * (camera.ts `pixelRay`) against the boxes of the building blocks (buildingsBlocks.ts), nearest first, then against the
 * boxes of the buildings of the blocks it enters. The boxes are those the volumes are drawn in (heights as drawn,
 * times the frame's rise), so a click on a roof or a wall finds its building; a box is a little larger than its
 * building, which is what a click wants. A structure of several pieces (street and harbour furniture, a run of wall, a
 * bridge) is picked by the box of each piece: one box around them all would cover half a town. Lot boundaries are not picked. The caller compares the distance with the
 * ground's on the same ray (camera.ts `groundHit`): a building behind a hill is not picked.
 */
import { isBuildingProjection, type Building3dVisual } from '../urbanBuildingGeometry';
import { buildingBounds, buildingGround, type BuildingBounds } from './buildingsMesh';
import { CRAFTED_BLOCK_MARGIN } from '../craftedMassingBounds';
import { buildingSpan, type BuildingBlock } from './buildingsBlocks';
import type { WorldRelief } from './contract';

/** Where the ray from `o` along `d` enters the box: its `t` (0 when it starts inside), Infinity when it misses it. */
export function rayBox(o: ArrayLike<number>, d: ArrayLike<number>, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): number {
  let near = 0,
    far = Infinity;
  const slab = (origin: number, direction: number, low: number, high: number): boolean => {
    if (Math.abs(direction) < 1e-12) return origin >= low && origin <= high;
    let a = (low - origin) / direction,
      b = (high - origin) / direction;
    if (a > b) [a, b] = [b, a];
    near = Math.max(near, a);
    far = Math.min(far, b);
    return near <= far;
  };
  return slab(o[0], d[0], minX, maxX) && slab(o[1], d[1], minY, maxY) && slab(o[2], d[2], minZ, maxZ) ? near : Infinity;
}

export interface BuildingPick {
  building: Building3dVisual;
  /** Along the ray's direction, as `rayBox`. */
  t: number;
  /** The piece the ray meets, of a structure made of several. */
  piece?: Building3dVisual['footprint'][number];
}

/** Metres added around a piece: a post or a bollard is thinner than a click. */
const PIECE_MARGIN = 0.4;
/** The pieces of a structure that stands on the relief in several places, with their own heights; undefined for a building. */
function piecesOf(building: Building3dVisual): { shape: Building3dVisual['footprint'][number]; height: number }[] | undefined {
  if (building.footprint.length < 2 || Number.isFinite(buildingGround(building)) || isBuildingProjection(building)) return undefined;
  const heights = new Map<unknown, number>();
  let tallest = 0;
  for (const volume of building.volumes) {
    let low = volume.z_m,
      high = volume.z_m + volume.wall_height_m;
    for (const { z } of volume.roof_mesh.vertices) {
      low = Math.min(low, z);
      high = Math.max(high, z);
    }
    tallest = Math.max(tallest, high - low);
    for (const shape of volume.footprint) heights.set(shape, high - low);
  }
  return building.footprint.map(shape => ({ shape, height: heights.get(shape) ?? tallest }));
}

const span: [number, number] = [0, 0];
/** The building first met by the ray from `origin` along `direction` (map metres, z as drawn) before `limit`, among
 * those `accept` takes. `rise`: the share of the relief the frame shows (FrameCamera.rise). */
export function pickBuilding(
  blocks: readonly BuildingBlock[],
  origin: ArrayLike<number>,
  direction: ArrayLike<number>,
  rise: number,
  relief: WorldRelief,
  exaggeration: number,
  limit: number,
  accept: (building: Building3dVisual) => boolean,
  crafted = false,
): BuildingPick | undefined {
  const entered: { block: BuildingBlock; t: number }[] = [];
  const margin = crafted ? CRAFTED_BLOCK_MARGIN : 0;
  for (const block of blocks) {
    if (block.yard || !block.buildings.length) continue;
    const t = rayBox(origin, direction, block.minX - margin, block.minY - margin, block.low * rise, block.maxX + margin, block.maxY + margin, (block.high + margin) * rise);
    if (t < limit) entered.push({ block, t });
  }
  entered.sort((a, b) => a.t - b.t);
  let best: BuildingPick | undefined;
  for (const { block, t: entry } of entered) {
    if (best && entry >= best.t) break;
    for (const building of block.buildings) {
      const box = buildingBounds(building, crafted);
      buildingSpan(building, box, relief, exaggeration, span);
      const t = rayBox(origin, direction, box[0], box[1], span[0] * rise, box[3], box[4], span[1] * rise);
      if (!(t < limit && (!best || t < best.t)) || !accept(building)) continue;
      const pieces = piecesOf(building);
      if (!pieces) best = { building, t };
      else
        for (const { shape, height } of pieces) {
          const around: BuildingBounds = [Infinity, Infinity, 0, -Infinity, -Infinity, height];
          for (const { x, y } of shape.outer) {
            around[0] = Math.min(around[0], x - PIECE_MARGIN);
            around[1] = Math.min(around[1], y - PIECE_MARGIN);
            around[3] = Math.max(around[3], x + PIECE_MARGIN);
            around[4] = Math.max(around[4], y + PIECE_MARGIN);
          }
          buildingSpan(building, around, relief, exaggeration, span);
          const near = rayBox(origin, direction, around[0], around[1], span[0] * rise, around[3], around[4], span[1] * rise);
          if (near < limit && (!best || near < best.t)) best = { building, t: near, piece: shape };
        }
    }
  }
  return best;
}
