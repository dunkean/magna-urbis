/** The building types offered on the map, for a lot, a house or a new building: in the groups of the gallery (buildingFunctions.ts), under the name
 * the culture of the place gives them. */
import type { ParameterChoice } from '../ui/parameterForm';
import { roleLabel } from '../render/cityRoles';
import { FUNCTION_KINDS, functionKindName, functionName, functionOf, functionsOf, answerTo, ownRoles } from './buildingFunctions';
import { getLanguage, translate } from './i18n';
import type { Language } from './languages';
import { buildingTypeOf, isCatalogueCulture, USEFUL_FLOORS } from './urbanEditOptions';
import { urbanRoleChoices } from './urbanRoleNames';

export interface BuildingChoiceContext {
  culture: string;
  /** Of the lot (m²). */
  area?: number;
  /** The lot's current use (the engine already placed it there): always offered. */
  current?: string;
  /** Used when `culture` is not a declared culture (e.g. the 'site' sentinel). */
  fallbackCulture?: string;
}
export const LARGE_NOTE = 'large for this lot';
/** Kinds of places, not buildings: nobody raises "a public building". */
const GENERAL = new Set(['worship', 'funerary', 'commerce', 'civic', 'defence', 'elite', 'craft', 'storage', 'housing', 'open', 'lore']);
// German nouns keep their capital.
const inSentence = (name: string, language: Language): string => (language === 'de' ? name : name.charAt(0).toLocaleLowerCase(language) + name.slice(1));

/** Housing and a garden first, then the homes, what every culture has, the trades, its specialities, and the open places. A building asked for
 * in a culture that raises another for the same use becomes its own (functions.rs `equivalent`), so a culture is offered its own, and another people's only for a use it has nothing for. A type
 * larger than the lot comes last in its group with a note: the engine accepts any as a forced use and reports a lot it cannot build
 * (`forcedUseRefusal`). */
export function compatibleBuildingTypes({ culture: asked, fallbackCulture, area, current }: BuildingChoiceContext): ParameterChoice[] {
  const language = getLanguage(),
    culture = isCatalogueCulture(asked) ? asked : (fallbackCulture ?? asked),
    all = urbanRoleChoices().filter(({ value }) => !GENERAL.has(value) || value === current),
    first = all.filter(({ value }) => value === 'dwelling' || value === 'open.garden'),
    // A service's area is its useful floor area: a lot carries it on up to USEFUL_FLOORS storeys.
    large = (role: string): boolean => Number.isFinite(area) && area! * USEFUL_FLOORS < (buildingTypeOf(culture, role).area ?? 0),
    group = (name: string, choices: { value: string; label: string }[]): ParameterChoice[] => choices.map(({ value, label }) => ({ value, label, group: name, ...(large(value) ? { note: LARGE_NOTE } : {}) })).sort((a, b) => Number(!!a.note) - Number(!!b.note)),
    offered = new Set(first.map(({ value }) => value)),
    named = (role: string): string => {
      const own = roleLabel(role, language, culture),
        use = functionName(functionOf(role)!, language);
      return own.toLowerCase() === use.toLowerCase() ? own : `${own} — ${inSentence(use, language)}`;
    },
    functions = FUNCTION_KINDS.map(kind => {
      const roles = functionsOf(kind)
        .flatMap(name => {
          const own = ownRoles(culture, name),
            { role, foreign } = answerTo(culture, name);
          // Its nearest thing is listed under its own use; what it has nothing like, it raises in its manner.
          return [...(own.length ? own : foreign ? [role] : []), ...(current && functionOf(current) === name ? [current] : [])];
        })
        .filter(role => !offered.has(role) && offered.add(role));
      return group(
        functionKindName(kind, language),
        roles.map(value => ({ value, label: named(value) })),
      );
    }),
    homes = all.filter(({ value }) => value.startsWith('dwelling.'));
  for (const { value } of homes) offered.add(value);
  return [
    ...first,
    ...group(translate('Housing'), homes),
    ...functions.flat(),
    ...group(
      functionKindName('other', language),
      all.filter(({ value }) => !offered.has(value) && !functionOf(value)),
    ),
  ];
}
