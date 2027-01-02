/** The crowns from above of the Satellite trees, as the town map draws them. */
import { FOREST_CROWN_PIGMENTS, forestHash } from '../../../../../rust/bridge/terrainForest';
import { PLAN_TONE, barePlan, forestSpan, tintOf, townSpecies } from '../../vegetation/species';
import { AUTUMN_LEAF, SPRING_LEAF, type CanopyTree } from '../../cityGrove';
import { townTreeFamily, type TreeBrush, type TreeSeason } from '../../paintedTrees';

export { FOREST_PLANS as TOWN_PLANS } from '../../world/forestPlans';

/** Match TreeYards.modelled, the yard forms in terrain3dTrees and the rotation and frame in forestSheets.
 * The planting is unchanged, only the space needed for the tips varies by model. */
export function satelliteTownTreeBrush(tree: Pick<CanopyTree, 'seed' | 'site' | 'culture'>, biome: string | undefined, season: TreeSeason): TreeBrush {
  const { name, conifer, palm, deciduous } = townTreeFamily(tree, biome);
  const tint = (forestHash(tree.seed | 0, 17, 0, 0x5eed) >>> 24) / 256;
  const turn = Math.fround(tint * 6.2831853);
  const variant = Math.fround(turn * Math.fround(3.77)) % 1;
  const species = townSpecies(name, conifer, palm, variant, tree.culture);
  const half = forestSpan(turn, species);
  const bare = deciduous && species > 0 && barePlan(species) > 0 && season.leaf < 0.5;
  const dry = biome === 'desert' || biome === 'steppe';
  const p = FOREST_CROWN_PIGMENTS;
  const pigment = conifer ? (dry ? p.dryConifer : p.conifer) : dry ? p.dry : biome === 'tropical' ? p.tropical : p.broad;
  const colour = pigment.map((c, i) => {
    let value = c * (0.86 + 0.28 * tint) * tintOf(species)[i] * PLAN_TONE[i];
    if (deciduous && !bare) {
      value += (AUTUMN_LEAF[i] - value) * 0.65 * season.autumn;
      value += (SPRING_LEAF[i] - value) * 0.18 * season.spring;
    }
    return value;
  }) as TreeBrush['tint'];
  return { brush: bare || (species === 0 && variant >= 0.5) ? barePlan(species) : species, half, turn, tint: colour, snow: season.snow, mirror: false };
}
