import type { Partition } from '../../../rust/bridge/urban';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import { builtOutcomeSource, createBuiltOutcomeBalance } from '../../../rust/bridge/urbanBuiltBalance';

export function reconcileCompactBuiltBalance(partitions: readonly Partition[], scene: PlacementBatch): Partition[] {
  const balance = createBuiltOutcomeBalance(partitions);
  balance.append(scene);
  return balance.complete(builtOutcomeSource(scene));
}
