import type { World } from '../gen/types';
import { packWorldPartitions } from './urbanPack';

export interface TownBatch {
  start: number;
  settlements: NonNullable<World['settlements']>;
  urban?: World['urban'];
  cities?: Record<string, unknown>;
}

// Each structured clone needs a contiguous serialization buffer, even when the binary packs
// themselves are transferable. Keep each town's projection and native snapshot in the same clone.
const BATCH_SIZE = 8;
export function sendTownBatches(world: World, send: (batch: TownBatch, transfer: ArrayBuffer[]) => void): World {
  const places = world.settlements;
  if (!places || places.length <= BATCH_SIZE || !places.some(place => place.urban)) return world;
  const cities = world.debug?.v2RustCities as Record<string, unknown> | undefined;
  const remaining = cities && { ...cities };
  let urban = world.urban;
  for (let start = 0; start < places.length; start += BATCH_SIZE) {
    const settlements = places.slice(start, start + BATCH_SIZE);
    const main = settlements.some(place => place.main);
    const snapshots = remaining && Object.fromEntries(settlements.filter(place => Object.hasOwn(remaining, place.key)).map(place => [place.key, remaining[place.key]]));
    if (remaining) for (const place of settlements) delete remaining[place.key];
    const packed = packWorldPartitions({ ...world, settlements, urban: main ? urban : undefined, debug: { v2RustCities: snapshots } });
    send({ start, settlements: packed.world.settlements, urban: packed.world.urban, cities: packed.world.debug.v2RustCities }, packed.transfer);
    if (main) urban = undefined;
  }
  return { ...world, settlements: [], urban, ...(remaining ? { debug: { ...world.debug, v2RustCities: remaining } } : {}) };
}

// Generation shares immutable physical fields. Keep replacements (including named rivers and
// the new city ground) on the wire, and refer only to fields present in this exact request.
export function packResultTerrain(world: World, base?: World): { world: World; reusedTerrain?: string[] } {
  if (!base) return { world };
  const terrain = { ...world.terrain };
  const reusedTerrain = [];
  for (const key of Object.keys(terrain) as (keyof typeof terrain)[]) {
    if (terrain[key] && typeof terrain[key] === 'object' && terrain[key] === base.terrain[key]) {
      reusedTerrain.push(key);
      delete terrain[key];
    }
  }
  return { world: { ...world, terrain }, reusedTerrain };
}

/** Reassemble only at the final message. Cancelled or failed runs discard their pending batches. */
export function restoreWorldResult(world: World, batches?: TownBatch[], reusedTerrain?: string[], base?: World): World {
  if (reusedTerrain?.length) {
    if (!base) throw new Error('Missing input terrain for city generation.');
    for (const key of reusedTerrain) Object.assign(world.terrain, { [key]: base.terrain[key as keyof World['terrain']] });
  }
  for (const batch of batches ?? []) {
    if (!world.settlements || batch.start !== world.settlements.length) throw new Error('Incomplete town generation result.');
    world.settlements.push(...batch.settlements);
    if (batch.urban) world.urban = batch.urban;
    if (batch.cities) Object.assign(world.debug!.v2RustCities as object, batch.cities);
  }
  return world;
}
