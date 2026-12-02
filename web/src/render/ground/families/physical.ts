/** The Physical family (Satellite / render-v2): its pass graph over the shared module registry. */
import PHYSICAL_COVER from '../glsl/physical.glsl?raw';
import { crownShadePass } from '../modules/crownShade';
import { CROWN_FOOTPRINT_LIMIT, crownsPass } from '../modules/crowns';
import { landEnvPass } from '../modules/landEnv';
import { landGroundPass } from '../modules/landGround';
import { landHoldingPass } from '../modules/landHolding';
import { landPaintPass } from '../modules/landPaint';
import { landSitePass } from '../modules/landSite';
import { WATER_PASSES, WATER_SITE_OUTPUTS } from '../modules/water';
import { WORLD_MAX_SIDE, WORLD_TEXEL_METRES, worldPass } from '../modules/world';
import { GROUND_MODULES } from '../moduleRegistry';
import type { GroundFamily, GroundOutput, GroundPass } from '../assemble';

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
// The Diagnostic looks skip the occupation and forest stages altogether (land.rs skip_occupation).
const noCrowns: GroundPass['skip'] = (context, metres) => metres >= CROWN_FOOTPRINT_LIMIT || (context.recipe.kind === 'physical' && (context.recipe.forest?.crowns === false || context.recipe.appearance?.kind === 'diagnostic'));

/** B-passes.md then C-passes.md: noise fields once per world; per tile the land site, environment, ground, holdings, paint,
 * crowns, crown shading and cover, then the water passes. */
export const PHYSICAL_FAMILY: GroundFamily = {
  name: 'physical',
  registry: GROUND_MODULES,
  // Physical river widths only (V2 traits): no screen-width code in its capsule loops (waterLookWidthPhysical).
  substitute: { waterLookWidth: 'waterLookWidthPhysical' },
  // Satellite, floor-only Satellite (satellite-light) and the four diagnostics (B, physical/look.glsl; water-compose applies the
  // Diagnostic water). Their water is the zoned look C ported. Neural, Multiscale (brushed or not) and PaperWash bake in the
  // physical-looks family; cavern terrain in the cavern family.
  matches: recipe => recipe.kind === 'physical' && recipe.terrain?.kind !== 'cavern' && (!recipe.appearance || recipe.appearance.kind === 'diagnostic') && (!recipe.water.riverWidth || recipe.water.riverWidth === 'physical'),
  passes: [
    { name: 'world', kind: 'world', modules: ['world', 'noise', 'climate'], main: worldPass, outputs: WORLD, metres: WORLD_TEXEL_METRES, maxSide: WORLD_MAX_SIDE },
    { name: 'land-site', kind: 'tile', modules: ['landSite'], main: landSitePass, outputs: SITE, reads: names(WORLD) },
    { name: 'land-env', kind: 'tile', modules: ['landEnv'], main: landEnvPass, outputs: ENV, reads: [...names(SITE), ...names(WORLD)] },
    { name: 'land-ground', kind: 'tile', modules: ['landGround'], main: landGroundPass, outputs: LAND, reads: [...names(SITE), ...names(ENV)] },
    // Without a holdings raster land-paint does not read the holding word.
    { name: 'land-holding', kind: 'tile', modules: ['landHolding'], main: landHoldingPass, outputs: HOLDING, reads: names(LAND), skip: context => !context.source.landDetail },
    { name: 'land-paint', kind: 'tile', modules: ['landPaint'], main: landPaintPass, outputs: PAINT, reads: [...names(LAND), ...names(HOLDING)] },
    // crownStyle / crownShadeStyle: the plain crown outline and shading; physical-looks swaps in the brushed variants.
    { name: 'land-crowns', kind: 'tile', modules: ['crownStyle', 'crowns', 'crownPack'], main: crownsPass, outputs: CROWN, skip: noCrowns },
    { name: 'land-crown-shade', kind: 'tile', modules: ['crownShadeStyle', 'crownShade'], main: crownShadePass, outputs: SHADE, reads: [...names(LAND), ...names(CROWN)], skip: noCrowns },
    { name: 'land-cover', kind: 'tile', modules: ['landCover', 'waterSite'], main: PHYSICAL_COVER, outputs: [...WATER_SITE_OUTPUTS], reads: [...names(LAND), ...names(PAINT), ...names(SHADE)] },
    ...WATER_PASSES,
  ],
};
