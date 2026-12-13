/**
 * What the ground look reads from the towns (passes/pass.ts PassInput.townGround): the ground bake depends on the towns
 * only through their occupation (footprints, circulation, structural surfaces, streets, parcels: displayForest.ts
 * v2BuildingOccupation) and, in the underdark, through the settlements that light it (underdarkSceneLook townGlow).
 *
 * A local edit that kept every occupied surface (localEditRegion.ts localOccupationRegions → []) keeps the revision of the
 * world it was made from: a roof, storey, material or variant change on a kept footprint does not run the terrain look,
 * its occupation merge or the water vectors it invalidates. The city pass still follows every city revision.
 */
import type { World } from '../../gen/types';
import { isUnderdarkBiome } from '../../gen/biomes';
import { localOccupationRegions } from '../localEditRegion';
import type { SceneRevisions } from '../renderScene';

const townGrounds = new WeakMap<World, string>();

export function townGroundRevision(previous: World | undefined, world: World, revisions: Pick<SceneRevisions, 'cities' | 'settlements'>): string {
  const held = townGrounds.get(world);
  if (held !== undefined) return held;
  const before = previous && previous !== world ? townGrounds.get(previous) : undefined;
  const occupation = before !== undefined && !isUnderdarkBiome(world.options?.biome) ? localOccupationRegions(previous, world) : undefined;
  const revision = before !== undefined && occupation && !occupation.length ? before : JSON.stringify([revisions.cities, revisions.settlements]);
  townGrounds.set(world, revision);
  return revision;
}
