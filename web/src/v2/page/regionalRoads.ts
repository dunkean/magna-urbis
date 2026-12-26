/** The regional roads on request. With places on the map they are routed again between them; without any, the requested exits are joined
 * from edge to edge, and the places founded or generated later join these roads (recipe `region.roads.land`). */
import type { PageActions, PageState } from './contract';
import { effectiveRegionalExits } from '../regionalExits';

/** The roads of this map were made, with its places or before them. */
export const hasRegionalRoads = (state: PageState): boolean => !!state.world?.settlements?.length || !!state.settings.region?.roads?.land;

export const canMakeRegionalRoads = (state: PageState): boolean => !state.busy && !!state.world && state.settings.region?.roads !== null && (!!state.world.settlements?.length || (state.settings.runtime?.backend ?? 'typescript') !== 'typescript');

export async function makeRegionalRoads(state: PageState, actions: PageActions): Promise<boolean> {
  if (!canMakeRegionalRoads(state) || state.world!.settlements?.length) return actions.generate('roads');
  const region = (state.settings.region ??= {}),
    before = region.roads,
    { land: _made, ...roads } = before ?? {};
  // Automatic counts are read again from the recipe of today, then kept: the places added later do not change them.
  region.roads = roads;
  region.roads = { ...roads, land: { culture: state.settings.options.culture, exits: effectiveRegionalExits(state.settings) } };
  actions.touchRecipe();
  const done = await actions.generate('roads');
  if (!done && state.settings.region === region) {
    if (before) region.roads = before;
    else delete region.roads;
    actions.touchRecipe();
  }
  return done;
}
