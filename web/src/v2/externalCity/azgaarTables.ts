/**
 * Azgaar Fantasy Map Generator (MIT) data reduced to Magna Urbis hints.
 * Culture names come from FMG's default culture sets (src/model/society/cultures-generator.ts),
 * name bases from src/data/name-bases.ts; each culture points at the name base it draws names from.
 */
import type { BiomeName } from '../../gen/biomes';
import type { ClimateZone } from '../../../../rust/bridge/terrainClimate';
import type { CultureHabitat } from '../environmentCultures';
import mapping from './fmgCultureMapping.json';
const CULTURE_HABITATS = mapping.muHabitats as Readonly<Record<string, CultureHabitat>>;
const EMBED_DISABLED_CULTURES = new Set(mapping.disabledCultures);

/** FMG name bases in FMG index order (index = `culture.base`). */
export const FMG_NAME_BASES = [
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
] as const;
export type FmgNameBase = (typeof FMG_NAME_BASES)[number];

/** Default FMG culture names (every predefined set) → their name base. Keys are lower case. */
export const FMG_CULTURE_BASES: Readonly<Record<string, FmgNameBase>> = mapping.cultureNames as Readonly<Record<string, FmgNameBase>>;

/** Extra spellings users type for a name base (lower case). */
export const FMG_BASE_ALIASES: Readonly<Record<string, FmgNameBase>> = mapping.baseAliases as Readonly<Record<string, FmgNameBase>>;

/**
 * Name base → closest Magna Urbis culture (cityCodeDefaults.json `cultures`) and toponym language
 * (gen/names/profiles.ts ids). `language` is omitted when MU has no closer profile than the culture's own.
 * `culture` is omitted when MU has no fitting culture.
 */
export const FMG_BASE_TO_MU: Readonly<Record<FmgNameBase, { culture?: string; language?: string }>> = mapping.baseDefaults;

/**
 * Magna Urbis cultures that fit a name base: its own and regional cousins of the same language family or area.
 * One is drawn per town, preferring those whose habitat fits the town's site (see `pickMuCulture`).
 * Human Generic draws among every human culture once the climate is known; this list is its fallback.
 */
export const FMG_BASE_CULTURES: Readonly<Record<FmgNameBase, readonly string[]>> = mapping.regionalCandidates;
/** Cultures suited to an FMG burg or culture type. Types only narrow the name base's list, except that a human
 * nomadic burg or culture camps (in the camp fitting its climate) whatever its language. FMG marks many town-building cultures (elves included)
 * as Hunting: small hunting burgs prefer regional rural forms without being reclassified as nomadic camps. */
const TYPE_CULTURES: Readonly<Record<string, readonly string[]>> = mapping.typeCandidates;
const LIFESTYLE_TYPES = new Set(['nomadic']);
/**
 * Human tribal villages and camps, which the generator builds for bands and clans rather than towns: the barbarian,
 * kraal, Iroquoian, Plains and steppe camp layouts (gen/urban/cultures_camps.ts) and the Rust "steppe" and "clan"
 * families (Mongol ordu, Māori pā, Northwest Coast, Inuit, Siberian, Guaraní, Budj Bim: village and hamlet plans
 * only). The oasis caravan city (walled, with extension and faubourg) and the camp-planned cities (Maya, Khmer,
 * oppidum, ring fortress, pueblo, stilt town) are settled towns.
 */
export const TRIBAL_CULTURES: ReadonlySet<string> = new Set(mapping.tribalCultures);
/** Tribal cultures are drawn only below this population (people). */
export const TRIBAL_MAX_POPULATION = mapping.selection.tribalBelow;
/** Unplanned morphology: organic streets, terrain-led terraces and dispersed/ring villages.
 * Kept within each source's regional culture pool and habitat before weighting. */
export const FMG_ORGANIC_CULTURES: ReadonlySet<string> = new Set(mapping.organicCultures);
export const FANTASY_BASES: ReadonlySet<FmgNameBase> = new Set<FmgNameBase>(mapping.fantasyBases as FmgNameBase[]);
/** Fantasy peoples among the habitats; the Underdark cultures have none. */
const FANTASY_CULTURES = new Set(mapping.fantasyCultures);
/** Every human culture with a habitat, for Human Generic and unknown peoples. A necropolis is not a living town. */
export const humanCultures = (): readonly string[] => Object.keys(CULTURE_HABITATS).filter(id => !FANTASY_CULTURES.has(id) && id !== 'necropolis');

/** Where a town stands, as far as the import knows; unknown fields match any habitat. */
export interface CultureSite {
  zone?: ClimateZone;
  relief?: string;
  /** On a sea coast or a port. */
  coast?: boolean;
  lake?: boolean;
  capital?: boolean;
  /** Inhabitants; from TRIBAL_MAX_POPULATION up, no tribal culture is drawn. */
  population?: number;
}
/** Close climates, tried when no culture of the list lives in the town's own zone. */
const NEAR_ZONES: Readonly<Record<ClimateZone, readonly ClimateZone[]>> = mapping.nearClimates as Readonly<Record<ClimateZone, readonly ClimateZone[]>>;

/** The cultures of `list` that best fit the site: same zone and relief, same zone, close zone and relief, close
 * zone; coastal habitats need a coast. Empty when none fits. */
function fitting(list: readonly string[], site: CultureSite): readonly string[] {
  const zones = (near: boolean): readonly ClimateZone[] | undefined => (site.zone ? (near ? NEAR_ZONES[site.zone] : [site.zone]) : undefined);
  const tiers: [boolean, boolean][] = [
    [false, true],
    [false, false],
    [true, true],
    [true, false],
  ];
  for (const [near, relief] of tiers) {
    const inZones = zones(near);
    if (near && !inZones) break;
    const found = list.filter(id => {
      const h = CULTURE_HABITATS[id];
      if (!h) return false;
      if (inZones && !h.climates.some(z => inZones.includes(z))) return false;
      if (relief && site.relief && !h.reliefs.includes(site.relief)) return false;
      return !h.coast || site.coast !== false;
    });
    if (found.length) return found;
  }
  return [];
}

/** Small deterministic hash: the same town always draws the same culture. */
function draw<T>(items: readonly T[], seed: string): T {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return items[(h >>> 0) % items.length];
}

/**
 * A Magna Urbis culture for an FMG name base, burg and culture types and site, drawn by `seed`. The language gives
 * the list, the types narrow it (a Nomadic one makes a small human town a camp), the site prefers the cultures whose
 * habitat fits (the type's, else the language's), and the draw falls back on the type-narrowed list when none fits.
 * Human Generic and unknown peoples draw among every human culture fitting the climate; without a climate, Human
 * Generic keeps its European list and an unknown people gets no culture. From TRIBAL_MAX_POPULATION inhabitants,
 * tribal cultures leave every list; a language left with none takes the settled human cultures fitting the site.
 */
export function pickMuCulture(base: FmgNameBase | undefined, types: string | readonly (string | undefined)[] | undefined, seed: string, site: CultureSite = {}): string | undefined {
  const fantasy = !!base && FANTASY_BASES.has(base);
  const large = (site.population ?? 0) >= TRIBAL_MAX_POPULATION;
  const settled = (list: readonly string[]): readonly string[] => (large ? list.filter(c => !TRIBAL_CULTURES.has(c)) : list);
  const known = base ? FMG_BASE_CULTURES[base] : [];
  let pool: readonly string[] = settled((!base || base === 'Human Generic') && site.zone ? humanCultures() : known);
  if (!pool.length && known.length && !fantasy) pool = settled(humanCultures());
  if (base === 'Elven' && site.capital) pool = [...pool, 'wizard-city'];
  // Large towns do not camp, even when FMG calls them Nomadic.
  const nomadic = isNomadic(types) && !large;
  const named = (typeof types === 'string' ? [types] : (types ?? [])).map(t => t?.trim().toLowerCase() ?? '').filter(t => TYPE_CULTURES[t]);
  if (!named.length && site.lake) named.push('lake');
  // A nomadic burg or people lives as nomads whatever the other type says.
  const suited = nomadic ? TYPE_CULTURES.nomadic : [...new Set(named.flatMap(t => TYPE_CULTURES[t]))];
  const both = pool.filter(culture => suited.includes(culture));
  const narrowed = both.length ? both : nomadic && !fantasy ? suited : pool;
  const fallback = nomadic ? (fantasy ? [] : suited) : narrowed !== pool ? pool : [];
  const fits = fitting(narrowed, site);
  const others = fits.length ? fits : fitting(fallback, site);
  const choices = (others.length ? others : narrowed).filter(culture => !EMBED_DISABLED_CULTURES.has(culture));
  if (fantasy) return choices.length ? draw(choices, `culture:${seed}`) : undefined;
  const organic = (list: readonly string[]) => list.filter(culture => FMG_ORGANIC_CULTURES.has(culture) && !EMBED_DISABLED_CULTURES.has(culture));
  // Naval/type filters may contain only a planned template. The source's regional
  // organic cousins still build a functioning port; the port flag controls its works.
  const ruralPool = organic(narrowed).length ? organic(narrowed) : organic(pool);
  const preferred = fitting(ruralPool, site);
  const hunting = (typeof types === 'string' ? [types] : (types ?? [])).some(type => type?.trim().toLowerCase() === 'hunting');
  const rural = preferred.length ? preferred : ruralPool;
  if (hunting && (site.population ?? 0) < mapping.selection.smallHuntingBelow && rural.length) return draw(rural, `culture:${seed}`);
  const candidates = [...new Set([...choices, ...preferred])];
  const weighted = candidates.flatMap(culture => Array<string>(FMG_ORGANIC_CULTURES.has(culture) ? mapping.selection.organicWeight : mapping.selection.otherWeight).fill(culture));
  return weighted.length ? draw(weighted, `culture:${seed}`) : undefined;
}

/** Whether a burg type or culture type is Nomadic. */
export function isNomadic(types: string | readonly (string | undefined)[] | undefined): boolean {
  return (typeof types === 'string' ? [types] : (types ?? [])).some(t => !!t && LIFESTYLE_TYPES.has(t.trim().toLowerCase()));
}

const key = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
const BASE_BY_KEY: Readonly<Record<string, FmgNameBase>> = Object.fromEntries(FMG_NAME_BASES.map(base => [key(base), base]));

/** The FMG name base behind a culture name (default culture name, else a base name typed as culture). */
export function fmgNameBase(cultureName: string): FmgNameBase | undefined {
  const k = key(cultureName);
  return FMG_CULTURE_BASES[k] ?? BASE_BY_KEY[k] ?? FMG_BASE_ALIASES[k];
}

/** Magna Urbis culture and toponym language for an FMG culture name, or an empty object. */
export function muCultureForFmg(cultureName: string): { culture?: string; language?: string } {
  const base = fmgNameBase(cultureName);
  return base ? FMG_BASE_TO_MU[base] : {};
}

/** FMG default units (options-model.ts): population scale 1000 people per point, urbanization rate 1. */
export const FMG_POPULATION_SCALE = 1000;
export const FMG_URBANIZATION_RATE = 1;

/** The FMG name base for a culture's `base`: an index in FMG's default order, or a base name. */
export function fmgBaseOf(base: string | number): FmgNameBase | undefined {
  if (typeof base === 'number') return Number.isInteger(base) ? FMG_NAME_BASES[base] : undefined;
  const k = key(base);
  return /^\d+$/.test(k) ? FMG_NAME_BASES[Number(k)] : (BASE_BY_KEY[k] ?? FMG_BASE_ALIASES[k]);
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
