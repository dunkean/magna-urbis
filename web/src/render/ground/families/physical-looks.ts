/**
 * The Physical looks with a land finish (Neural Earth `render`, Multiscale `render3d`, PaperWash `parchment-render`): the
 * Physical pass graph, with land-cover writing cover0..1 and land-finish (physical/landFinish.glsl) turning them into the
 * water-site words before the water passes. Satellite keeps the Physical family without the extra pass.
 */
import { landCoverWordsPass, landFinishPass } from '../modules/physical/landFinish';
import { waterLookPass } from '../modules/physical/waterLook';
import { PHYSICAL_FAMILY } from './physical';
import type { GroundFamily, GroundPass } from '../assemble';

const COVER = [0, 1].map(i => ({ name: `cover${i}`, format: 'rgba32ui' as const }));
// Without an authored water look (invisible water drops it) water-ice and water-compose never read the look words.
const WATER_LOOK: GroundPass = {
  name: 'water-look',
  kind: 'tile',
  modules: ['waterLookStage'],
  main: waterLookPass,
  outputs: [0, 1].map(i => ({ name: `look${i}`, format: 'rgba32ui' as const })),
  reads: ['water0', 'water1', 'fresh0', 'fresh1', 'fresh2'],
  skip: context => context.recipe.kind !== 'physical' || !context.recipe.water.visible || !(context.recipe.water.look?.kind === 'multiscale' || context.recipe.water.look?.kind === 'painted'),
};

function lookPasses(): GroundPass[] {
  return PHYSICAL_FAMILY.passes.flatMap(pass => {
    // Brushed Multiscale (render3d-brush) crowns: the brush variants of the crown style hooks (C, crownStyle.ts).
    if (pass.name === 'land-crowns' || pass.name === 'land-crown-shade') return [{ ...pass, modules: pass.modules.map(m => (m === 'crownStyle' ? 'crownStyleBrush' : m === 'crownShadeStyle' ? 'crownShadeStyleBrush' : m)) }];
    // The authored water pigments come from water-look; water-ice and water-compose read them instead of Satellite's none.
    if (pass.name === 'water-ice' || pass.name === 'water-compose') return [{ ...pass, modules: pass.modules.map(m => (m === 'waterLookNone' ? 'waterLookRead' : m)), reads: [...(pass.reads ?? []), 'look0', 'look1'] }];
    if (pass.name === 'water-fresh') return [pass, WATER_LOOK];
    if (pass.name !== 'land-cover') return [pass];
    const finish: GroundPass = { name: 'land-finish', kind: 'tile', modules: ['landFinish'], main: landFinishPass, outputs: pass.outputs, reads: ['cover0', 'cover1', 'land0', 'land1', 'land2', 'land3', 'paint0', 'paint1'] };
    return [{ ...pass, modules: ['landCover', 'waterSite'], main: landCoverWordsPass, outputs: COVER }, finish];
  });
}

export const PHYSICAL_LOOKS_FAMILY: GroundFamily = {
  name: 'physical-looks',
  registry: PHYSICAL_FAMILY.registry,
  // Their Multiscale and Painted water looks are physical/waterLook.glsl (B); brushed Multiscale crowns are crownStyleBrush (C).
  matches: recipe => recipe.kind === 'physical' && recipe.terrain?.kind !== 'cavern' && (!recipe.water.look || recipe.water.look.kind !== 'cave') && (recipe.appearance?.kind === 'neural' || recipe.appearance?.kind === 'paperWash' || recipe.appearance?.kind === 'multiscale'),
  passes: lookPasses(),
};
