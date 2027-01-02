/** What the gallery lists: the building types by kind, and the cultures in reading order. */
import houseTypes from '../../../rust/crates/core/src/urban/forms/house_types.json';
import { CULTURE_LABELS } from '../gen/options';
import { CULTURE_GROUPS, cultureGroup } from '../v2/cultureGroups';
import { FUNCTION_KINDS, functionOf, functionRoles, functionsOf, answerTo, isPlace, ownRoles, type FunctionKind } from '../v2/buildingFunctions';
import { urbanCultureLabel } from '../v2/urbanLabelNames';
import { urbanRoleChoices } from '../v2/urbanRoleNames';
import { YARD_TYPE } from './yard';

/** Shown first: the best known cultures, a few from each part of the world. Each one is listed here and not again in its family. */
export const COMMON = ['european-organic', 'italian-comune', 'hanseatic', 'roman-core', 'medina', 'ottoman', 'chinese', 'japanese-jokamachi', 'indian-temple', 'sahel', 'aztec', 'native-pueblo'] as const;
export const COMMON_GROUP = 'Common cultures';
export const FAMILIES = [COMMON_GROUP, ...CULTURE_GROUPS] as const;
export type Family = (typeof FAMILIES)[number];
/** Short names of the families in an address. */
export const familySlug = (family: Family): string => family.split(' ')[0].toLowerCase();

const documented = new Set(Object.keys(houseTypes.cultures));
/** The houses of this culture follow documented types (house_types.json). */
export const isDocumented = (culture: string): boolean => documented.has(culture);

export interface CultureRow {
  culture: string;
  label: string;
  family: Family;
  documented: boolean;
}
/** Every culture once: the common ones, then the families of the culture browser, documented houses first in each. */
export const CULTURE_ROWS: readonly CultureRow[] = (() => {
  const row = (culture: string, family: Family): CultureRow => ({ culture, label: urbanCultureLabel(culture), family, documented: isDocumented(culture) }),
    common = new Set<string>(COMMON),
    rest = CULTURE_LABELS.map(([id]) => id).filter(id => !common.has(id));
  return [
    ...COMMON.map(id => row(id, COMMON_GROUP)),
    ...CULTURE_GROUPS.flatMap(family =>
      rest
        .filter(id => cultureGroup(id) === family)
        .map(id => row(id, family))
        .sort((a, b) => Number(b.documented) - Number(a.documented)),
    ),
  ];
})();

/** A function of the registry as a type of the list (v2/buildingFunctions.ts); the other types are the homes. */
const PREFIX = 'for.';
export const functionOfType = (type: string): string | undefined => (type.startsWith(PREFIX) ? type.slice(PREFIX.length) : undefined);
export interface TypeChoice {
  type: string;
  /** Of a home; a function has its name from the registry. */
  label?: string;
  group: 'housing' | FunctionKind;
  /** The buildings found by their own names under this type. */
  roles: readonly string[];
}
/** The types of the list: the homes, then the functions, those of every culture, the trades and the specialities. Each culture answers a
 * function with its own building, and the page names it. */
export const buildingTypes = (): TypeChoice[] => [
  ...urbanRoleChoices()
    .filter(({ value }) => value.startsWith('dwelling.'))
    .map(({ value, label }) => ({ type: value, label, group: 'housing' as const, roles: [] })),
  { type: YARD_TYPE, label: 'House and its fence', group: 'housing', roles: [] },
  ...FUNCTION_KINDS.flatMap(group => functionsOf(group).map(name => ({ type: PREFIX + name, group, roles: functionRoles(name).filter(role => !isPlace(role)) }))),
];
/** The type of the list that shows a building: itself, or its function. */
export const typeShowing = (role: string): string => {
  const name = functionOf(role);
  return name ? PREFIX + name : role;
};

/** The buildings of a culture for a type of the list, the usual one first. Its towns may have nothing of the kind (`builds`): then the one it would
 * raise, in its own manner. */
export function rolesIn(culture: string, type: string): string[] {
  const name = functionOfType(type);
  if (!name) return [type];
  const own = ownRoles(culture, name).filter(role => !isPlace(role));
  return own.length ? own : [answerTo(culture, name).role];
}
/** Whether the towns of a culture have a building of this type. */
export function builds(culture: string, type: string): boolean {
  const name = functionOfType(type);
  return !name || !answerTo(culture, name).foreign || ownRoles(culture, name).some(role => !isPlace(role));
}
/** A building as its culture raises it, undefined where its towns have none: what the audits of the gallery go through. */
export const roleIn = (culture: string, role: string): string | undefined => (builds(culture, typeShowing(role)) && rolesIn(culture, typeShowing(role)).includes(role) ? role : undefined);

const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** The rows of a page: `named` gives the name of a culture in the page's language. */
export const shownRows = (role: string, query: string, hideMissing: boolean, named: (row: CultureRow) => string = row => row.label): CultureRow[] => {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return CULTURE_ROWS.filter(row => {
    const text = plain(`${row.label} ${named(row)} ${row.culture}`);
    return words.every(word => text.includes(word)) && (!hideMissing || builds(row.culture, role));
  });
};
