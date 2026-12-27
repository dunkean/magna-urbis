/**
 * The trees of the farmsteads (the orchard of the lot and its hedge row): one list for the crowns painted flat on the lot
 * (farmRoofs.ts, scene.ts) and for the standing trees of the tilted view (terrain3dTrees.ts, world/paintedTrees3d.ts), so
 * that a tree stands exactly on its painted crown, which leaves the ground when it does (gpu/contract.ts SHEET_TREES_BEGIN).
 */
import type { Vec2 } from '../gen/core/geom';
import type { Farmstead } from '../gen/types';

export interface FarmTree extends Vec2 {
  radius: number;
  /** Two draws of the tree in 0..1: its tint and its shape. */
  tint: number;
  shape: number;
}

/** Widest painted crown with its shadow, from its root (m). */
const REACH = 5;
const CELL = 96;

/** A stable draw in 0..1 for item `b` of farm `a`. */
export const unit = (a: number, b: number, salt: number): number => {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ salt;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (((h ^ (h >>> 13)) >>> 8) & 0xffff) / 0xffff;
};

type Place = Pick<Farmstead, 'pos'>;
/** A farm is known by its place, never by its rank on the map: the others keep their look, their trees and their volumes when one is removed. */
export const farmId = ({ pos }: Place): string => `farm:${Math.round(pos.x * 10)},${Math.round(pos.y * 10)}`;
export const farmSeed = ({ pos }: Place): number => Math.imul(Math.round(pos.x * 10), 0x9e3779b1) ^ Math.imul(Math.round(pos.y * 10), 0x85ebca6b);

/** The trees of a farm. Neither a grid nor one size: each stands a little off its mark. */
export const farmTrees = (farmstead: Pick<Farmstead, 'trees' | 'pos'>, farm = farmSeed(farmstead)): FarmTree[] =>
  (farmstead.trees ?? []).map((mark, tree) => ({ x: mark.x + 1.2 * (unit(farm, tree, 2) - 0.5), y: mark.y + 1.2 * (unit(farm, tree, 3) - 0.5), radius: 1.7 + 1.2 * unit(farm, tree, 1), tint: unit(farm, tree, 4), shape: unit(farm, tree, 5) }));

/** The farm trees of a map, by block. */
export class FarmTreeIndex {
  private readonly cells = new Map<number, FarmTree[]>();
  readonly key: string;
  constructor(farmsteads: readonly Farmstead[]) {
    let hash = 0x811c9dc5,
      count = 0;
    for (const farmstead of farmsteads)
      for (const tree of farmTrees(farmstead)) {
        const key = Math.floor(tree.y / CELL) * 65536 + Math.floor(tree.x / CELL),
          cell = this.cells.get(key);
        if (cell) cell.push(tree);
        else this.cells.set(key, [tree]);
        for (const value of [tree.x, tree.y, tree.radius]) hash = Math.imul(hash ^ Math.round(value * 100), 0x01000193);
        count++;
      }
    this.key = `${count}:${hash >>> 0}`;
  }

  /** The trees rooted in [minX, maxX) x [minY, maxY), in a stable order. */
  *in(minX: number, minY: number, maxX: number, maxY: number): Generator<FarmTree> {
    if (!this.cells.size) return;
    for (let y = Math.floor(minY / CELL); y <= Math.floor(maxY / CELL); y++)
      for (let x = Math.floor(minX / CELL); x <= Math.floor(maxX / CELL); x++) for (const tree of this.cells.get(y * 65536 + x) ?? []) if (tree.x >= minX && tree.y >= minY && tree.x < maxX && tree.y < maxY) yield tree;
  }

  /** A painted crown reaches the rectangle. */
  meets(minX: number, minY: number, maxX: number, maxY: number): boolean {
    return !this.in(minX - REACH, minY - REACH, maxX + REACH, maxY + REACH).next().done;
  }
}

const indexes = new WeakMap<readonly Farmstead[], FarmTreeIndex>();
/** The index of a published list of farmsteads, made once. */
export function farmTreeIndex(farmsteads: readonly Farmstead[] | undefined): FarmTreeIndex | undefined {
  if (!farmsteads?.length) return;
  let index = indexes.get(farmsteads);
  if (!index) indexes.set(farmsteads, (index = new FarmTreeIndex(farmsteads)));
  return index;
}
