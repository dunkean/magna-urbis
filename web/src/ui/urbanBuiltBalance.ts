import type { Partition } from '../../../rust/bridge/urban';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import { builtOutcomeSource, createBuiltOutcomeBalance } from '../../../rust/bridge/urbanBuiltBalance';
import { iterateUrbanBuildingChunks, type BuildingChunkBackend } from './urbanBuildingChunkStore';

export function reconcileCompactBuiltBalance(partitions: readonly Partition[], scene: PlacementBatch): Partition[] {
  const balance = createBuiltOutcomeBalance(partitions);
  balance.append(scene);
  return balance.complete(builtOutcomeSource(scene));
}

/** Restores from authenticated native chunks too. No detail realization, plan
 * unpack, full-city accumulator or capacity from cartographic projections. */
export async function reconcileColdBuiltBalance(partitions: readonly Partition[], backend: BuildingChunkBackend, sceneId: string, cancelled?: () => boolean): Promise<Partition[]> {
  const balance = createBuiltOutcomeBalance(partitions);
  const manifest = await backend.manifest(sceneId);
  if (!manifest) throw new Error('Retained balance source is absent.');
  for await (const delta of iterateUrbanBuildingChunks(backend, sceneId, { maxChunkBytes: 64 * 1024 * 1024, cancelled })) balance.append(delta);
  return balance.complete(manifest.fingerprint);
}
