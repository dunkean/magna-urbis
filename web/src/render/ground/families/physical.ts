/**
 * The Physical pass graph (`physicalPasses`) and its fast-path family for the plain looks: Satellite, floor-only Satellite
 * (satellite-light) and the four diagnostics. physical-looks.ts builds the same graph with its variant hooks for every
 * other non-cavern Physical recipe.
 */
import PHYSICAL_COVER from '../glsl/physical.glsl?raw';
import { crownShadePass } from '../modules/crownShade';
import { crownCellsPass } from '../modules/crownCells';
import { CROWN_FOOTPRINT_LIMIT, crownsPass } from '../modules/crowns';
import { landEnvPass } from '../modules/landEnv';
import { landGroundPass } from '../modules/landGround';
import { landHoldingPass } from '../modules/landHolding';
import { landPaintPass } from '../modules/landPaint';
import { landSitePass } from '../modules/landSite';
import { landStandPass } from '../modules/landStand';
import { landCoverWordsPass, landFinishPass } from '../modules/physical/landFinish';
import { waterPasses, WATER_SITE_OUTPUTS } from '../modules/water';
import { WORLD_MAX_SIDE, WORLD_TEXEL_METRES, worldPass } from '../modules/world';
import { GROUND_MODULES } from '../moduleRegistry';
import { outputNames as names, words, type GroundFamily, type GroundOutput, type GroundPass } from '../assemble';

// Substrate and lithology in one word, environment province and mosaic in the other (modules/world.glsl).
const WORLD: GroundOutput[] = [
  { name: 'world0', format: 'rgba32ui' },
  { name: 'world1', format: 'rg32ui' },
];
const SITE = words('site', 4);
const LAND = words('land', 4);
const ENV = words('env', 2);
const HOLDING = words('holding', 1);
const PAINT = words('paint', 2);
const CROWN = words('crown', 2);
const SHADE = words('shade', 2);
const STAND = words('stand', 3);

// No stand resolves a crown from this footprint on (crowns.ts), and none without crowns: land-cover then never reads the crown words.
// The Diagnostic looks skip the occupation and forest stages altogether (land.rs skip_occupation).
const noStands: GroundPass['skip'] = context => context.recipe.kind === 'physical' && (context.recipe.forest?.crowns === false || context.recipe.appearance?.kind === 'diagnostic');
const noCrowns: GroundPass['skip'] = (context, metres) => context.modelledTrees === true || metres >= CROWN_FOOTPRINT_LIMIT || (context.recipe.kind === 'physical' && (context.recipe.forest?.crowns === false || context.recipe.appearance?.kind === 'diagnostic'));

/** The variant hooks of the Physical graph: the crown outline and shading modules, the land finish, the water look. */
export interface PhysicalVariant {
  /** crownStyle / crownShadeStyle (plain) or their brushed variants (render3d-brush). */
  crownStyle: string;
  crownShadeStyle: string;
  /** land-cover writes cover0..1 and land-finish (the Neural, brushed Multiscale and PaperWash finishes) the water-site words. */
  finish: boolean;
  /** 'read': the authored water looks (water-look pass, look-reading water-ice and water-compose). */
  look: 'none' | 'read';
}

/** B-passes.md then C-passes.md: noise fields once per world; per tile the land site, environment, ground, holdings, paint,
 * stands, crowns, crown shading and cover (then the land finish), then the water passes. */
export function physicalPasses({ crownStyle, crownShadeStyle, finish, look }: PhysicalVariant): GroundPass[] {
  const cover = words('cover', 2);
  const coverReads = [...names(LAND), ...names(PAINT), ...names(SHADE), ...names(STAND)];
  return [
    { name: 'world', kind: 'world', modules: ['world', 'noise', 'climate'], main: worldPass, outputs: WORLD, metres: WORLD_TEXEL_METRES, maxSide: WORLD_MAX_SIDE },
    { name: 'land-site', kind: 'tile', modules: ['landSite'], main: landSitePass, outputs: SITE, reads: names(WORLD) },
    { name: 'land-env', kind: 'tile', modules: ['landEnv'], main: landEnvPass, outputs: ENV, reads: [...names(SITE), ...names(WORLD)] },
    { name: 'land-ground', kind: 'tile', modules: ['landGround'], main: landGroundPass, outputs: LAND, reads: [...names(SITE), ...names(ENV)] },
    // Without a holdings raster land-paint does not read the holding word.
    { name: 'land-holding', kind: 'tile', modules: ['landHolding'], main: landHoldingPass, outputs: HOLDING, reads: names(LAND), skip: context => !context.source.landDetail },
    { name: 'land-paint', kind: 'tile', modules: ['landPaint'], main: landPaintPass, outputs: PAINT, reads: [...names(LAND), ...names(HOLDING)] },
    // The stand stage of the forest (stand mean and mosaic), split from land-cover for FXC; land-cover reads it under the same condition.
    { name: 'land-stand', kind: 'tile', modules: ['landStand'], main: landStandPass, outputs: STAND, reads: [...names(LAND), ...names(PAINT)], skip: noStands },
    // The crown search in two halves for FXC: the alive crowns once per candidate cell of the tile (rooting included), then
    // per pixel those crowns built and blended where the pixel's stand shows crowns.
    { name: 'land-crown-cells', kind: 'tile', modules: ['crownCells'], main: crownCellsPass, outputs: words('crownCell', 1), reads: ['stand0'], skip: noCrowns },
    { name: 'land-crowns', kind: 'tile', modules: [crownStyle, 'crownHit', 'crownPack'], main: crownsPass, outputs: CROWN, reads: ['crownCell0', 'stand0'], skip: noCrowns },
    { name: 'land-crown-shade', kind: 'tile', modules: [crownShadeStyle, 'crownShade'], main: crownShadePass, outputs: SHADE, reads: [...names(LAND), ...names(CROWN)], skip: noCrowns },
    ...(finish
      ? ([
          { name: 'land-cover', kind: 'tile', modules: ['landCover', 'waterSite'], main: landCoverWordsPass, outputs: cover, reads: coverReads },
          { name: 'land-finish', kind: 'tile', modules: ['landFinish'], main: landFinishPass, outputs: [...WATER_SITE_OUTPUTS], reads: [...names(cover), ...names(LAND), ...names(PAINT)] },
        ] satisfies GroundPass[])
      : [{ name: 'land-cover', kind: 'tile', modules: ['landCover', 'waterSite'], main: PHYSICAL_COVER, outputs: [...WATER_SITE_OUTPUTS], reads: coverReads } satisfies GroundPass]),
    ...waterPasses({ look }),
  ];
}

/** The fast path: no land finish, no water look and physical river widths, so its programs carry none of that code. */
export const PHYSICAL_FAMILY: GroundFamily = {
  name: 'physical',
  priority: 1,
  registry: GROUND_MODULES,
  // Physical river widths only (V2 traits): no screen-width code in its capsule loops (waterLookWidthPhysical).
  substitute: { waterLookWidth: 'waterLookWidthPhysical' },
  matches: recipe => recipe.kind === 'physical' && recipe.terrain?.kind !== 'cavern' && !recipe.water.look && (!recipe.appearance || recipe.appearance.kind === 'diagnostic') && (!recipe.water.riverWidth || recipe.water.riverWidth === 'physical'),
  passes: physicalPasses({ crownStyle: 'crownStyle', crownShadeStyle: 'crownShadeStyle', finish: false, look: 'none' }),
};
