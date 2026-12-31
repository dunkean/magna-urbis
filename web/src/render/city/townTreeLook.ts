import type { ResolvedAppearance } from '../appearanceRecipe';
import { GROUND_STYLES } from '../style';
import { cityPaletteLook } from '../style/cityPalette';

/** A paper wash changes the ground and the houses, not the physical trees.
 * The tops of the town groves, yard stamps and standing grove use this same
 * palette. An explicit house palette still selects its own town artwork. */
export function townTreeLook(appearance: ResolvedAppearance) {
  const ground = GROUND_STYLES[appearance.ground.style];
  const treePalette = ground.physical?.kind === 'paperWash' && appearance.city.palette === 'parchment' ? 'terrain' : appearance.city.palette;
  const treeArt = treePalette === 'terrain' ? 'satellite' : (ground.paintedMap?.crownAtlas ?? 'painted');
  return { treePalette, treeArt, trees: cityPaletteLook(treePalette).townTrees } as const;
}
