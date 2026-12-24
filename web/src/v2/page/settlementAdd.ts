/**
 * Custom settlements of the Settlements page. Add settlement: the town's outline follows the pointer and the bar above
 * the map holds its population and culture (simple/shell.ts, simple/townPlacer.ts). The place becomes a custom place (settlementAdd.ts) and joins the displayed world as it
 * stands: the other places and their towns stay, the new place is joined to the nearest road, then only
 * this town is generated. A run that places the settlements again
 * asks whether the custom places are kept. The inspector of a custom place can remove it.
 */
import type { PageActions, PageState } from './contract';
import type { World, Vec2 } from '../../gen/types';
import type { V2Settings } from '../contracts';
import { chooseAction, confirmAction } from '../actionDialog';
import { registerMessages, setText, translate } from '../i18n';
import { registerTexts } from '../editTexts';
import { acceptPlacementEdit, addSettlement, discardCustomSettlements, insertSettlement } from '../settlementAdd';
import { writeUrbanControl } from '../urbanControls';
import { recordTownRoads } from '../roadOverrides';
import { connectPlace, roadsOfPlace, withRoadRouter } from '../townRoads';
import { editHistoryOf } from './editHistory';
import { editFeedback } from '../editFeedback';
import { settlementDisplayName } from '../mapPresentation';
import { options } from './dom';
import { mountBuildingPlaceSearch } from './buildingPlaceSearch';

const NO_ROAD = 'Settlement added without a road: no land route leads to another town or to the edge of the map.';
const ROAD_TO_EDGE = 'Settlement added. Its road leaves the map: no other town can be reached by land.';
registerMessages({
  'Add settlement': { en: 'Add settlement', fr: 'Ajouter un lieu' },
  'Connecting the new settlement to the roads…': { en: 'Connecting the new settlement to the roads…', fr: 'Raccordement du nouveau lieu aux routes…' },
  Inhabitants: { en: 'Inhabitants', fr: 'Habitants' },
  'Keep custom settlements?': { en: 'Keep custom settlements?', fr: 'Conserver les lieux personnalisés ?' },
  'Placement draws the settlements again. Custom settlements (added or moved by hand) can stay where they are, with the automatic ones drawn around them.': {
    en: 'Placement draws the settlements again. Custom settlements (added or moved by hand) can stay where they are, with the automatic ones drawn around them.',
    fr: 'Le placement redessine les lieux habités. Les lieux personnalisés (ajoutés ou déplacés à la main) peuvent rester où ils sont, les lieux automatiques étant placés autour d’eux.',
  },
  '{count} custom settlements': { en: '{count} custom settlements', fr: '{count} lieux personnalisés' },
  Keep: { en: 'Keep', fr: 'Conserver' },
  Discard: { en: 'Discard', fr: 'Abandonner' },
  'Remove this settlement': { en: 'Remove this settlement', fr: 'Supprimer ce lieu' },
  'Removing this settlement also removes its built plan and local settings.': { en: 'Removing this settlement also removes its built plan and local settings.', fr: 'Supprimer ce lieu efface aussi son plan bâti et ses réglages locaux.' },
});
registerTexts([NO_ROAD, ROAD_TO_EDGE, 'Settlement added']);

export interface SettlementChoice {
  population: number;
  culture: string;
  name: string;
  connect: boolean;
}

/** Before a run that places the settlements again: keep or discard the custom places. False: the run is cancelled. */
export async function confirmCustomSettlements(state: PageState): Promise<boolean> {
  const custom = state.settings.region?.customPlaces ?? [];
  if (!custom.length) return true;
  const names = custom.map(place => (state.world && settlementDisplayName(state.world, place.key, state.settings)) || place.name || place.key);
  const answer = await chooseAction({
    id: 'custom-settlements-dialog',
    title: 'Keep custom settlements?',
    message: 'Placement draws the settlements again. Custom settlements (added or moved by hand) can stay where they are, with the automatic ones drawn around them.',
    details: [translate('{count} custom settlements').replace('{count}', String(custom.length)) + ' · ' + names.join(', ')],
    cancelValue: 'cancel',
    choices: [
      { value: 'discard', label: 'Discard' },
      { value: 'keep', label: 'Keep', primary: true },
    ],
  });
  if (answer.value === 'discard') discardCustomSettlements(state.settings);
  return answer.value === 'keep' || answer.value === 'discard';
}

/** The custom place leaves the recipe and the displayed world; the other places, their towns and the roads stay. */
function removeCustomSettlement(world: World, settings: V2Settings, key: string): World {
  if (settings.region?.customPlaces) settings.region.customPlaces = settings.region.customPlaces.filter(place => place.key !== key);
  if (!settings.region?.customPlaces?.length) delete settings.region?.customPlaces;
  if (settings.region?.placement?.list) settings.region.placement.list = settings.region.placement.list.filter(place => place.key !== key);
  delete settings.local[key];
  if (settings.urban?.local) delete settings.urban.local[key];
  const own = `:${key}`,
    stats = Object.fromEntries(Object.entries(world.stats).filter(([name]) => !name.endsWith(own)));
  const debug = { ...world.debug },
    cities = { ...(debug.v2RustCities as Record<string, unknown> | undefined) },
    bridges = { ...(debug.v2TownBridges as Record<string, NonNullable<World['bridges']>> | undefined) };
  delete cities[key];
  delete bridges[key];
  debug.v2RustCities = cities;
  debug.v2TownBridges = bridges;
  const settlements = (world.settlements ?? []).filter(place => place.key !== key);
  return {
    ...world,
    debug,
    stats: { ...stats, settlements: settlements.length },
    settlements,
    bridges: [...((debug.v2BaseBridges as World['bridges']) ?? []), ...Object.values(bridges).flat()],
    names: world.names && { ...world.names, entries: world.names.entries.filter(entry => !entry.id.startsWith(`urban:${encodeURIComponent(key)}:`) && entry.sub !== `settlement:${key}`) },
  };
}

/** Asks, then removes the settlement from the map and the recipe. */
export async function removeSettlement(state: PageState, actions: PageActions, key: string): Promise<void> {
  const world = state.world;
  if (state.busy || !world) return;
  if (!(await confirmAction('Removing this settlement also removes its built plan and local settings.', { id: 'remove-custom-settlement-dialog', title: 'Remove this settlement', confirmLabel: 'Remove this settlement', danger: true }))) return;
  if (state.busy || state.world !== world) return;
  const next = acceptPlacementEdit(removeCustomSettlement(world, state.settings, key), state.settings, true);
  state.selectedTown = '';
  await actions.applyDirectMapEdit(next);
}

/** The "Remove this settlement" button of a custom place's inspector. */
export function appendRemoveCustomSettlement(state: PageState, actions: PageActions, host: HTMLElement, key: string): void {
  if (!state.settings.region?.customPlaces?.some(place => place.key === key)) return;
  if (state.world?.settlements?.find(place => place.key === key)?.main) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet small';
  button.id = 'remove-custom-settlement';
  setText(button, 'Remove this settlement');
  button.onclick = () => void removeSettlement(state, actions, key);
  host.append(button);
}

/** Adds the settlement at `point`, joins it to the roads and builds it. */
export async function placeSettlement(state: PageState, actions: PageActions, choice: SettlementChoice, point: Vec2): Promise<void> {
  const world = state.world,
    history = editHistoryOf(state);
  if (!world || state.busy) return;
  // The place, its roads and its streets leave together with one undo.
  if (history && world.settlements?.length && world.site) await history.edit('Settlement added', () => place(state, actions, world, choice, point));
  else await place(state, actions, world, choice, point);
}
async function place(state: PageState, actions: PageActions, world: World, choice: SettlementChoice, point: Vec2): Promise<void> {
  const key = addSettlement(state.settings, world, { ...choice, position: point });
  // As the settlement inspector's culture field: the town's own culture replaces an inherited cultural template.
  const rust = (state.settings.urban?.backend ?? state.settings.runtime?.backend) !== 'typescript';
  const ownCulture = (): void => {
    state.settings.local[key] = { ...state.settings.local[key], culture: choice.culture };
    if (rust) writeUrbanControl(state.settings, { kind: 'settlement', key }, 'layout.culture', choice.culture);
  };
  ownCulture();
  if (!world.settlements?.length || !world.site) {
    // With no placement to extend, the custom place joins the initial placement.
    actions.touchRecipe();
    if (!(await actions.generate('region', undefined, undefined, undefined, undefined, undefined, true)) || !state.world?.settlements?.some(town => town.key === key)) return;
    // The first placement starts the towns' own settings again.
    ownCulture();
    await actions.generate('town', key);
    return;
  }
  let next = insertSettlement(world, state.settings, key),
    message = '';
  if (choice.connect && state.settings.region?.roads !== null) {
    actions.toast('Connecting the new settlement to the roads…');
    const cls = state.settings.region?.roads?.level === 'primitive' ? 'track' : choice.population >= 5000 ? 'main' : 'local';
    const connected = await editFeedback.update('roads', () => withRoadRouter(state.settings, route => connectPlace(next, key, roadsOfPlace(choice.population), cls, route)));
    if (state.world !== world) {
      // Another map meanwhile: the place does not join it.
      state.settings.region!.customPlaces = state.settings.region!.customPlaces?.filter(own => own.key !== key);
      return;
    }
    next = connected.world;
    const roads = recordTownRoads(state.settings.roadOverrides, next, key);
    if (roads) state.settings.roadOverrides = roads;
    if (!connected.reached.length) message = NO_ROAD;
    else if (world.settlements.length && connected.reached.every(leads => leads === 'edge')) message = ROAD_TO_EDGE;
  }
  await editFeedback.update('town', async () => {
    await actions.applyDirectMapEdit(acceptPlacementEdit(next, state.settings, true));
    await actions.generate('town', key, undefined, undefined, undefined, undefined, false, true);
  });
  if (message) actions.toast(message);
}

export function mountSettlementAdd(state: PageState, actions: PageActions, toolbar: HTMLElement): void {
  mountBuildingPlaceSearch(state, actions);
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'add-settlement';
  // Visible from the start: on a map without placement, the new place joins the first placement (towns, roads, villages).
  button.className = 'primary';
  setText(button, 'Add settlement');
  toolbar.append(button);
}
