/** The last maps of this browser as cards, on the page that starts a new map and in the Open window. */
import { projectWorld, restoreProjectWorld } from '../project';
import { persistedSettings } from './machineDefault';
import type { SavedRecipe } from '../autosave';
import { getLanguage, setText, translate } from '../i18n';
import { registerTexts } from '../editTexts';
import { settlementDisplayName } from '../mapPresentation';
import { forgetMap, keepMap, recentMaps, recentRecipe, type RecentMap } from '../recentMaps';
import type { PageActions, PageState } from './contract';
import './recentMaps.css';

registerTexts(['One named object per building', 'Pick up where you left off', 'This map can no longer be opened.', 'Forget this map']);

const CHANGED = 'v2-recent-maps';
/** The name of the map on screen: its title, or that of its main place. */
export function mapName({ world, settings }: PageState): string | undefined {
  const main = world?.settlements?.find(place => place.main);
  return settings.naming?.title?.trim() || (world && main && settlementDisplayName(world, main.key, settings)) || undefined;
}
/** The map in hand: every later save of it takes the place of the earlier one. */
let current = String(Date.now());
export const currentMapId = (): string => current;
export const holdMapId = (id = String(Date.now())): void => void (current = id);
/** The overview, already drawn on the page. */
export function mapPicture(): string | undefined {
  const canvas = document.querySelector<HTMLCanvasElement>('#minimap');
  try {
    return canvas?.width ? canvas.toDataURL('image/webp', 0.8) : undefined;
  } catch {
    return undefined;
  }
}

/** The map a new one is about to replace. */
export async function keepRecentMap(recipe: SavedRecipe | undefined): Promise<void> {
  if (!recipe?.world) return;
  if (await keepMap({ id: recipe.id ?? String(recipe.savedAt ?? Date.now()), name: recipe.name || recipe.settings.options.seed, savedAt: recipe.savedAt ?? Date.now(), picture: recipe.picture, recipe })) window.dispatchEvent(new Event(CHANGED));
}

/** Keeps the map on screen before another one replaces it. */
export const keepShownMap = (state: PageState): Promise<void> => keepRecentMap(shownRecipe(state));
function shownRecipe(state: PageState): SavedRecipe | undefined {
  if (!state.world || new URLSearchParams(location.search).get('test') === '1') return undefined;
  return { id: current, settings: structuredClone(persistedSettings(state.settings)), mods: state.mods, world: projectWorld(state), view: state.client.viewer.getView(), name: mapName(state), picture: mapPicture(), savedAt: Date.now() };
}

/** A run whose map takes the place of the one on screen: that one joins the recent maps once it is really replaced. */
export async function replaceMap<R>(state: PageState, run: () => Promise<R>): Promise<R> {
  const shown = state.world,
    id = current;
  if (!shown) return run();
  const before = shownRecipe(state);
  holdMapId();
  try {
    return await run();
  } finally {
    if (state.world === shown) holdMapId(id);
    else await keepRecentMap(before);
  }
}

export async function openRecentMap(state: PageState, actions: PageActions, id: string): Promise<void> {
  if (state.busy) return;
  actions.setBusy(true);
  try {
    const recipe = await recentRecipe(id);
    if (!recipe?.world) throw new Error(translate('This map can no longer be opened.'));
    await actions.loadProject({ settings: recipe.settings, mods: recipe.mods, world: restoreProjectWorld(recipe.world) });
    holdMapId(id);
    if (recipe.view) state.client.viewer.setView(recipe.view as never);
  } catch (error) {
    actions.reportAppearanceError(error);
  } finally {
    actions.setBusy(false);
  }
}

function since(at: number): string {
  const format = new Intl.RelativeTimeFormat(getLanguage(), { numeric: 'auto' }),
    minutes = (at - Date.now()) / 60_000;
  if (minutes > -60) return format.format(Math.round(minutes), 'minute');
  return minutes > -60 * 24 ? format.format(Math.round(minutes / 60), 'hour') : format.format(Math.round(minutes / 1440), 'day');
}

/** The cards; the element hides itself while there is none. `done` runs once a map is chosen. */
export function recentMapCards(state: PageState, actions: PageActions, done: () => void = () => {}): HTMLElement {
  const box = document.createElement('section'),
    title = document.createElement('h3'),
    row = document.createElement('div');
  box.className = 'recent-maps';
  box.hidden = true;
  setText(title, 'Pick up where you left off');
  box.append(title, row);
  const card = (map: RecentMap): HTMLElement => {
    const item = document.createElement('div'),
      open = document.createElement('button'),
      name = document.createElement('strong'),
      when = document.createElement('small'),
      drop = document.createElement('button');
    open.type = drop.type = 'button';
    open.dataset.l10nKeep = '';
    if (map.picture) {
      const picture = document.createElement('img');
      picture.src = map.picture;
      picture.alt = '';
      open.append(picture);
    }
    name.textContent = map.name;
    when.textContent = since(map.savedAt);
    open.append(name, when);
    open.onclick = () => {
      if (state.busy) return;
      done();
      void openRecentMap(state, actions, map.id);
    };
    drop.className = 'recent-maps-forget';
    drop.textContent = '×';
    drop.title = translate('Forget this map');
    drop.setAttribute('aria-label', drop.title);
    drop.onclick = () => void forgetMap(map.id).then(fill);
    item.append(open, drop);
    return item;
  };
  async function fill(): Promise<void> {
    const maps = (await recentMaps()).filter(map => !state.world || map.id !== current);
    row.replaceChildren(...maps.map(card));
    box.hidden = !maps.length;
  }
  void fill();
  const refresh = (): void => {
    if (box.isConnected) void fill();
  };
  window.addEventListener(CHANGED, refresh);
  return box;
}

/** The cards of the Open window. */
export function mountRecentMaps(state: PageState, actions: PageActions): void {
  const dialog = document.querySelector<HTMLDialogElement>('#import-dialog');
  if (!dialog) return;
  let cards = recentMapCards(state, actions, () => dialog.close());
  dialog.querySelector('.dialog-head')?.after(cards);
  new MutationObserver(() => {
    if (!dialog.open) return;
    const next = recentMapCards(state, actions, () => dialog.close());
    cards.replaceWith(next);
    cards = next;
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] });
}
