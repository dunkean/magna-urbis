/**
 * The building volume under a pixel of a tilted view, on the CPU and only on a click: the ray of the pixel
 * (camera.ts `pixelRay`) against the boxes of the building blocks (buildingsBlocks.ts), nearest first, then against the
 * buildings of the blocks it enters: their box, then their plan raised to the heights they are drawn at (times the
 * frame's rise). A box alone took the ground beside a slanted house, and half the town for the bank of a moat around it.
 * A structure on the terrain (street and harbour furniture, a run of wall, a bridge) stands at each place on the ground
 * drawn there. Lot boundaries are not picked. The caller compares the distance with the ground's on the same ray
 * (camera.ts `groundHit`): a building behind a hill is not picked.
 */
import { isBuildingProjection, type Building3dVisual } from '../urbanBuildingGeometry';
import { buildingBounds, buildingGround, type BuildingBounds } from './buildingsMesh';
import { CRAFTED_BLOCK_MARGIN } from '../craftedMassingBounds';
import { blockHigh, blockLow, buildingSpan, type BuildingBlock } from './buildingsBlocks';
import type { WorldRelief } from './contract';
import { pointInRing } from '../../gen/geo/poly';

const hitRange: [number, number] = [0, 0];
/** Where the ray from `o` along `d` enters the box: its `t` (0 when it starts inside), Infinity when it misses it.
 * `out`: where it enters and leaves. */
export function rayBox(o: ArrayLike<number>, d: ArrayLike<number>, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, out = hitRange): number {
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
  if (!(slab(o[0], d[0], minX, maxX) && slab(o[1], d[1], minY, maxY) && slab(o[2], d[2], minZ, maxZ))) return Infinity;
  out[0] = near;
  out[1] = far;
  return near;
}

export interface BuildingPick {
  building: Building3dVisual;
  /** Along the ray's direction, as `rayBox`. */
  t: number;
  /** The piece of its footprint the ray meets. */
  piece: Shape;
}

type Shape = Building3dVisual['footprint'][number];
/** Metres added around a small piece, and the side (m) under which it is one: a post or a bollard is thinner than a click. */
const PIECE_MARGIN = 0.4,
  SMALL_PIECE = 3;
/** Step (m, in plan) along the ray over a structure whose ground rises and falls. */
const GROUND_STEP = 0.75;

/** The parts of the ray between `from` and `to` whose plan lies in the shape, as pairs of `t`. */
function planCrossings(o: ArrayLike<number>, d: ArrayLike<number>, shape: Shape, from: number, to: number): number[] {
  const cuts = [from, to],
    rings = [shape.outer, ...(shape.holes ?? [])];
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j],
        ex = ring[i].x - a.x,
        ey = ring[i].y - a.y,
        det = d[0] * ey - d[1] * ex;
      if (Math.abs(det) < 1e-12) continue;
      const t = ((a.x - o[0]) * ey - (a.y - o[1]) * ex) / det,
        s = ((a.x - o[0]) * d[1] - (a.y - o[1]) * d[0]) / det;
      if (s >= 0 && s <= 1 && t > from && t < to) cuts.push(t);
    }
  cuts.sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    // Told by its middle: the ray often starts on the very edge of a house square to its box.
    const t = (cuts[i] + cuts[i + 1]) / 2,
      p = { x: o[0] + d[0] * t, y: o[1] + d[1] * t };
    if (rings.reduce((inside, ring) => inside !== pointInRing(ring, p), false)) out.push(cuts[i], cuts[i + 1]);
  }
  return out;
}

/** The heights of a structure above the ground drawn under it, by piece of its footprint. */
function heightsOverGround(building: Building3dVisual, relief: WorldRelief, exaggeration: number): (shape: Shape) => readonly [number, number] {
  const unit = exaggeration > 0 ? 1 / exaggeration : 1,
    byShape = new Map<unknown, [number, number]>(),
    all: [number, number] = [Infinity, -Infinity];
  if (!isBuildingProjection(building))
    for (const volume of building.volumes) {
      const own: [number, number] = [Infinity, -Infinity];
      for (const p of volume.roof_mesh.vertices) {
        const over = p.z - relief.heightAt(p.x, p.y) * unit;
        own[0] = Math.min(own[0], over);
        own[1] = Math.max(own[1], over);
      }
      if (own[0] > own[1]) [own[0], own[1]] = [0, volume.wall_height_m];
      // Walls under the mesh (a roof alone) reach down to the ground.
      own[0] = Math.min(own[0], 0);
      all[0] = Math.min(all[0], own[0]);
      all[1] = Math.max(all[1], own[1]);
      for (const shape of volume.footprint) byShape.set(shape, own);
    }
  return shape => byShape.get(shape) ?? (all[0] <= all[1] ? all : [0, 0]);
}

const span: [number, number] = [0, 0],
  pieceRange: [number, number] = [0, 0];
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
  blockScale = 1,
): BuildingPick | undefined {
  const entered: { block: BuildingBlock; t: number }[] = [];
  const margin = crafted ? CRAFTED_BLOCK_MARGIN : 0;
  for (const block of blocks) {
    if (block.yard || !block.buildings.length) continue;
    const t = rayBox(origin, direction, block.minX - margin, block.minY - margin, blockLow(block, blockScale) * rise, block.maxX + margin, block.maxY + margin, (blockHigh(block, blockScale) + margin) * rise);
    if (t < limit) entered.push({ block, t });
  }
  entered.sort((a, b) => a.t - b.t);
  let best: BuildingPick | undefined;
  for (const { block, t: entry } of entered) {
    if (best && entry >= best.t) break;
    for (const building of block.buildings) {
      const box = buildingBounds(building, crafted);
      buildingSpan(building, box, relief, exaggeration, span);
      const t = rayBox(origin, direction, box[0], box[1], span[0] * rise, box[3], box[4], span[1] * rise),
        far = hitRange[1];
      if (!(t < limit && (!best || t < best.t)) || !accept(building)) continue;
      const take = (near: number, piece: Shape): void => {
        if (near < limit && (!best || near < best.t)) best = { building, t: near, piece };
      };
      if (Number.isFinite(buildingGround(building))) {
        // The eaves count with the walls: whichever of the two plans the ray enters first.
        for (const surface of new Set([building.footprint, building.roof_footprint]))
          surface.forEach((shape, i) => {
            const [near] = planCrossings(origin, direction, shape, t, far);
            if (near !== undefined) take(near, building.footprint[i] ?? building.footprint[0]);
          });
        continue;
      }
      const heights = heightsOverGround(building, relief, exaggeration);
      for (const shape of building.footprint) {
        const around: BuildingBounds = [Infinity, Infinity, 0, -Infinity, -Infinity, 0];
        for (const { x, y } of shape.outer) {
          around[0] = Math.min(around[0], x);
          around[1] = Math.min(around[1], y);
          around[3] = Math.max(around[3], x);
          around[4] = Math.max(around[4], y);
        }
        const [low, high] = heights(shape),
          margin = Math.max(around[3] - around[0], around[4] - around[1]) < SMALL_PIECE ? PIECE_MARGIN : 0,
          near = rayBox(origin, direction, around[0] - margin, around[1] - margin, -Infinity, around[3] + margin, around[4] + margin, Infinity, pieceRange);
        if (!(near < Math.min(limit, far))) continue;
        const parts = margin ? [pieceRange[0], Math.min(pieceRange[1], limit)] : planCrossings(origin, direction, shape, near, Math.min(pieceRange[1], limit)),
          plan = Math.hypot(direction[0], direction[1]);
        for (let i = 0; i < parts.length; i += 2) {
          const steps = Math.max(1, Math.ceil(((parts[i + 1] - parts[i]) * plan) / GROUND_STEP));
          for (let k = 0; k <= steps; k++) {
            const at = parts[i] + ((parts[i + 1] - parts[i]) * k) / steps,
              ground = relief.heightAt(origin[0] + direction[0] * at, origin[1] + direction[1] * at),
              z = origin[2] + direction[2] * at;
            if (z < (ground + low) * rise || z > (ground + high) * rise) continue;
            take(at, shape);
            i = parts.length;
            break;
          }
        }
      }
    }
  }
  return best;
}
