/** Small subset of the Satellite model atlas used by the town map. The last row holds the bare deciduous models. */
import { FOREST_CROWN_PIGMENTS, forestHash } from '../../../../../rust/bridge/terrainForest';
import { AUTUMN_LEAF, SPRING_LEAF, type CanopyTree } from '../../cityGrove';
import { townTreeFamily, type TreeBrush, type TreeSeason } from '../../paintedTrees';

export const TOWN_PLANS = { columns: 3, rows: 4, cell: 128 } as const;

/** Match TreeYards.modelled, the yard forms in terrain3dTrees and the rotation and frame in forestSheets.
 * The planting is unchanged, only the space needed for the tips varies by model. */
export function satelliteTownTreeBrush(tree: Pick<CanopyTree, 'seed' | 'site' | 'culture'>, biome: string | undefined, season: TreeSeason): TreeBrush & { heightPerRadius: number } {
  const { conifer, palm, deciduous, tree: trunk } = townTreeFamily(tree, biome);
  const heightPerRadius = conifer ? 4.2 : palm ? 3.4 : trunk ? 2.7 : 1.2;
  const tint = (forestHash(tree.seed | 0, 17, 0, 0x5eed) >>> 24) / 256;
  const turn = Math.fround(tint * 6.2831853);
  const variant = Math.fround(turn * Math.fround(3.77)) % 1;
  const row = palm ? 7 + Number(variant >= 0.52) : conifer ? 4 + Number(variant >= 0.5) : Math.floor(variant * 3);
  const half = palm ? (row === 7 ? 3.4 * 0.37 : 1.39) : conifer ? 4.2 * 0.305 : 1.12;
  const bare = deciduous && !conifer && !palm && season.leaf < 0.5;
  const dry = biome === 'desert' || biome === 'steppe';
  const p = FOREST_CROWN_PIGMENTS;
  const pigment = conifer ? (dry ? p.dryConifer : p.conifer) : dry ? p.dry : biome === 'tropical' ? p.tropical : p.broad;
  const colour = pigment.map((c, i) => {
    let value = c * (0.86 + 0.28 * tint);
    if (deciduous && !bare) {
      value += (AUTUMN_LEAF[i] - value) * 0.65 * season.autumn;
      value += (SPRING_LEAF[i] - value) * 0.18 * season.spring;
    }
    return value;
  }) as TreeBrush['tint'];
  return { brush: bare ? row + 9 : row, half, turn, tint: colour, snow: season.snow, mirror: false, heightPerRadius };
}
