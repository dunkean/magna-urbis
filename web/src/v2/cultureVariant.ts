/** A portable, single-source subset of the native hybrid-city sheet. A variant never creates a new engine id. */
import type { RoadPavement } from '../render/roadPavement';
import type { StyleSheet } from '../../../rust/bridge/urbanConfig';
import { assignPalette, assignedPalette, CULTURE_COLOURS, PRESET_PALETTES } from './buildingPalettes';
import type { V2Settings, V2UrbanControls, V2UrbanSettings } from './contracts';
import { urbanCultureChoices } from './urbanControlSchema';
import { urbanEffectiveValues } from './urbanControls';
import { validPavilion, type CulturePavilion } from './culturePavilion';

export const VARIANT_FACETS = ['streets', 'plots', 'houses', 'monuments'] as const;
export type CultureVariant = { base: string; palette?: string; surface?: RoadPavement; pavilion?: CulturePavilion } & Partial<Record<(typeof VARIANT_FACETS)[number], string>>;
const cultures = new Set(urbanCultureChoices().map(c => c.value));
const sources = new Set<string>(['base', ...VARIANT_FACETS]);
const palettes = new Set([CULTURE_COLOURS, ...PRESET_PALETTES.map(p => p.id)]);

/** JSON is a recipe, never a patch on the project. Reject extra fields and non-portable palette ids. */
export function readCultureVariant(text: string): CultureVariant | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.hasOwn(value, 'base')) return;
  for (const [key, id] of Object.entries(value)) {
    if (key === 'pavilion' && validPavilion(id)) continue;
    if (typeof id !== 'string') return;
    if (key === 'surface' && (id === 'earth' || id === 'asphalt')) continue;
    if (key === 'palette' ? !palettes.has(id) : !sources.has(key) || !cultures.has(id)) return;
  }
  return value as CultureVariant;
}

/** Re-open single-source choices from the project. A weighted mix remains in the advanced editor. */
export function townCultureVariant(settings: V2Settings, key: string, fallback: string): CultureVariant {
  const local = settings.urban?.local?.[key];
  const layout = local?.layout;
  const recipe: CultureVariant = { base: layout?.culture || fallback };
  if (local?.streetSurface) recipe.surface = local.streetSurface;
  if (local?.pavilion) recipe.pavilion = structuredClone(local.pavilion);
  for (const facet of VARIANT_FACETS) {
    const styles = layout?.styleSheet?.[facet]?.city?.styles;
    if (styles?.length === 1 && styles[0].culture !== recipe.base) recipe[facet] = styles[0].culture;
  }
  const palette = assignedPalette(settings.palettes, { town: key, level: 'town' });
  if (palette && palettes.has(palette)) recipe.palette = palette;
  return recipe;
}

/** Apply only to the inspector's private draft. A variant replaces whole-town sources,
 * keeping local overrides and edits to individual houses, lots and neighbourhoods. */
export function stageCultureVariant(settings: V2Settings, key: string, variant: CultureVariant): void {
  if (variant.pavilion !== undefined && !validPavilion(variant.pavilion)) throw new Error('Invalid roof pavilion.');
  // Capture inherited house rules before a local layout culture stops inheriting them.
  const previous = urbanEffectiveValues(settings, { kind: 'settlement', key }) as V2UrbanControls;
  const sheet: StyleSheet = previous.layout?.styleSheet ?? {};
  for (const facet of VARIANT_FACETS) {
    sheet[facet] = { ...sheet[facet], city: { styles: [{ culture: variant[facet] ?? variant.base, weight: 100 }] } };
  }
  settings.local[key] = { ...settings.local[key], culture: variant.base };
  const urban: V2UrbanSettings = (settings.urban ??= { backend: settings.runtime?.backend ?? 'rust' });
  urban.local ??= {};
  const town: NonNullable<V2UrbanSettings['local']>[string] = (urban.local[key] ??= {});
  if (variant.surface) town.streetSurface = variant.surface;
  else delete town.streetSurface;
  if (variant.pavilion) town.pavilion = structuredClone(variant.pavilion);
  else delete town.pavilion;
  town.layout = { ...town.layout, culture: variant.base, styleSheet: sheet };
  // resolveRustUrbanControls otherwise pins every building to layout.culture. An empty
  // architecture profile lets the native site generator read the houses and monuments facets.
  town.houses = { culture: '', ...previous.houses };
}

/** Only this town's optional preset belongs to the draft. Keep later edits made in the live Colours panel. */
export function stageVariantPalette(settings: V2Settings, key: string, id?: string): ((next: V2Settings) => void) | undefined {
  const target = { town: key, level: 'town' } as const;
  const before = assignedPalette(settings.palettes, target);
  if (!id || id === before) return;
  return next => {
    if (assignedPalette(next.palettes, target) === before) next.palettes = assignPalette(next.palettes, target, id);
  };
}
