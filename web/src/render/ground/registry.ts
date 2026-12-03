/**
 * Ground families, one file each under ground/families/ (any exported GroundFamily). A recipe goes to the matching family
 * of highest priority (a fast path before its general family); every recipe the styles emit matches one (tested).
 */
import type { GroundFamily } from './assemble';
import type { MaterialRecipe } from '../style/spec';

const isFamily = (value: unknown): value is GroundFamily => !!value && typeof value === 'object' && typeof (value as GroundFamily).matches === 'function' && Array.isArray((value as GroundFamily).passes);

export const GROUND_FAMILIES: readonly GroundFamily[] = Object.entries(import.meta.glob<Record<string, unknown>>('./families/*.ts', { eager: true }))
  .flatMap(([, exports]) => Object.values(exports).filter(isFamily))
  .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.name.localeCompare(b.name));

export function gpuFamilyFor(recipe: MaterialRecipe): GroundFamily | undefined {
  return GROUND_FAMILIES.find(family => family.matches(recipe));
}

/** The families the style menu reaches, the default look's first (Satellite and painted satellite: physical; Painted
 * map; the paper looks' tilt): each links and warms while another look is shown, so a switch finds it ready. */
export const PREWARM_FAMILIES: readonly GroundFamily[] = ['physical', 'painted-map', 'paper'].map(name => GROUND_FAMILIES.find(family => family.name === name)!);
