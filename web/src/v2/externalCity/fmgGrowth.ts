import type { TownGrowth } from '../contracts';
import { validTownGrowth } from '../townGrowth';

/** FMG supplies the displayed population. A fixed target keeps the same
 * site, culture, relief and main burg when browsing several populations.
 * Both optional bounds are always people, even in a raw FMG .map. */
export function fmgGrowth(data: Record<string, unknown>, people: unknown): TownGrowth | undefined {
  const { populationFrom: from, populationTarget = people } = data;
  if (from === undefined && data.populationTarget === undefined) return;
  const growth = { from, target: populationTarget, at: people };
  if (typeof people !== 'number' || !validTownGrowth(growth) || people < growth.from) {
    throw new Error('Invalid FMG history. Use whole populations with 1 ≤ populationFrom ≤ population ≤ populationTarget ≤ 5,000,000 and distinct endpoints.');
  }
  return people === growth.target ? { from: growth.from, target: people } : growth;
}
