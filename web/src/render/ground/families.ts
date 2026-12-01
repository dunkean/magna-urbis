/**
 * Ground families: the pass graph of each recipe the GPU bakes. Modules are discovered from ground/modules/*.ts (any
 * exported GroundModule), so a module file joins the registry by existing; the passes name what they call.
 */
import PHYSICAL_COVER from './glsl/physical.glsl?raw';
import { crownShadePass } from './modules/crownShade';
import { CROWN_FOOTPRINT_LIMIT, crownsPass } from './modules/crowns';
import { landEnvPass } from './modules/landEnv';
import { landGroundPass } from './modules/landGround';
import { landHoldingPass } from './modules/landHolding';
import { landPaintPass } from './modules/landPaint';
import { landSitePass } from './modules/landSite';
import { WATER_PASSES, WATER_SITE_OUTPUTS } from './modules/water';
import { WORLD_MAX_SIDE, WORLD_TEXEL_METRES, worldPass } from './modules/world';
import type { GroundFamily, GroundOutput, GroundPass } from './assemble';
import type { GroundModule } from './module';
import type { MaterialRecipe } from '../style/spec';

const isModule = (value: unknown): value is GroundModule => !!value && typeof value === 'object' && typeof (value as GroundModule).name === 'string' && typeof (value as GroundModule).glsl === 'string' && Array.isArray((value as GroundModule).requires);

function registry(): Map<string, GroundModule> {
  const found = new Map<string, GroundModule>();
  for (const exports of Object.values(import.meta.glob<Record<string, unknown>>('./modules/*.ts', { eager: true }))) for (const value of Object.values(exports)) if (isModule(value)) found.set(value.name, value);
  return found;
}

const words = (prefix: string, count: number, format: GroundOutput['format'] = 'rgba32ui'): GroundOutput[] => Array.from({ length: count }, (_, i) => ({ name: `${prefix}${i}`, format }));
const names = (outputs: readonly GroundOutput[]): string[] => outputs.map(o => o.name);
const WORLD = words('world', 3, 'rgba16f');
const SITE = words('site', 4);
const LAND = words('land', 4);
const ENV = words('env', 2);
const HOLDING = words('holding', 1);
const PAINT = words('paint', 2);
const CROWN = words('crown', 2);
const SHADE = words('shade', 2);

// No stand resolves a crown from this footprint on (crowns.ts), and none without crowns: land-cover then never reads the crown words.
const noCrowns: GroundPass['skip'] = (context, metres) => metres >= CROWN_FOOTPRINT_LIMIT || context.recipe.forest?.crowns === false;

/** B-passes.md then C-passes.md: noise fields once per world; per tile the land site, environment, ground, holdings, paint,
 * crowns, crown shading and cover, then the water passes. */
export const PHYSICAL_FAMILY: GroundFamily = {
  name: 'physical',
  registry: registry(),
  passes: [
    { name: 'world', kind: 'world', modules: ['world', 'noise', 'climate'], main: worldPass, outputs: WORLD, metres: WORLD_TEXEL_METRES, maxSide: WORLD_MAX_SIDE },
    { name: 'land-site', kind: 'tile', modules: ['landSite'], main: landSitePass, outputs: SITE, reads: names(WORLD) },
    { name: 'land-env', kind: 'tile', modules: ['landEnv'], main: landEnvPass, outputs: ENV, reads: [...names(SITE), ...names(WORLD)] },
    { name: 'land-ground', kind: 'tile', modules: ['landGround'], main: landGroundPass, outputs: LAND, reads: [...names(SITE), ...names(ENV)] },
    // Without a holdings raster land-paint does not read the holding word.
    { name: 'land-holding', kind: 'tile', modules: ['landHolding'], main: landHoldingPass, outputs: HOLDING, reads: names(LAND), skip: context => !context.source.landDetail },
    { name: 'land-paint', kind: 'tile', modules: ['landPaint'], main: landPaintPass, outputs: PAINT, reads: [...names(LAND), ...names(HOLDING)] },
    { name: 'land-crowns', kind: 'tile', modules: ['crowns', 'crownPack'], main: crownsPass, outputs: CROWN, skip: noCrowns },
    { name: 'land-crown-shade', kind: 'tile', modules: ['crownShade'], main: crownShadePass, outputs: SHADE, reads: [...names(LAND), ...names(CROWN)], skip: noCrowns },
    { name: 'land-cover', kind: 'tile', modules: ['landCover', 'waterSite'], main: PHYSICAL_COVER, outputs: [...WATER_SITE_OUTPUTS], reads: [...names(LAND), ...names(PAINT), ...names(SHADE)] },
    ...WATER_PASSES,
  ],
};

export const GROUND_FAMILIES: readonly GroundFamily[] = [PHYSICAL_FAMILY];

/** The Physical recipes the GPU bakes: no cavern terrain, no appearance variant, no floor-only forest (variants::finish_light_land). Everything else keeps the Rust producer. */
export function gpuFamilyFor(recipe: MaterialRecipe): GroundFamily | undefined {
  if (recipe.kind !== 'physical' || recipe.appearance || recipe.terrain?.kind === 'cavern') return undefined;
  if (recipe.forest && recipe.forest.floor && !recipe.forest.crowns) return undefined;
  return PHYSICAL_FAMILY;
}
