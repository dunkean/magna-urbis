import { cleanSettlementName } from '../options';
import type { World } from '../types';
import { setSettlementName } from '.';

/**
 * Names typed by the user (list mode) replace the generated toponyms in the labels, the cartouche and the derived
 * landmark names ("<town> Castle"). Applied after naming, so no other name or random stream moves.
 */
export function applyNameOverrides(world: World): void {
  const o = world.options,
    names = world.names;
  if (o.workflow !== 'list' || !names || !world.settlements || !o.settlements || typeof o.settlements !== 'object' || !('list' in o.settlements)) return;
  const specs = o.settlements.list;
  // the same keys as the planner: the first entry is the main settlement, then `key` or the list index
  const byKey = new Map(specs.map((spec, k) => [k === 0 ? 'main' : (spec.key ?? String(k)), spec]));
  for (const s of world.settlements) {
    const name = cleanSettlementName(byKey.get(s.main ? 'main' : s.key)?.name);
    if (!name) continue;
    setSettlementName(world, s.main ? 'main' : s.key, name);
  }
}
