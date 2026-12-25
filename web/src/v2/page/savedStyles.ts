/**
 * The user's styles. A style is one snapshot of the appearance it owns: the composition (scene removed), colours,
 * ground parameters, the advanced display values and the display biome. The same snapshot is compared for the menu's
 * star, reset, remembered per style, saved, exported and applied. Applying one keeps the receiver's scene (season,
 * time of day, lighting) and device choices (modelled trees and their distance).
 * - Saved styles: a name over a snapshot, listed in the style menu, kept in this browser (or for this session when
 *   storage refuses), exported and imported as a file. The project embeds the published snapshot it was applied from
 *   (`appearance.base`), so a shared map keeps its look and its star whatever the receiver's library holds.
 * - Memory: the working copy of each preset or saved style, written on every edit and given back when it is chosen
 *   again. Choosing the style in use again resets it to its published snapshot.
 */
import { presetComposition, SCENE_EFFECTS, type PresetId } from '../../render/composition';
import type { StyleVersion, V2Appearance, V2Settings } from '../contracts';
import { validateAppearance, validateVersions } from '../appearance';

export type StyleAppearance = Omit<V2Appearance, 'base'>;
export interface SavedStyle {
  name: string;
  appearance: StyleAppearance;
  /** The looks it takes by itself in a season, on a relief or in a biome (styleVersions.ts). */
  versions?: StyleVersion[];
}
const SAVED_KEY = 'magna-urbis-saved-styles',
  MEMORY_KEY = 'magna-urbis-style-memory';
/** The file format of an exported style. */
export const STYLE_FILE_KIND = 'magna-urbis-style';

function read(key: string): unknown {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
/** False when storage refused the write (quota, private mode). */
function write(key: string, value: unknown): boolean {
  try {
    if (!globalThis.localStorage) return false;
    globalThis.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** The style-owned part of an appearance: no base, no device choices, the scene at its neutral defaults. */
export function styleSnapshot(appearance: V2Appearance): StyleAppearance {
  const { base: _base, ...own } = structuredClone(appearance);
  if (own.composition) {
    const neutral = presetComposition(own.composition.preset).effects;
    for (const key of SCENE_EFFECTS) delete own.composition.effects[key];
    own.composition.effects = { ...own.composition.effects, season: neutral.season, ambience: neutral.ambience, lighting: neutral.lighting };
  }
  if (own.city) {
    delete own.city.trees3d;
    delete own.city.treeDistance;
    delete own.city.treesLock;
    if (!Object.keys(own.city).length) delete own.city;
  }
  return own;
}
/** The published snapshot of a preset: its composition alone, on the project's map palette. */
export const presetSnapshot = (preset: PresetId, style: V2Appearance['style']): StyleAppearance => styleSnapshot({ style, composition: presetComposition(preset) });

/** Puts a style's snapshot in place, with the receiver's scene and device choices. `base`: the saved style it is, and
 * `version`: the version of it. */
export function applySnapshot(settings: V2Settings, snapshot: StyleAppearance, base?: SavedStyle, version?: string): void {
  const previous = settings.appearance,
    effects = previous?.composition?.effects;
  const next: V2Appearance = structuredClone(snapshot);
  if (next.composition && effects) {
    const { season, ambience, lighting, calendar } = effects;
    next.composition.effects = { ...next.composition.effects, season, ambience, lighting: { ...lighting } };
    if (calendar) next.composition.effects.calendar = { ...calendar };
  }
  for (const key of ['trees3d', 'treeDistance', 'treesLock'] as const) if (previous?.city?.[key] !== undefined) next.city = { ...next.city, [key]: previous.city[key] };
  if (base) next.base = { name: base.name, appearance: structuredClone(base.appearance), ...(base.versions?.length ? { versions: structuredClone(base.versions) } : {}), ...(version ? { version } : {}) };
  settings.appearance = next;
}

/** A style read from storage or a file; throws with the reason when it is not one. Resolution is checked by the caller. */
export function checkedStyle(value: unknown): SavedStyle {
  const style = value as Partial<SavedStyle> | null;
  const name = typeof style?.name === 'string' ? style.name.trim().slice(0, 80) : '';
  if (!name) throw new Error('expected a style name');
  validateAppearance(style!.appearance, true);
  validateVersions(style!.versions);
  const versions = style!.versions?.map(({ when, appearance }) => ({ when, appearance: styleSnapshot(appearance) }));
  return { name, appearance: styleSnapshot(style!.appearance), ...(versions?.length ? { versions } : {}) };
}
const valid = (value: unknown): SavedStyle[] => {
  try {
    return [checkedStyle(value)];
  } catch {
    return []; // A style an older build saved is dropped, not repaired.
  }
};

/** Styles saved while storage refused writes: kept for this session. */
let session: SavedStyle[] | undefined;
export function savedStyles(): SavedStyle[] {
  if (session) return session;
  const stored = read(SAVED_KEY);
  return Array.isArray(stored) ? stored.flatMap(valid) : [];
}
export const savedStyle = (name: string | undefined): SavedStyle | undefined => (name ? savedStyles().find(style => style.name === name) : undefined);
/** Saves (or replaces) a checked style under its name. `durable` is false when it lasts only for this session. */
export function saveStyle(style: SavedStyle): { style: SavedStyle; durable: boolean } {
  const list = [...savedStyles().filter(entry => entry.name !== style.name), style];
  const durable = write(SAVED_KEY, list);
  session = durable ? undefined : list;
  return { style, durable };
}
export function deleteStyle(name: string): boolean {
  const list = savedStyles().filter(style => style.name !== name);
  const durable = write(SAVED_KEY, list);
  session = durable ? undefined : list;
  return durable;
}

/** The memory key of the style a look is based on. */
export const styleKey = (appearance: V2Appearance | undefined, preset: PresetId): string => (appearance?.base ? `saved:${appearance.base.name}` : preset);
type Memory = Record<string, StyleAppearance>;
const memory = (): Memory => {
  const value = read(MEMORY_KEY);
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Memory) : {};
};
/** The working copy of a style, written on every edit; an unchanged style is forgotten. */
export function rememberStyle(key: string, snapshot: StyleAppearance | undefined): void {
  const all = memory();
  if (snapshot) all[key] = snapshot;
  else delete all[key];
  write(MEMORY_KEY, all);
}
export function recalledStyle(key: string): StyleAppearance | undefined {
  const entry = memory()[key];
  try {
    validateAppearance(entry, true);
    return entry;
  } catch {
    return undefined;
  }
}
