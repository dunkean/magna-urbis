/**
 * Retain the previous composition's meshes by their ordered producer inputs and the ground actually sampled.
 * The world compositor publishes immutable ground tiles. Other hosts can supply arbitrary height callbacks,
 * including closures whose answer changes in place, so their samples are checked by value.
 */
import { runSteps } from '../runSteps';
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { SHAPE_BLOCK } from '../world/groundShape';
import { sameNaturalGround, sameReliefFrame, type TerrainHeights } from '../world/heights';
import type { City3dHeight } from './types';
import type { WallPieces } from './walls';

const WORLD_GROUND = Symbol('world ground');
type Height = City3dHeight & { [WORLD_GROUND]?: TerrainHeights };
/** Real metres from the world's immutable natural relief plus its current levelled ground. */
export function city3dWorldHeight(terrain: TerrainHeights): Height {
  const scale = terrain.exaggeration > 0 ? 1 / terrain.exaggeration : 1;
  return Object.assign((x: number, y: number) => terrain.groundAt(x, y) * scale, { [WORLD_GROUND]: terrain });
}

type Build = (heightAt?: City3dHeight, pieces?: WallPieces) => PlacedBuilding[];
type Batch = (key: string, inputs: readonly unknown[], heightAt: Height | undefined, build: Build) => PlacedBuilding[];
type Tile = Float32Array | undefined;
/** A ground tile read by a batch, and the points it read there (x, y, height in turn). */
interface ReadTile {
  tile: Tile;
  samples: number[];
}
interface WorldGround {
  terrain: TerrainHeights;
  /** The natural heights read (TerrainHeights.data). */
  relief: Float32Array;
  side: number;
  tiles: Map<number, ReadTile>;
}
interface Entry {
  inputs: readonly unknown[];
  hasHeight: boolean;
  samples: number[];
  world?: WorldGround;
  /** Its pieces, for the same inputs on another ground. */
  pieces: WallPieces;
  buildings: PlacedBuilding[];
}
const sideOf = (terrain: TerrainHeights): number => terrain.shape?.side ?? Math.max(1, Math.ceil(terrain.width / SHAPE_BLOCK));
const tileOf = (terrain: TerrainHeights, key: number): Tile => terrain.shape?.ground[terrain.shape.index[key]];

function sameSamples(samples: readonly number[], at: City3dHeight): boolean {
  for (let i = 0; i < samples.length; i += 3) if (!Object.is(samples[i + 2], at(samples[i], samples[i + 1]))) return false;
  return true;
}

function sameGround(entry: Entry, at: Height | undefined, equalTiles: WeakMap<Float32Array, Float32Array>): boolean {
  const terrain = at?.[WORLD_GROUND];
  if (entry.hasHeight !== !!at || !entry.world !== !terrain) return false;
  if (entry.world && terrain) {
    const { world } = entry,
      { side } = world;
    if (side !== sideOf(terrain) || !sameReliefFrame(world.terrain, terrain)) return false;
    for (const [key, { tile: previous, samples }] of world.tiles) {
      const tile = tileOf(terrain, key),
        x = (key % side) * SHAPE_BLOCK,
        y = Math.floor(key / side) * SHAPE_BLOCK;
      const natural = sameNaturalGround(world.relief, terrain, x, y, x + SHAPE_BLOCK, y + SHAPE_BLOCK);
      if (natural && (tile === previous || (previous && tile && equalTiles.get(previous) === tile))) continue;
      if (natural && previous && tile && tile.length === previous.length && tile.every((z, i) => Object.is(z, previous[i]))) {
        equalTiles.set(previous, tile);
        continue;
      }
      // A tile is wide: a house levelled in it leaves the ground of the walls that cross it.
      if (!sameSamples(samples, at)) return false;
    }
    for (const [key, read] of world.tiles) read.tile = tileOf(terrain, key);
    world.terrain = terrain;
    world.relief = terrain.data;
  } else if (at) {
    return sameSamples(entry.samples, at);
  }
  return true;
}

function buildEntry(inputs: readonly unknown[], at: Height | undefined, build: Build, pieces: WallPieces): Entry {
  const terrain = at?.[WORLD_GROUND],
    samples: number[] = [];
  const world = terrain && { terrain, relief: terrain.data, side: sideOf(terrain), tiles: new Map<number, ReadTile>() };
  const sample =
    at &&
    ((x: number, y: number) => {
      const z = at(x, y);
      if (world) {
        // GroundShape interpolates four nodes in this one tile, including at its shared edges.
        const bx = Math.floor(x / SHAPE_BLOCK),
          by = Math.floor(y / SHAPE_BLOCK);
        if (bx >= 0 && by >= 0 && bx < world.side && by < world.side) {
          const key = by * world.side + bx;
          let read = world.tiles.get(key);
          if (!read) world.tiles.set(key, (read = { tile: tileOf(world.terrain, key), samples: [] }));
          read.samples.push(x, y, z);
        }
      } else samples.push(x, y, z);
      return z;
    });
  return { inputs, hasHeight: !!at, world, samples, pieces, buildings: build(sample, pieces) };
}

export class SeatedMeshes {
  private entries = new Map<string, Entry>();

  clear(): void {
    this.entries.clear();
  }

  /** Only install a complete set. Removed batches disappear and an interrupted producer leaves the previous set usable. */
  static compose(reuse: SeatedMeshes | undefined, compose: (batch: Batch) => PlacedBuilding[]): PlacedBuilding[] {
    return runSteps(
      this.composeSteps(reuse, function* (batch) {
        return compose(batch);
      }),
    );
  }

  static *composeSteps(reuse: SeatedMeshes | undefined, compose: (batch: Batch) => Generator<void, PlacedBuilding[]>): Generator<void, PlacedBuilding[]> {
    if (!reuse) return yield* compose((_key, _inputs, at, build) => build(at));
    const next = new Map<string, Entry>(),
      equalTiles = new WeakMap<Float32Array, Float32Array>();
    const result = yield* compose((key, inputs, at, build) => {
      let entry = reuse.entries.get(key);
      const same = !!entry && inputs.length === entry.inputs.length && entry.inputs.every((previous, i) => Object.is(previous, inputs[i]));
      // A copy: an interrupted producer leaves the previous pieces as they were.
      if (!entry || !same || !sameGround(entry, at, equalTiles)) entry = buildEntry(inputs, at, build, new Map(same ? entry!.pieces : []));
      next.set(key, entry);
      return entry.buildings;
    });
    reuse.entries = next;
    return result;
  }
}
