/**
 * Ground families, one file each under ground/families/ (any exported GroundFamily). A recipe goes to the first family
 * that matches it (materialTiles.ts refuses a recipe none matches).
 */
import type { GroundFamily } from './assemble';
import type { MaterialRecipe } from '../style/spec';

const isFamily = (value: unknown): value is GroundFamily => !!value && typeof value === 'object' && typeof (value as GroundFamily).matches === 'function' && Array.isArray((value as GroundFamily).passes);

export const GROUND_FAMILIES: readonly GroundFamily[] = Object.entries(import.meta.glob<Record<string, unknown>>('./families/*.ts', { eager: true }))
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([, exports]) => Object.values(exports).filter(isFamily));

export function gpuFamilyFor(recipe: MaterialRecipe): GroundFamily | undefined {
  return GROUND_FAMILIES.find(family => family.matches(recipe));
}

/** Satellite is the default look: its family links and warms while another look is shown, so switching finds it ready. */
export const PREWARM_FAMILY: GroundFamily | undefined = GROUND_FAMILIES.find(family => family.name === 'physical');
