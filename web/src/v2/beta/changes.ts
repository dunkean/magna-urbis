/** What differs between two sets of settings: the "Changed" filter, and what a redraw has to take into account. */
import { presetComposition } from '../../render/composition';
import { settingsComposition } from '../appearance';
import { applySceneClock, DEFAULT_SCENE } from '../sceneClock';
import { readSettingPath, writeSettingPath } from '../parameterForm';
import type { V2Settings } from '../contracts';

export type SettingsFamily = 'land' | 'places' | 'town' | 'look';

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
const isGroup = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
/** `undefined`, an empty group and a missing key all mean "automatic". */
const empty = (value: unknown): boolean => value === undefined || (isGroup(value) && Object.values(value).every(empty));

/** Paths of the values that differ. */
export function differences(a: unknown, b: unknown, path = ''): string[] {
  if (same(a, b) || (empty(a) && empty(b))) return [];
  if ((isGroup(a) || empty(a)) && (isGroup(b) || empty(b)) && (isGroup(a) || isGroup(b))) {
    const left = (a ?? {}) as Record<string, unknown>,
      right = (b ?? {}) as Record<string, unknown>;
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].flatMap(key => differences(left[key], right[key], path ? `${path}.${key}` : key));
  }
  return [path];
}

/** Where the places go and how large they are follows these; the towns are built from the result. */
const PLACE_OPTIONS = /^(options|local\.[^.]+)\.(population|culture|center|sitePrefs|siteType|roads)\b/;
const LAND_OPTIONS = /^(options\.(biome|relief|seed|extent|coast|mapDimensions)|runtime\.(resolution|erosion|source)|generation)\b/;
/** The family whose redraw takes a changed setting into account; the look and the names show at once. */
export function familyOf(path: string): SettingsFamily | undefined {
  // Written by the Town forms with their first value.
  if (path === 'urban.backend') return undefined;
  if (/^(terrain|decor)\b/.test(path) || LAND_OPTIONS.test(path) || path === 'extent') return 'land';
  if (/^region\b/.test(path) || path === 'settlementCount' || PLACE_OPTIONS.test(path)) return 'places';
  if (/^(urban|local|options)\b/.test(path)) return 'town';
  return undefined;
}
export function pendingChanges(now: V2Settings, drawn: V2Settings): Record<'land' | 'places' | 'town', string[]> {
  const out = { land: [] as string[], places: [] as string[], town: [] as string[] };
  for (const path of differences(now, drawn)) {
    const family = familyOf(path);
    if (family && family !== 'look') out[family].push(path);
  }
  return out;
}

/** One setting written for several towns is one change. */
export const countChanges = (paths: readonly string[]): number => new Set(paths.map(path => path.replace(/^urban\.local\.[^.]+\./, 'urban.'))).size;

/** The forms name a setting from the root of the recipe, of its region part or of its urban part. */
const ROOTS = [(s: V2Settings): unknown => s, (s: V2Settings): unknown => s.region, (s: V2Settings): unknown => s.urban, (s: V2Settings): unknown => s.region?.demography];
/** The Town forms may write the values of some towns only (`towns`: the ones they are set to). */
const rootsOf = (towns: readonly string[]): ((s: V2Settings) => unknown)[] => [
  ...towns.map(
    key =>
      (s: V2Settings): unknown =>
        s.urban?.local?.[key],
  ),
  ...ROOTS,
];

/** The size of the map has one control; a map that is no square keeps its two sides apart. */
const valuesOf = (path: string): string[] => (path === 'extent' ? [path, 'options.mapDimensions'] : [path]);
/** True when the recipe holds another value than a new page does for the control of `path`. */
export const isChanged = (path: string, now: V2Settings, base: V2Settings, towns: readonly string[] = []): boolean => valuesOf(path).some(value => rootsOf(towns).some(root => !same(readSettingPath(root(now), value), readSettingPath(root(base), value))));
/** True when one of the paths that wait (`pendingChanges`) is the value of the control of `path`, or a part of it. */
export const isWaiting = (path: string, waiting: readonly string[]): boolean => valuesOf(path).some(value => waiting.some(each => [each, each.replace(/^(urban\.local\.[^.]+|urban|region\.demography|region)\./, '')].some(own => own === value || own.startsWith(`${value}.`))));
/** Puts back what a new page has for the control of `path`: its value, or automatic. */
export function resetSetting(path: string, now: V2Settings, base: V2Settings, towns: readonly string[] = []): void {
  for (const value of valuesOf(path))
    for (const root of rootsOf(towns)) {
      const mine = root(now),
        own = readSettingPath(root(base), value);
      if (isGroup(mine) && !same(readSettingPath(mine, value), own)) writeSettingPath(mine, value, own === undefined ? undefined : structuredClone(own));
    }
}

/** What a new page has (`fresh`: the default recipe). The look starts from the style in use, under the first scene of the
 * page: what the style itself brings is no change. */
export function freshFor(now: V2Settings, fresh: V2Settings): V2Settings {
  const base = { ...fresh, appearance: { ...fresh.appearance!, composition: presetComposition(settingsComposition(now).preset) } };
  applySceneClock(base, DEFAULT_SCENE);
  return base;
}
