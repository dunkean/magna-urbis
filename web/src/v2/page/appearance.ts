/**
 * The map's appearance: the style selector, scene and render controls, and the refresh that applies them to the map
 * (a newer refresh supersedes one in flight). Also recovers from a lost map GPU context.
 * Mounted by main.ts after the map client; generation, naming and the inspectors call its refreshes.
 */
import type { PageActions, PageState } from './contract';
import { setHTML, insertHTML, setText } from '../i18n';
import { mountSceneControls } from '../sceneControls';
import { mountRenderControls, currentComposition, writeAppearanceControl, PRESET_OPTIONS } from '../renderControls';
import { MAP_GPU_FAILED_EVENT, MAP_GPU_LIGHTER_EVENT, MAP_GPU_LIGHTER_MESSAGE, isMapContextLost, type MapContextLostError } from '../../ui/glContextRecovery';
import { mountViewLoadingIndicator, watchDisplayPending } from '../viewLoadingIndicator';
import { $, esc } from './dom';
import { handheldDevice } from '../../../../rust/bridge/deviceClass';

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
    // The map's GPU context was lost for good: the renderer already dropped it. Never a dead map: re-render from a fresh
    // context in the light profile, or (second time) switch to the CPU-drawn parchment map.
    if (isMapContextLost(error)) {
      const lost = error as MapContextLostError;
      if (lost.final && !lost.preserveStyle) {
        writeAppearanceControl(state.settings, 'appearance.composition.preset', 'parchment');
        state.projectRevision++;
        $<HTMLSelectElement>('#map-style').value = state.settings.appearance!.composition!.preset;
      }
      actions.toast(message, true);
      actions.scheduleAppearance();
      return;
    }
    if (error instanceof Error && error.name === 'MaterialRasterUnavailableError') {
      const status = $('#render-status');
      status.dataset.error = 'true';
      status.hidden = false;
      setText(status, 'Render unavailable: WebGL2 could not start. Choose a cartographic style.');
    }
    actions.toast(message, true);
  }

  /** The preset and export availability follow the current composition. */
  function syncDisplayWidgets(): void {
    state.sceneControls.sync();
    const recipe = currentComposition(state.settings, state.world ?? undefined);
    $<HTMLSelectElement>('#map-style').value = recipe.preset;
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

  state.sceneControls = mountSceneControls($('#scene-controls'), {
    getSettings: () => state.settings,
    onChange: change,
  });

  insertHTML($('.style-control'), 'beforeend', '<span id="render-status" class="hint" role="status" aria-live="polite" hidden></span><div id="render-controls" hidden></div>');

  state.renderControls = mountRenderControls($('#render-controls'), {
    getSettings: () => state.settings,
    getWorld: () => state.world,
    getStyleSelectors: () => [$<HTMLSelectElement>('#map-style')],
    onChange: change,
  });

  // A map GPU loss recovered in place, in the light profile (glContextRecovery.ts): say so once.
  window.addEventListener(MAP_GPU_LIGHTER_EVENT, () => actions.toast(MAP_GPU_LIGHTER_MESSAGE, true));

  // A live map context lost for good: re-render, the renderer then reports MapContextLostError (reportAppearanceError).
  window.addEventListener(MAP_GPU_FAILED_EVENT, () => actions.scheduleAppearance());

  // The top-bar selector is the preset select of the render panel; 'custom' is shown but cannot be picked.
  setHTML($('#map-style'), PRESET_OPTIONS.map(o => `<option value="${o.value}"${o.value === 'custom' ? ' disabled' : ''}>${esc(o.label)}</option>`).join(''));
}
