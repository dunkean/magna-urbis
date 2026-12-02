/**
 * The map's appearance: the style selector, scene and render controls, and the refresh that applies them to the map
 * (a newer refresh supersedes one in flight). Also recovers from a lost map GPU context.
 * Mounted by main.ts after the map client; generation, naming and the inspectors call its refreshes.
 */
import type { PageActions, PageState } from './contract';
import { insertHTML, registerMessages, setText, translate } from '../i18n';
import { mountSceneControls } from '../sceneControls';
import { mountRenderControls, currentComposition, writeAppearanceControl, appearanceCustomized } from '../renderControls';
import { markStyleCustomized } from '../../ui/renderStyleCustomization';
import type { CompositionRecipe } from '../../render/composition';
import { savedStyles } from './savedStyles';
import { MAP_GPU_LIGHTER_EVENT, MAP_GPU_LIGHTER_MESSAGE } from '../../ui/glContextRecovery';
import { mountViewLoadingIndicator, watchDisplayPending } from '../viewLoadingIndicator';
import { $ } from './dom';
import { handheldDevice } from '../../../../rust/bridge/deviceClass';

registerMessages({ 'My styles': { en: 'My styles', fr: 'Mes styles' } });
/** The style menu names the style in use: a preset, or a saved style (the project's own embedded one too, when this
 * browser's library lacks it). A star marks a style changed by hand. */
function syncStyleMenu(select: HTMLSelectElement, recipe: CompositionRecipe, base: string | undefined, customized: boolean): void {
  select.querySelector('optgroup[data-saved-styles]')?.remove();
  const names = savedStyles().map(style => style.name);
  if (base && !names.includes(base)) names.push(base);
  if (names.length) {
    const group = document.createElement('optgroup');
    group.dataset.savedStyles = '';
    // The language updater (preferences.ts) relabels optgroups by this attribute.
    group.dataset.renderLabel = 'My styles';
    group.label = translate('My styles');
    for (const name of names) {
      const option = new Option(name, `saved:${name}`);
      option.dataset.l10nKeep = '';
      group.append(option);
    }
    select.append(group);
  }
  select.value = base ? `saved:${base}` : recipe.preset;
  markStyleCustomized(select, customized);
}

export function createAppearanceActions(state: PageState, actions: PageActions) {
  // The looks the page owes the map, counted from the moment a change is scheduled: `wanted` grows with every
  // schedule or refresh, `applied` is the last one that completed (and `failure` its error, if it failed).
  let wanted = 0,
    applied = 0,
    failure: unknown;
  const waiters = new Set<() => void>();
  function finishAppearance(ticket: number, error: unknown): void {
    applied = Math.max(applied, ticket);
    failure = error;
    for (const waiter of [...waiters]) waiter();
  }
  /** Resolves once no look change is owed (scheduled, running, or rescheduled after a GPU loss); rejects with the
   * failure of the last one. For the test API's `settled()`. */
  function appearanceSettled(signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const check = (): void => {
        if (signal?.aborted) {
          waiters.delete(check);
          reject(signal.reason);
        } else if (applied >= wanted) {
          waiters.delete(check);
          if (failure === undefined) resolve();
          else reject(failure);
        }
      };
      signal?.addEventListener('abort', check, { once: true });
      waiters.add(check);
      check();
    });
  }

  async function refreshAppearance(): Promise<void> {
    state.workbenchLayout?.sync();
    state.sceneControls.sync();
    const revision = ++state.renderRevision,
      ticket = ++wanted,
      appearanceStart = performance.now();
    let failed: unknown;
    // Keyed: a newer refresh supersedes this job; ended in `finally` whatever the revision, so it can never stay stuck.
    const viewJob = state.viewLoading.begin('appearance');
    state.renderControls.sync();
    const status = $('#render-status');
    delete status.dataset.error;
    status.hidden = false;
    setText(status, 'HD loading…');
    try {
      await state.client.setAppearance(state.settings);
      if (revision !== state.renderRevision) return;
      actions.syncDisplayWidgets();
      await state.client.displaySettled();
      if (revision === state.renderRevision) state.renderControls.sync();
    } catch (error) {
      failed = error;
      if (revision === state.renderRevision) actions.reportAppearanceError(error);
    } finally {
      viewJob.end();
      if (revision === state.renderRevision) {
        if (status.dataset.error !== 'true') status.hidden = true;
        performance.measure('v2:appearance', { start: appearanceStart });
        finishAppearance(ticket, failed);
      }
    }
  }

  function reportAppearanceError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    actions.toast(message, true);
  }

  /** The preset and export availability follow the current composition. */
  function syncDisplayWidgets(): void {
    state.sceneControls.sync();
    const world = state.world ?? undefined;
    syncStyleMenu($<HTMLSelectElement>('#map-style'), currentComposition(state.settings, world), state.settings.appearance?.base?.name, appearanceCustomized(state.settings, world));
    actions.syncExportOptions();
  }

  /** Coalesce a burst of controls, giving cancellable Satellite season changes the next turn. */
  function scheduleAppearance(immediate = false): void {
    wanted++;
    clearTimeout(state.renderTimer);
    document.removeEventListener('visibilitychange', runScheduledAppearance);
    state.renderTimer = setTimeout(runScheduledAppearance, immediate ? 0 : 120);
  }

  function runScheduledAppearance(): void {
    if (handheldDevice() && document.hidden) {
      document.addEventListener('visibilitychange', runScheduledAppearance, { once: true });
      return;
    }
    void actions.refreshAppearance();
  }

  function writeRecipe(path: string, value: unknown): void {
    writeAppearanceControl(state.settings, `appearance.composition.${path}`, value);
    state.projectRevision++;
    void actions.refreshAppearance();
  }
  return { refreshAppearance, scheduleAppearance, appearanceSettled, reportAppearanceError, syncDisplayWidgets, writeRecipe };
}

export function mountAppearanceControls(state: PageState, actions: PageActions): void {
  /** Spinner left of the view selector: a counter of the view jobs (appearance, tiles) still owed to the map. */
  state.viewLoading = mountViewLoadingIndicator($('#map-style'));

  watchDisplayPending(state.viewLoading, state.canvas, () => state.client.displayPending());

  const change = (path?: string): void => {
    state.projectRevision++;
    const satelliteSeason = path === 'appearance.composition.effects.season' && currentComposition(state.settings).ground.variant === 'render-v2';
    actions.scheduleAppearance(satelliteSeason);
  };

  state.sceneControls = mountSceneControls($('#scene-controls'), { getSettings: () => state.settings, onChange: change });

  insertHTML($('.style-control'), 'beforeend', '<span id="render-status" class="hint" role="status" aria-live="polite" hidden></span><div id="render-controls" hidden></div>');

  state.renderControls = mountRenderControls($('#render-controls'), { getSettings: () => state.settings, getWorld: () => state.world, getStyleSelectors: () => [$<HTMLSelectElement>('#map-style')], onChange: change });

  // A map GPU loss recovered in place, in the light profile (glContextRecovery.ts): say so once.
  window.addEventListener(MAP_GPU_LIGHTER_EVENT, () => actions.toast(MAP_GPU_LIGHTER_MESSAGE, true));
}
