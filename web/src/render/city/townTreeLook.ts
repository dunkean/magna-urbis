import type { ResolvedAppearance } from '../appearanceRecipe';
import { GROUND_STYLES } from '../style';
import { cityPaletteLook } from '../style/cityPalette';
import { styleStack } from '../style/spec';

/** A paper wash changes the ground and the houses, not the physical trees.
 * The tops of the town groves, yard stamps and standing grove use this same
 * palette. An explicit house palette still selects its own town artwork. */
export function townTreeLook(appearance: ResolvedAppearance) {
  const ground = GROUND_STYLES[appearance.ground.style];
  const treePalette = ground.physical?.kind === 'paperWash' && appearance.city.palette === 'parchment' ? 'terrain' : appearance.city.palette;
  const material = styleStack(appearance)?.material,
    symbols = material?.kind === 'paper' ? material.symbols : undefined,
    trees = cityPaletteLook(treePalette).townTrees;
  const treeArt = treePalette === 'terrain' ? 'satellite' : symbols ? 'paper' : (ground.paintedMap?.crownAtlas ?? 'painted');
  // The sheet's own wash and ink: a garden tree is one of its woods' marks.
  const sheet = symbols && material?.kind === 'paper' ? { fill: symbols.fill, ink: symbols.ink, paper: material.paper.color, engraved: symbols.drawing === 'scalloped' } : undefined;
  return { treePalette, treeArt, trees: trees && sheet ? { ...trees, sheet } : trees } as const;
}
