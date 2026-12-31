/**
 * Custom settlements of the Settlements page. Add settlement: the town's outline follows the pointer and the bar above
 * the map holds its population and culture (simple/shell.ts, simple/townPlacer.ts). The place becomes a custom place (settlementAdd.ts) and joins the displayed world as it
 * stands: the other places and their towns stay, the new place is joined to the nearest road, then only
 * this town is generated. A run that places the settlements again
 * asks whether the custom places are kept. The inspector of a custom place can remove it.
 */
import type { PageActions, PageState } from './contract';
import type { World, Vec2 } from '../../gen/types';
import type { V2Settings, V2UrbanControls } from '../contracts';
import { chooseAction, confirmAction } from '../actionDialog';
import { registerMessages, setText, translate } from '../i18n';
import { registerTexts } from '../editTexts';
import { acceptPlacementEdit, addSettlement, discardCustomSettlements, insertSettlement, withoutSettlement } from '../settlementAdd';
import { writeUrbanControl } from '../urbanControls';
import { recordTownRoads } from '../roadOverrides';
import { connectPlace, roadsOfPlace, withRoadRouter } from '../townRoads';
import { startEditProgress } from './editProgress';
import { editHistoryOf } from './editHistory';
import { isBlank } from '../beta/tracing/blank';
import { editFeedback } from '../editFeedback';
import { settlementDisplayName } from '../mapPresentation';
import { mountBuildingPlaceSearch } from './buildingPlaceSearch';

const NO_ROAD = 'Settlement added without a road: no land route leads to another town or to the edge of the map.';
const ROAD_TO_EDGE = 'Settlement added. Its road leaves the map: no other town can be reached by land.';
registerMessages({
  'Building the new settlement…': { en: 'Building the new settlement…', fr: 'Construction du nouveau lieu…' },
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
  controls?: V2UrbanControls;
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

/** Asks, then removes the settlement from the map and the recipe. */
export async function removeSettlement(state: PageState, actions: PageActions, key: string): Promise<void> {
  const world = state.world;
  if (state.busy || !world) return;
  if (!(await confirmAction('Removing this settlement also removes its built plan and local settings.', { id: 'remove-custom-settlement-dialog', title: 'Remove this settlement', confirmLabel: 'Remove this settlement', danger: true }))) return;
  if (state.busy || state.world !== world) return;
  const next = withoutSettlement(world, state.settings, key);
  state.selectedTown = '';
  await actions.applyDirectMapEdit(world.stats['v2.placementKey'] === undefined ? next : acceptPlacementEdit(next, state.settings, true));
}

/** The "Remove this settlement" button of a custom place's inspector. */
export function appendRemoveCustomSettlement(state: PageState, actions: PageActions, host: HTMLElement, key: string): void {
  if (!state.settings.region?.customPlaces?.some(place => place.key === key)) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet small';
  button.id = 'remove-custom-settlement';
  setText(button, 'Remove this settlement');
  button.onclick = () => void removeSettlement(state, actions, key);
  host.append(button);
}

// A refused run has already reported its reason. Reject the whole edit so history restores the map and recipe.
const refused = Symbol();

/** Adds the settlement at `point`, joins it to the roads and builds it. */
export async function placeSettlement(state: PageState, actions: PageActions, choice: SettlementChoice, point: Vec2): Promise<void> {
  const world = state.world,
    history = editHistoryOf(state);
  if (!world || state.previewBase || state.busy || history?.pending()) return;
  const first = !extendable(state, world),
    // A blank sheet makes no road of its own: its first town too is joined to what was drawn there.
    blank = isBlank(state.settings);
  const connect = choice.connect && (blank || (!first && state.settings.region?.roads !== null));
  const work = first || connect ? startEditProgress(state, 'Add settlement', first ? 'Place and connect' : 'Connecting the new settlement to the roads…', 2) : undefined;
  const run = () => place(state, actions, world, choice, point, first, connect, blank, work);
  try {
    if (history) await history.edit('Settlement added', run);
    else await run();
  } catch (error) {
    if (error !== refused) throw error;
  } finally {
    work?.finish();
  }
}
/** A placement to extend, or a map without places: its roads were made before them, or its last place was removed. */
const extendable = (state: PageState, world: World): boolean => (world.settlements?.length ? !!world.site : world.stats['v2.stage'] === 'region' && (!!state.settings.region?.roads?.land || (!!world.settlements && world.stats['v2.placementKey'] !== undefined)));
async function place(state: PageState, actions: PageActions, world: World, choice: SettlementChoice, point: Vec2, first: boolean, connect: boolean, blank: boolean, work?: ReturnType<typeof startEditProgress>): Promise<void> {
  const key = addSettlement(state.settings, world, { ...choice, position: point });
  // As the settlement inspector's culture field: the town's own culture replaces an inherited cultural template.
  const rust = (state.settings.urban?.backend ?? state.settings.runtime?.backend) !== 'typescript';
  const applyTownSettings = (): void => {
    state.settings.local[key] = { ...state.settings.local[key], culture: choice.culture };
    if (!rust) return;
    writeUrbanControl(state.settings, { kind: 'settlement', key }, 'layout.culture', choice.culture);
    if (choice.controls) {
      const controls = structuredClone(choice.controls);
      controls.layout = { ...controls.layout, culture: choice.culture };
      Object.assign(state.settings.urban!.local![key], controls);
    }
  };
  applyTownSettings();
  if (first) {
    // With no placement to extend, the custom place joins the initial placement.
    actions.touchRecipe();
    if (!(await actions.generate('region', undefined, undefined, undefined, undefined, undefined, true)) || !state.world?.settlements?.some(town => town.key === key)) throw refused;
    // The first placement starts the towns' own settings again.
    applyTownSettings();
    if (!connect) {
      work?.next('Building the new settlement…');
      if (!(await actions.generate('town', key))) throw refused;
      return;
    }
  }
  const shown = state.world!;
  let next = first ? (state.pristine ?? shown) : insertSettlement(state.pristine ?? shown, state.settings, key),
    message = '';
  if (connect) {
    const cancel = document.getElementById('cancel-job')!;
    const stop = new AbortController();
    const stopped = new Promise<never>((_, reject) => cancel.addEventListener('click', () => reject(refused), { signal: stop.signal }));
    state.cancelled = false;
    actions.setBusy(true, false, true);
    const cls = state.settings.region?.roads?.level === 'primitive' ? 'track' : choice.population >= 5000 ? 'main' : 'local';
    const connected = await editFeedback
      .update('roads', () => Promise.race([withRoadRouter(state.settings, route => connectPlace(next, key, roadsOfPlace(choice.population), cls, route, !blank)), stopped]))
      .finally(() => {
        stop.abort();
        if (state.busy) actions.setBusy(false);
      });
    if (state.cancelled || state.world !== shown) throw refused;
    next = connected.world;
    const roads = recordTownRoads(state.settings.roadOverrides, next, key);
    if (roads) state.settings.roadOverrides = roads;
    if (!connected.reached.length) message = shown.settlements?.some(town => town.key !== key) || shown.roads?.length ? NO_ROAD : '';
    else if (world.settlements?.length && connected.reached.every(leads => leads === 'edge')) message = ROAD_TO_EDGE;
  }
  // Stage the placement as the run's input. Only the completed town replaces the displayed map.
  const before = state.pristine;
  const input = shown.stats['v2.placementKey'] === undefined ? next : acceptPlacementEdit(next, state.settings, true);
  state.pristine = input;
  try {
    actions.touchRecipe();
    work?.next('Building the new settlement…');
    if (!(await editFeedback.update('town', () => actions.generate('town', key)))) throw refused;
  } finally {
    if (state.pristine === input) state.pristine = before;
  }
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
