/**
 * Azgaar Fantasy Map Generator (MIT) data reduced to Magna Urbis hints.
 * Culture names come from FMG's default culture sets (src/model/society/cultures-generator.ts),
 * name bases from src/data/name-bases/index.ts; each culture points at the name base it draws names from.
 */
import type { BiomeName } from '../../gen/biomes';
import type { ClimateZone } from '../../../../rust/bridge/terrainClimate';
import mapping from './fmgCultureMapping.json';

/** Numeric `culture.base` values predate the current FMG catalogue of named bases. */
const LEGACY_FMG_NAME_BASES: readonly FmgNameBase[] = [
  'German',
  'English',
  'French',
  'Italian',
  'Castillian',
  'Ruthenian',
  'Nordic',
  'Greek',
  'Roman',
  'Finnic',
  'Korean',
  'Chinese',
  'Japanese',
  'Portuguese',
  'Nahuatl',
  'Hungarian',
  'Turkish',
  'Amazigh',
  'Arabic',
  'Inuit',
  'Basque',
  'Nigerian',
  'Celtic',
  'Mesopotamian',
  'Iranian',
  'Hawaiian',
  'Karnataka',
  'Quechua',
  'Swahili',
  'Vietnamese',
  'Cantonese',
  'Mongolian',
  'Human Generic',
  'Elven',
  'Dark Elven',
  'Dwarven',
  'Goblin',
  'Orc',
  'Giant',
  'Draconic',
  'Arachnid',
  'Serpents',
  'Levantine',
];
export type FmgNameBase = keyof typeof mapping.profiles;
export const FMG_NAME_BASES = Object.keys(mapping.profiles) as FmgNameBase[];

/** Default FMG culture names (every predefined set) → their name base. Keys are lower case. */
export const FMG_CULTURE_BASES: Readonly<Record<string, FmgNameBase>> = mapping.cultureNames as Readonly<Record<string, FmgNameBase>>;

/** Extra spellings users type for a name base (lower case). */
export const FMG_BASE_ALIASES: Readonly<Record<string, FmgNameBase>> = mapping.baseAliases as Readonly<Record<string, FmgNameBase>>;

/** Relative weights within the primary group; they do not change the rare probability. */
export type CultureWeights = Readonly<Record<string, number>>;
export interface CultureConditions {
  climates?: readonly ClimateZone[];
  reliefs?: readonly string[];
  /** All conditions must be known and satisfied; types accepts either source type. */
  types?: readonly string[];
  coast?: boolean;
  lake?: boolean;
  capital?: boolean;
  populationBelow?: number;
}
export interface FmgCultureProfile {
  language?: string;
  fantasy?: boolean;
  primary: CultureWeights;
  smallPrimary?: CultureWeights;
  primaryByClimate?: Readonly<Partial<Record<ClimateZone, CultureWeights>>>;
  rareChance?: number;
  rare?: Readonly<Record<string, { weight: number; when?: CultureConditions }>>;
}
export const FMG_CULTURE_PROFILES: Readonly<Record<FmgNameBase, FmgCultureProfile>> = mapping.profiles as Readonly<Record<FmgNameBase, FmgCultureProfile>>;
export const TRIBAL_CULTURES: ReadonlySet<string> = new Set(mapping.tribalCultures);
export const TRIBAL_MAX_POPULATION = mapping.selection.tribalBelow;
const DISABLED_CULTURES: ReadonlySet<string> = new Set(mapping.disabledCultures);

/** Derived inventory for callers inspecting the configuration; never another selection table. */
export const FMG_BASE_CULTURES: Readonly<Record<string, readonly string[]>> = Object.fromEntries(
  Object.entries(FMG_CULTURE_PROFILES).map(([base, profile]) => [
    base,
    [...new Set([...Object.keys(profile.primary), ...Object.keys(profile.smallPrimary ?? {}), ...Object.values(profile.primaryByClimate ?? {}).flatMap(weights => Object.keys(weights)), ...Object.keys(profile.rare ?? {})])],
  ]),
);

/** Missing site data cannot enable a conditional rare variant. */
export interface CultureSite {
  zone?: ClimateZone;
  relief?: string;
  coast?: boolean;
  lake?: boolean;
  capital?: boolean;
  population?: number;
}

/** Independent, reproducible draws; the final mix avoids bias for neighbouring numeric seeds. */
function roll(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function draw(weights: readonly (readonly [string, number])[], seed: string): string | undefined {
  const positive = weights.filter(([, weight]) => Number.isFinite(weight) && weight > 0);
  const total = positive.reduce((sum, [, weight]) => sum + weight, 0);
  if (!total) return undefined;
  let at = roll(seed) * total;
  for (const [culture, weight] of positive) {
    at -= weight;
    if (at < 0) return culture;
  }
  return positive.at(-1)?.[0];
}
function matches(when: CultureConditions = {}, site: CultureSite, types: readonly string[]): boolean {
  return (
    (!when.climates || (site.zone !== undefined && when.climates.includes(site.zone))) &&
    (!when.reliefs || (site.relief !== undefined && when.reliefs.includes(site.relief))) &&
    (!when.types || when.types.some(type => types.includes(type.trim().toLowerCase()))) &&
    (when.coast === undefined || site.coast === when.coast) &&
    (when.lake === undefined || site.lake === when.lake) &&
    (when.capital === undefined || site.capital === when.capital) &&
    (when.populationBelow === undefined || (site.population !== undefined && site.population < when.populationBelow))
  );
}

/** Family -> primary culture -> optional rare variant. Geography never promotes a rare group to primary. */
export function pickMuCulture(base: FmgNameBase | undefined, types: string | readonly (string | undefined)[] | undefined, seed: string, site: CultureSite = {}): string | undefined {
  const profile = FMG_CULTURE_PROFILES[base ?? (mapping.selection.unknownProfile as FmgNameBase)];
  const small = site.population !== undefined && site.population < TRIBAL_MAX_POPULATION;
  const available = (culture: string) => !DISABLED_CULTURES.has(culture) && (small || !TRIBAL_CULTURES.has(culture));
  if (!profile.fantasy && small && isNomadic(types)) {
    const climates: Readonly<Partial<Record<ClimateZone, string>>> = mapping.nomadic.byClimate;
    const camp = (site.zone && climates[site.zone]) || mapping.nomadic.default;
    return available(camp) ? camp : undefined;
  }
  const primary = small && profile.smallPrimary ? profile.smallPrimary : (site.zone && profile.primaryByClimate?.[site.zone]) || profile.primary;
  const main = draw(
    Object.entries(primary).filter(([culture]) => available(culture)),
    `fmg-culture:v2:primary:${seed}`,
  );
  // An unsupported family stays unsupported; a rare variant cannot replace a missing primary group.
  if (!main) return undefined;
  const chance = Math.max(0, Math.min(1, profile.rareChance ?? mapping.selection.rareChance));
  if (roll(`fmg-culture:v2:rare:${seed}`) >= chance) return main;
  const sourceTypes = (typeof types === 'string' ? [types] : (types ?? [])).flatMap(type => (type ? [type.trim().toLowerCase()] : []));
  const rare = Object.entries(profile.rare ?? {}).filter(([culture, variant]) => available(culture) && matches(variant.when, site, sourceTypes));
  return (
    draw(
      rare.map(([culture, variant]) => [culture, variant.weight] as const),
      `fmg-culture:v2:variant:${seed}`,
    ) ?? main
  );
}

export function isNomadic(types: string | readonly (string | undefined)[] | undefined): boolean {
  return (typeof types === 'string' ? [types] : (types ?? [])).some(type => type?.trim().toLowerCase() === 'nomadic');
}

const key = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+/g, ' ');
const BASE_BY_KEY: Readonly<Record<string, FmgNameBase>> = Object.fromEntries(FMG_NAME_BASES.map(base => [key(base), base]));

/** The FMG name base behind a culture name (default culture name, else a base name typed as culture). */
export function fmgNameBase(cultureName: string): FmgNameBase | undefined {
  const k = key(cultureName);
  return FMG_CULTURE_BASES[k] ?? BASE_BY_KEY[k] ?? FMG_BASE_ALIASES[k];
}

/** The configured default primary and language, without a seeded variant draw. */
export function muCultureForFmg(cultureName: string): { culture?: string; language?: string } {
  const base = fmgNameBase(cultureName);
  if (!base) return {};
  const profile = FMG_CULTURE_PROFILES[base];
  const culture = Object.entries(profile.primary)
    .filter(([id, weight]) => weight > 0 && !DISABLED_CULTURES.has(id))
    .sort((a, b) => b[1] - a[1])[0]?.[0];
  return { ...(culture ? { culture } : {}), ...(profile.language ? { language: profile.language } : {}) };
}

/** FMG default units (options-model.ts): population scale 1000 people per point, urbanization rate 1. */
export const FMG_POPULATION_SCALE = 1000;
export const FMG_URBANIZATION_RATE = 1;

/** The FMG name base for a culture's `base`: an index in FMG's default order, or a base name. */
export function fmgBaseOf(base: string | number): FmgNameBase | undefined {
  if (typeof base === 'number') return Number.isInteger(base) ? LEGACY_FMG_NAME_BASES[base] : undefined;
  const k = key(base);
  return /^\d+$/.test(k) ? LEGACY_FMG_NAME_BASES[Number(k)] : (BASE_BY_KEY[k] ?? FMG_BASE_ALIASES[k]);
}

/** Explicit source name base wins over a recognised culture-name alias in every import path. */
export function resolveFmgNameBase(base: unknown, name: string | undefined): FmgNameBase | undefined {
  return (typeof base === 'string' || typeof base === 'number' ? fmgBaseOf(base) : undefined) ?? (name ? fmgNameBase(name) : undefined);
}

/**
 * FMG default biomes (src/model/physical/biomes-generator.ts; index = biome id) → Magna Urbis biome and
 * climate zone. azgaar.ts refines grassland and deciduous forest with temperature and precipitation.
 */
export const FMG_BIOMES: readonly { name: string; biome?: BiomeName; zone?: ClimateZone }[] = mapping.biomes as readonly { name: string; biome?: BiomeName; zone?: ClimateZone }[];

/** A default FMG biome by name (a renamed or custom biome falls back to its id when that is a default one). */
export function fmgBiome(id: number | undefined, name: string | undefined): (typeof FMG_BIOMES)[number] | undefined {
  const byName = name ? FMG_BIOMES.find(b => key(b.name) === key(name)) : undefined;
  return byName ?? (id !== undefined && Number.isInteger(id) ? FMG_BIOMES[id] : undefined);
}
