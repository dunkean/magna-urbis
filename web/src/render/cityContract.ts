import type { ResolvedAppearance } from './appearanceRecipe';

const NO_REGIONAL_STREETS: readonly import('../../../rust/bridge/urban').Street[] = Object.freeze([]);
/** Hidden roads keep a stable input identity: they must not rebuild bridges and ground tiles on every refresh. */
export function cityRegionalStreets(appearance: ResolvedAppearance, roads: readonly import('../../../rust/bridge/urban').Street[]) {
  return appearance.composition.networks.roads.visible ? roads : NO_REGIONAL_STREETS;
}
