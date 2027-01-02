/** The families of the culture lists. */
import { CULTURE_LABELS, cultureEra } from '../gen/options';
import { contributorCultureBase } from '../gen/contributorCultures';
import { FANTASY_CULTURES } from './fantasyCultures';

export const CULTURE_GROUPS = ['Medieval cultures', 'Ancient cultures', 'Fantasy cultures', 'Modern cultures', 'Futuristic cultures'] as const;

const ancientCultures = new Set(['barbarian', 'celtic-oppidum', 'egyptian-planned', 'indus-planned', 'levantine-tell', 'maya', 'mesopotamian', 'nubian-fortified', 'roman-core']);

const cultures = new Set(CULTURE_LABELS.map(([id]) => id));
export function cultureGroup(id: string): (typeof CULTURE_GROUPS)[number] | undefined {
  if (!cultures.has(id)) return undefined;
  const era = cultureEra(id);
  if (era) return era === 'modern' ? 'Modern cultures' : 'Futuristic cultures';
  const base = contributorCultureBase(id);
  if (FANTASY_CULTURES.has(base)) return 'Fantasy cultures';
  if (ancientCultures.has(base)) return 'Ancient cultures';
  return 'Medieval cultures';
}
