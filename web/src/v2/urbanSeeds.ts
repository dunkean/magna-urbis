import type { UrbanSeedStage, V2Settings } from './contracts';
import type { LayoutConfig } from '../../../rust/bridge/urbanConfig';
import type { Layout } from '../../../rust/bridge/urban';
import type { World } from '../gen/types';
import { readGenerationSeed, rerollSeed, seedRoot, setStepSeed, stepSeed, writeGenerationSeed } from '../../../rust/bridge/generationSeed';
import { effectiveRegionalExits } from './regionalExits';
import { localRoadEdits } from './roadMap';

export const URBAN_SEED_STAGES: readonly UrbanSeedStage[] = ['composition', 'streets', 'parcels', 'programme', 'buildings', 'houses'];

/** Keep the historical draw exactly when no independent city seed is set. */
export function urbanSeed(settings: V2Settings, key: string, stage?: UrbanSeedStage): string {
  const local = settings.urban?.local?.[key],
    global = settings.urban;
  const inherited = local?.seed ?? global?.seed ?? settings.local[key]?.seed ?? seedRoot(settings.options.seed);
  const base = stepSeed(settings.options.seed, `city/${key}/default`, stepSeed(settings.options.seed, 'city/*/default', inherited));
  return stage ? stepSeed(settings.options.seed, `city/${key}/${stage}`, stepSeed(settings.options.seed, `city/*/${stage}`, local?.seeds?.[stage] ?? global?.seeds?.[stage] ?? base)) : base;
}

/** Include older projects' sparse urban choices without mutating a recipe while sharing it. */
export function portableGenerationSeed(settings: V2Settings) {
  const parsed = readGenerationSeed(settings.options.seed);
  const globalDefault = settings.urban?.seed;
  const keep = (key: string, seed: string | undefined) => {
    if (seed !== undefined && parsed.variations[key] === undefined) parsed.variations[key] = seed;
  };
  keep('city/*/default', settings.urban?.seed);
  for (const [stage, seed] of Object.entries(settings.urban?.seeds ?? {})) keep(`city/*/${stage}`, seed);
  for (const [key, controls] of Object.entries(settings.urban?.local ?? {})) {
    keep(`city/${key}/default`, controls.seed);
    for (const [stage, seed] of Object.entries(controls.seeds ?? {})) keep(`city/${key}/${stage}`, seed);
  }
  if (globalDefault === undefined) for (const [key, options] of Object.entries(settings.local)) keep(`city/${key}/default`, options.seed);
  return parsed;
}

export function migrateUrbanSeeds(settings: V2Settings): void {
  const parsed = portableGenerationSeed(settings);
  for (const controls of Object.values(settings.urban?.local ?? {})) {
    delete controls.seed;
    delete controls.seeds;
  }
  for (const options of Object.values(settings.local)) delete options.seed;
  if (settings.urban) {
    delete settings.urban.seed;
    delete settings.urban.seeds;
  }
  settings.options.seed = writeGenerationSeed(parsed);
}

/** Each target owns its draw, so retrying a selection never changes its neighbours or upstream recipe. */
export function rerollUrbanSeeds(settings: V2Settings, keys: readonly string[], stage: UrbanSeedStage): void {
  if (!keys.length) return;
  migrateUrbanSeeds(settings);
  settings.options.seed = rerollSeed(
    settings.options.seed,
    keys.map(key => `city/${key}/${stage}`),
  );
}

/** A new complete variant of one place; regional population and neighbour draws stay fixed. */
export function rerollSettlement(settings: V2Settings, key: string): void {
  migrateUrbanSeeds(settings);
  const recipe = readGenerationSeed(settings.options.seed);
  const prefix = `city/${key}/`;
  // One new town draw already includes its streets, parcels and buildings. Only
  // stages with an explicit regional draw need a local variation of that draw.
  const steps = [prefix + 'default'];
  for (const stage of URBAN_SEED_STAGES) {
    if (recipe.variations[`city/*/${stage}`] !== undefined) steps.push(prefix + stage);
    else delete recipe.variations[prefix + stage];
  }
  settings.options.seed = rerollSeed(writeGenerationSeed(recipe), steps);
}

/** A lone town owns its automatic approaches. A shared regional network or edited road stays fixed. */
export function rerollTownEntrances(settings: V2Settings, world: World | undefined | null, keys: readonly string[]): boolean {
  const towns = world?.settlements?.filter(place => place.cls !== 'farmstead');
  if (keys.length !== 1 || towns?.length !== 1 || towns[0].key !== keys[0]) return false;
  const edits = localRoadEdits(world!, settings.roadOverrides);
  if (edits?.fromDisabled || Object.keys(edits?.routes ?? {}).length || Object.keys(edits?.exits ?? {}).length || Object.values(edits?.towns ?? {}).some(roads => roads.length)) return false;
  if (!settings.runtime || settings.runtime.backend === 'typescript' || settings.decor || settings.region?.fmgAnchor || settings.region?.roads === null) return false;
  if (Object.values(effectiveRegionalExits(settings)).reduce((count, exits) => count + exits, 0) < 2) return false;
  settings.options.seed = rerollSeed(settings.options.seed, ['settle-roads']);
  return true;
}

/** The editor shows effective values; sparse overrides remain an implementation detail. */
export function setUrbanSeed(settings: V2Settings, key: string, stage: UrbanSeedStage, seed: string): void {
  migrateUrbanSeeds(settings);
  settings.options.seed = setStepSeed(settings.options.seed, `city/${key}/${stage}`, seed);
}

/** Reuse the native quarter-edit splice: it freezes composition, outlines and main streets.
 * Only the random streams of interior cuts and closes receive a new salt. */
export function streetSeedConfig(config: LayoutConfig, composition: readonly Layout[], seed: string): LayoutConfig {
  const quarters = { ...config.overrides?.quarters };
  for (let i = 0; i < (composition[0]?.quarters.length ?? 0); i++) {
    const previous = quarters[String(i)];
    let hash = 2166136261;
    for (const char of `${seed}/${i}/${previous?.salt ?? 0}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    quarters[String(i)] = { ...previous, salt: ((hash >>> 0) % 2147483647) + 1 };
  }
  return { ...config, overrides: { ...config.overrides, quarters } };
}
