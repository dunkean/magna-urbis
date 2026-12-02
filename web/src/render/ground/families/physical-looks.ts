/**
 * Every non-cavern Physical recipe the fast path (physical.ts) does not take: the land-finish looks (Neural Earth `render`,
 * Multiscale `render3d` and `render3d-brush`, PaperWash `parchment-render`), the authored water looks, screen-width rivers.
 * The Physical graph with all its variant hooks on: the land finish (a pass-through for no or a diagnostic appearance),
 * the water look stage (skipped without an authored look) and the brushed crowns (their brushes uniform is off unless the
 * recipe asks for them).
 */
import { GROUND_MODULES } from '../moduleRegistry';
import { physicalPasses } from './physical';
import type { GroundFamily } from '../assemble';

export const PHYSICAL_LOOKS_FAMILY: GroundFamily = {
  name: 'physical-looks',
  registry: GROUND_MODULES,
  matches: recipe => recipe.kind === 'physical' && recipe.terrain?.kind !== 'cavern',
  passes: physicalPasses({ crownStyle: 'crownStyleBrush', crownShadeStyle: 'crownShadeStyleBrush', finish: true, look: 'read' }),
};
