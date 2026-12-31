/**
 * The parts of the land in the new interface: the shape of a field, a wood or a marsh in its card and in the Land use
 * tool, the farm in its card, the construction layers in the look. Their first places in the full interface stay
 * hidden while this one is shown (beta.css), so that none appears twice. Beside them, what a quarter or a block becomes.
 */
import type { PageActions, PageState } from '../page/contract';
import { mountConstructionLayers } from '../constructionLayers';
import { landShapes, mountLandShape } from '../landShapes';
import { mountFarmEdit } from '../page/farmEdit';
import { areaId, mountAreaUse } from '../page/shapeTools';
import { mountPaletteSection, paletteTarget, type PaletteKind } from '../page/paletteSection';
import { sitePaletteTarget } from '../buildingPalettes';
import { cardPart, lookGroup, toolTray } from './slots';

export const LAYERS_GROUP = 'Construction layers';

/** What a quarter or a block becomes, first in its card. The same choice in the page's own form is hidden (beta.css). */
export function mountAreaParts(state: PageState): void {
  for (const kind of ['quarter', 'block'] as const)
    cardPart(kind, (host, { town, chain }) => {
      const { index } = chain[0],
        id = town && areaId(state, town, kind, index);
      return id ? mountAreaUse(host, state, { town, kind, id, index }) : undefined;
    });
}
/** The roof and wall colours of a town, an area or a house, on its card. */
export function mountPaletteParts(state: PageState, actions: PageActions): void {
  for (const kind of ['farm', 'isolated'] as const) cardPart(kind, (host, { chain }) => mountPaletteSection(host, state, actions, sitePaletteTarget(state.world, kind, chain[0].index)).dispose);
  for (const kind of ['settlement', 'quarter', 'block', 'parcel', 'building'] as PaletteKind[])
    cardPart(kind, (host, { town, chain }) => mountPaletteSection(host, state, actions, town === undefined ? undefined : paletteTarget(state, town, kind, chain[0].hit?.index ?? chain[0].index)).dispose);
}
export function mountLandParts(state: PageState, actions: PageActions): void {
  cardPart('land', (host, { chain }) => {
    const tool = landShapes(state, actions),
      off = mountLandShape(host, state, actions);
    tool.start();
    // Its own outline, with the points to pull.
    if (tool.select(chain[0].point)) state.selectionOutline.set();
    return () => {
      off();
      tool.stop();
    };
  });
  cardPart('farm', (host, { chain }) => mountFarmEdit(host, state, actions, chain[0].index));
  toolTray('land', host => {
    const off = mountLandShape(host, state, actions);
    return () => {
      off();
      landShapes(state, actions).stop();
    };
  });
  lookGroup(LAYERS_GROUP, host => {
    const off = mountConstructionLayers(host, state, actions),
      // The legend comes with the layer: it stays in sight of the choice.
      grown = new ResizeObserver(() => host.contains(document.activeElement) && host.scrollIntoView({ block: 'nearest' }));
    grown.observe(host);
    return () => {
      grown.disconnect();
      off();
    };
  });
}
