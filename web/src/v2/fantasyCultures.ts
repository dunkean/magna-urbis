import mapping from './externalCity/fmgCultureMapping.json';

/** Base cultures of the fantasy group, shared by the studio's culture browser and the city embed's chooser. */
export const FANTASY_CULTURES: ReadonlySet<string> = new Set(['drow-enclave', 'duergar-hold', 'dwarven', 'elven', 'giant-hold', 'gnomish', 'goblin-warren', 'halfling', 'lizardfolk-swamp', 'merfolk-tidal', 'myconid-colony', 'necropolis', 'orcish', 'stilt-town', 'wizard-city']);
/** Cultures the FMG import neither draws nor offers for now: their towns generate too slowly for a preview. */
export const EMBED_DISABLED_CULTURES: ReadonlySet<string> = new Set(mapping.disabledCultures);
