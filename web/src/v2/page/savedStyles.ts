/**
 * The user's styles, kept in this browser: saved styles (a name over a composition and its colours, listed in the style
 * menu, exported and imported as a file) and the per-style memory (the changes made to each preset, given back when the
 * preset is chosen again). The scene (season, ambience, lighting) is never part of a style. A project carries its own
 * composition, so a shared map keeps the look it was saved with even where the style is not saved.
 */
import { presetComposition, styleChanged, validateComposition, type CompositionRecipe, type PresetId } from '../../render/composition';
import { validateRenderColors, type RenderColors } from '../../render/customColors';

export interface SavedStyle {
  name: string;
  composition: CompositionRecipe;
  colors?: RenderColors;
}
const SAVED_KEY = 'magna-urbis-saved-styles',
  MEMORY_KEY = 'magna-urbis-style-memory';
/** The file format of an exported style. */
export const STYLE_FILE_KIND = 'magna-urbis-style';

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(globalThis.localStorage?.getItem(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage is optional: the style then lasts for this session. */
  }
}
/** A style read from storage or a file; throws with the reason when it is not one. */
export function checkedStyle(value: unknown): SavedStyle {
  const style = value as Partial<SavedStyle> | null;
  if (!style || typeof style.name !== 'string' || !style.name.trim()) throw new Error('Style: expected a name.');
  validateComposition(style.composition);
  if (style.colors !== undefined) validateRenderColors(style.colors);
  return { name: style.name.trim().slice(0, 80), composition: { ...style.composition, named: style.name.trim().slice(0, 80) }, ...(style.colors ? { colors: style.colors } : {}) };
}
const valid = (value: unknown): SavedStyle | undefined => {
  try {
    return checkedStyle(value);
  } catch {
    return undefined; // A style an older build saved is dropped, not repaired.
  }
};

export const savedStyles = (): SavedStyle[] => read<unknown[]>(SAVED_KEY, []).flatMap(entry => valid(entry) ?? []);
export const savedStyle = (name: string | undefined): SavedStyle | undefined => (name ? savedStyles().find(style => style.name === name) : undefined);
/** Saves (or replaces) a style under its name. */
export function saveStyle(style: SavedStyle): SavedStyle {
  const checked = checkedStyle(style);
  write(SAVED_KEY, [...savedStyles().filter(entry => entry.name !== checked.name), checked]);
  return checked;
}
export function deleteStyle(name: string): void {
  write(
    SAVED_KEY,
    savedStyles().filter(style => style.name !== name),
  );
}

/** The style a recipe is compared with for its star: its saved style when this browser has it, else its preset. */
export function styleBase(c: CompositionRecipe): { composition: CompositionRecipe; colors?: RenderColors } {
  return savedStyle(c.named) ?? { composition: presetComposition(c.preset) };
}
const sameColors = (a: RenderColors | undefined, b: RenderColors | undefined): boolean => {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]) as Set<keyof RenderColors>;
  return [...keys].every(key => a?.[key]?.toLowerCase() === b?.[key]?.toLowerCase());
};
/** Whether a recipe and its colours differ from the style they name (the scene never counts). */
export function styleModified(c: CompositionRecipe, colors: RenderColors | undefined): boolean {
  const base = styleBase(c);
  return styleChanged(c, base.composition) || !sameColors(colors, base.colors);
}

type Memory = Partial<Record<PresetId, { composition: CompositionRecipe; colors?: RenderColors }>>;
/** Keeps what was changed on a preset so that choosing it again gives it back; an unchanged preset is forgotten. */
export function rememberStyle(c: CompositionRecipe, colors: RenderColors | undefined): void {
  if (c.named) return;
  const memory = read<Memory>(MEMORY_KEY, {});
  if (styleModified(c, colors)) memory[c.preset] = { composition: c, ...(colors ? { colors } : {}) };
  else delete memory[c.preset];
  write(MEMORY_KEY, memory);
}
export function recalledStyle(preset: PresetId): { composition: CompositionRecipe; colors?: RenderColors } | undefined {
  const entry = read<Memory>(MEMORY_KEY, {})[preset];
  if (!entry) return undefined;
  try {
    validateComposition(entry.composition);
    return entry.composition.preset === preset ? structuredClone(entry) : undefined;
  } catch {
    return undefined;
  }
}
export function forgetStyle(preset: PresetId): void {
  const memory = read<Memory>(MEMORY_KEY, {});
  delete memory[preset];
  write(MEMORY_KEY, memory);
}
