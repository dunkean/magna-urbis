import type { TownGrowth, V2Settings } from '../contracts';
import { seedRoot } from '../../../../rust/bridge/generationSeed';
import { appendLeg, endpoints, historyAt, withEvent } from '../townTimeline';
import { validTownGrowth } from '../townGrowth';
import type { ExternalCityHints } from './types';

/** Explicit continuation of the open single-burg project. Never import new
 * terrain, placement or generator controls when recording a later census. */
export function continueBurg(settings: V2Settings, current: { population: number; culture: string }, hints: ExternalCityHints): TownGrowth {
  if (hints.source !== 'azgaar-burg' || !hints.seed || seedRoot(settings.options.seed) !== hints.seed) throw new Error('The incoming burg must have the same seed as the open project.');
  const saved = settings.urban?.local?.main?.growth;
  const n = hints.population;
  if (!n || !Number.isInteger(n)) throw new Error('Supply a whole population in people.');
  if (saved && ((saved.leg ?? 0) !== (saved.legs?.length ?? 0) || historyAt(saved).population !== endpoints(saved).at(-1))) throw new Error('Apply the last stage before extending this history.');
  let recipe = saved ? (n === current.population ? saved : appendLeg(saved, n)) : { from: current.population, target: n };
  if (!validTownGrowth(recipe)) throw new Error('A first history needs two different populations.');
  if (hints.culture && hints.culture !== current.culture) {
    // At the start of the new interval so its new streets follow the new culture.
    recipe = withEvent(recipe, { kind: 'culture', culture: hints.culture, leg: recipe.leg ?? 0, population: current.population });
  }
  return recipe;
}
