/**
 * Runs: `generate` (one action of the chain, then the world swap and the inspector it kept), and the background
 * queue that builds the small places while the user does not touch the map. The queue is mounted by main.ts after
 * the recipe tracking; its gesture listeners capture every pointer, wheel and key event of the window.
 */
import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import { noteGenerationRun } from '../../render/generationActivity';
import type { PageActions, PageState } from './contract';
import { setText } from '../i18n';
import { settlementDisplayName } from '../mapPresentation';
import type { UrbanBuilding } from '../../gen/types';
import type { Action } from '../client';
import type { V2TownStage } from '../contracts';
import { forcedUseRefusal } from '../urbanEditOptions';
import { applyBuildingEdits, townUrban, buildingSignature } from '../edits';
import { stagesForAction } from '../stageRegistry';
import { effectiveRegion } from '../regionSettings';
import { cityStageValidityKeys } from '../stageValidity';
import { SmallPlaceQueue, boundedSmallPlaceRun } from '../smallPlaces';
import { applyLabelEdits, applyRpgPins } from '../mapLabels';
import { migrateUrbanSeeds } from '../urbanSeeds';
import { scheduleAutosave } from '../autosave';
import { $ } from './dom';
import { confirmCustomSettlements } from './settlementAdd';
import { displayedOrHidden } from './visibility';
import { beginLocalEditTrace } from '../localEditTrace';

export function createGenerationActions(state: PageState, actions: PageActions) {
  function smallPlaceRecipeKey(): string {
    return cityStageValidityKeys(state.settings, state.pristine, JSON.stringify(['all', []])).get('city-houses')!;
  }

  /** Test and shot scripts: terrain, placement, then the main town only (secondary places stay lazy for the background pass). */
  async function generateMainOnly(): Promise<void> {
    await actions.generate('terrain');
    if (!state.world) return;
    await actions.generate('region');
    if (!state.world?.settlements?.length) return;
    await actions.generate('town', state.world.settlements.find(place => place.main)?.key ?? 'main');
  }

  /** `local`: an edit made from a selection inside the built town `key` (quarter, block, parcel, building). Only that
   * town is rebuilt: its neighbours, the countryside, the terrain and the land use are kept. */
  async function generate(action: Action, key?: string, townStage?: V2TownStage, terrainStage?: string, keys?: string[], cityOutput?: string, keepCustom = false, local = false): Promise<boolean> {
    const localEdit = local && action === 'town' && !!key;
    const trace = localEdit ? beginLocalEditTrace?.({ action: 'town', town: key!, stage: townStage }) : undefined;
    if (state.busy) {
      trace?.finish('refused', 'busy');
      return false;
    }
    // A new placement keeps or drops the settlements the user added or moved.
    if (!keepCustom && ['all', 'region', 'settlements'].includes(action) && state.world && !terrainStage) {
      if (!(await confirmCustomSettlements(state)) || state.busy) return false;
      actions.touchRecipe();
    }
    state.cancelled = false;
    state.lastRunError = undefined;
    const previousSeed = state.settings.options.seed;
    migrateUrbanSeeds(state.settings);
    if (previousSeed !== state.settings.options.seed) {
      $<HTMLInputElement>('#seed').value = state.settings.options.seed;
      state.projectRevision++;
    }
    if (action !== 'terrain' && action !== 'all' && !state.world) {
      actions.toast('Create the territory first.');
      actions.selectTab('terrain');
      trace?.finish('refused', 'no-world');
      return false;
    }
    if (['all', 'region', 'settlements'].includes(action)) state.workbenchLayout?.prepareGeneration();
    actions.setBusy(true);
    trace?.phase('accepted');
    // A user run takes the engine: the background place in flight (if any) completes and is dropped.
    await state.smallPlaces?.stop();
    trace?.phase('queueStopped');
    if (state.cancelled) {
      trace?.finish('cancelled');
      return false;
    }
    const started = performance.now();
    const revision = state.projectRevision;
    let completed = false;
    if (['terrain', 'region', 'settlements', 'town'].includes(action)) state.chain.clearCityResults();
    state.chain.beginRun(action === 'town' ? [] : stagesForAction(action, townStage, terrainStage, state.settings.terrain?.procedural?.coastAfter));
    setText($('#progress-label'), 'Preparing computation…');
    setText($('#progress-time'), '0 s');
    state.elapsedTimer = setInterval(() => {
      setText($('#progress-time'), `${Math.round((performance.now() - started) / 1000)} s`);
    }, 500);
    actions.log(`Started: ${action} · seed ${state.settings.options.seed}`);
    // Optional GPU work (the ground prewarm's warm-up draws) waits until the run, display included, has ended.
    const ended = noteGenerationRun();
    try {
      const retainedSelection = state.selectedBuilding ? { ...state.selectedBuilding } : undefined,
        retainedSubdivision = state.selectedSubdivision;
      const base = state.previewBase?.pristine ?? state.previewBase?.world ?? state.pristine ?? state.world;
      // A local edit comes back with the objects of `base` it did not change (localEditIntern.ts): the display redoes that town only.
      trace?.phase('engineStart');
      const result = await state.client.run(action, state.settings, base, key, townStage, terrainStage, keys, cityOutput, undefined, false, undefined, localEdit, trace);
      trace?.phase('engineEnd');
      if (state.cancelled) return false;
      trace?.world(base, result);
      if (terrainStage && terrainStage !== 'cover-climate') {
        if (!state.world?.stats['v2.previewStage']) state.previewBase = { world: state.world, pristine: state.pristine };
      } else state.previewBase = undefined;
      state.labelBaseline = undefined;
      if (!localEdit) applyLabelEdits(result, state.settings.naming?.labels);
      applyRpgPins(result, state.settings.naming);
      state.pristine = result;
      const edited = applyBuildingEdits(result, state.mods);
      state.world = edited.world;
      if (edited.skipped) actions.log(`${edited.skipped} edit(s) no longer match their original building.`);
      setText($('#progress-label'), 'Drawing the map…');
      actions.showProgressSettlement();
      $<HTMLButtonElement>('#cancel-job').disabled = true;
      actions.log('Preparing the scene and drawing in the render worker…');
      trace?.phase('showStart');
      const showStart = performance.now();
      await displayedOrHidden(state.client.show(state.world, action === 'town' || action === 'towns'));
      trace?.phase('showEnd');
      state.canvas.hidden = false;
      $('#empty-map').hidden = true;
      // A local edit reopens its inspector below: the open one is not closed in between.
      actions.updateWorld(localEdit);
      trace?.phase('worldUiEnd');
      // The town-name spinners complement this card: generation owns it until the new picture is presented.
      await displayedOrHidden(state.client.displaySettled());
      performance.measure('v2:show', { start: showStart });
      trace?.phase('displayWaitEnd');
      if (['region', 'settlements'].includes(action)) actions.selectTab('settlements');
      else if (['all', 'towns'].includes(action)) actions.selectTab('cities');
      setText($('#footer-status'), `Map ready · ${((performance.now() - started) / 1000).toFixed(1)} s`);
      const completion = `Finished in ${((performance.now() - started) / 1000).toFixed(2)} s · relief ${String(state.world.stats.backend ?? 'typescript-cpu')}`;
      const hasBuiltTowns = !!state.world.urban || state.world.settlements?.some(place => !!place.urban);
      actions.log(hasBuiltTowns ? `${completion} · cities ${String(state.world.stats['v2.urbanBackend'] ?? 'typescript-cpu')}` : completion);
      const refused = Object.entries(state.world.stats)
        .filter(([name]) => name.startsWith('v2.urbanRefusals:'))
        .reduce((count, [, value]) => count + Number(value || 0), 0);
      if (refused) {
        actions.log(`${refused} construction request(s) refused by the engine: see the settlement report.`);
        actions.toast(`${refused} construction(s) refused. Each settlement report explains the constraints.`, true);
      }
      if (state.world.stats['settlements.warning']) {
        const warnings = String(state.world.stats['settlements.warning']).split(' | ').join('\n');
        actions.log(warnings);
        if (!refused) actions.toast(warnings);
      }
      trace?.phase('inspectorStart');
      if (key && retainedSelection?.settlement === key) {
        const buildings = townUrban(state.world, key)?.buildings ?? [],
          identity = retainedSelection.building as UrbanBuilding & { nativeRequestId?: string; nativeId?: string };
        const index = buildings.findIndex(b => (identity.nativeRequestId ? (b as typeof identity).nativeRequestId === identity.nativeRequestId : identity.nativeId ? (b as typeof identity).nativeId === identity.nativeId : buildingSignature(b) === buildingSignature(identity)));
        if (index >= 0) actions.showBuilding({ settlement: key, index, building: buildings[index] });
        else actions.showInspector(key);
      } else if (key && retainedSubdivision?.key === key) {
        if (!actions.inspectSubdivision(retainedSubdivision.kind, retainedSubdivision.point, key, retainedSubdivision.id)) actions.showInspector(key);
      } else if (key) actions.showInspector(key);
      trace?.phase('inspectorEnd');
      state.smallPlaceRecipe = ['town', 'towns', 'all'].includes(action) && !cityOutput && !terrainStage ? actions.smallPlaceRecipeKey() : undefined;
      completed = true;
    } catch (e) {
      if (!state.cancelled) {
        const message = e instanceof Error ? e.message : String(e);
        state.lastRunError = message;
        actions.log(`Failed: ${message}`);
        if (message.startsWith('plan_refused:')) actions.toast('This model does not fit the parcel. The previous building is retained.', true);
        else if (message.includes('forced_use_refused:')) {
          const [, cause, role] = message.slice(message.indexOf('forced_use_refused:')).split(':');
          actions.toast(forcedUseRefusal(cause, role)!, true);
        } else void actions.reportGenerationFailure(message);
      }
    } finally {
      ended();
      state.chain.endRun(completed);
      actions.setBusy(false);
      trace?.phase('unlocked');
      trace?.finish(completed ? 'done' : state.cancelled ? 'cancelled' : 'refused', state.lastRunError, state.client.renderRequest());
      if (state.projectRevision !== revision) setText($('#footer-status'), 'New settings ready to generate');
      if (completed) state.smallPlaces?.start();
    }
    return completed;
  }
  return { smallPlaceRecipeKey, generateMainOnly, generate };
}

export function mountBackgroundPlaces(state: PageState, actions: PageActions): void {
  for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown'] as const)
    window.addEventListener(
      type,
      event => {
        if (type !== 'pointermove' || (event as PointerEvent).buttons) state.lastGesture = performance.now();
      },
      { passive: true, capture: true },
    );

  const GESTURE_QUIET_MS = 400;

  state.smallPlaces = new SmallPlaceQueue({
    canonicalOrder: true,
    canBuild: (base, keys) => boundedSmallPlaceRun(base, state.settings, keys, effectiveRegion(state.settings).autoBuildPopulation),
    base: () => {
      if (state.busy || !state.pristine || !state.world || state.previewBase || !state.pristine.urban || state.pristine.stats['v2.cityOutput'] || state.smallPlaceRecipe === undefined || state.smallPlaceRecipe !== actions.smallPlaceRecipeKey()) return undefined;
      return { world: state.pristine, limit: effectiveRegion(state.settings).autoBuildPopulation, recipe: state.smallPlaceRecipe, backend: state.settings.urban?.backend ?? state.settings.runtime?.backend ?? 'typescript' };
    },
    focus: () => {
      const view = state.client.viewer.getView();
      return Number.isFinite(view.cx) && Number.isFinite(view.cy) ? { x: view.cx, y: view.cy } : undefined;
    },
    // One bounded batch uses the existing parallel targeted-city path; silent progress.
    build: (base, keys) => state.client.run('towns', state.settings, base, undefined, undefined, undefined, [...keys], undefined, () => undefined, true),
    release: () => state.client.releaseUrbanLanes(),
    apply: async (result, keys) => {
      state.labelBaseline = undefined;
      applyLabelEdits(result, state.settings.naming?.labels);
      applyRpgPins(result, state.settings.naming);
      state.pristine = result;
      state.world = applyBuildingEdits(result, state.mods).world;
      actions.log(`Built in the background: ${keys.map(key => settlementDisplayName(state.world!, key, state.settings) ?? key).join(', ')}`);
      // Same world swap as after a targeted build: the place now has its `urban` layer and detail 'eager'.
      for (const key of keys) window.dispatchEvent(new CustomEvent('v2-place-built', { detail: { key, world: state.world } }));
      await displayedOrHidden(state.client.show(state.world, true));
      actions.updateWorld(true);
      scheduleAutosave();
    },
    idle: async () => {
      for (;;) {
        // Nobody gestures in a hidden tab, and Chrome throttles its idle callbacks: the next batch starts at once. A
        // handheld waits to be shown again: hidden there means the screen is off or another app is in front, and the
        // work would meet the wake of the device.
        if (!state.busy && document.hidden) {
          if (!handheldDevice()) return;
          await new Promise<void>(resolve => document.addEventListener('visibilitychange', () => resolve(), { once: true }));
          continue;
        }
        const quiet = performance.now() - state.lastGesture;
        if (state.busy || quiet < GESTURE_QUIET_MS) {
          await new Promise(resolve => setTimeout(resolve, state.busy ? 250 : GESTURE_QUIET_MS - quiet));
          continue;
        }
        await new Promise<void>(resolve => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => resolve(), { timeout: 1000 }) : setTimeout(resolve, 50)));
        if (!state.busy && performance.now() - state.lastGesture >= GESTURE_QUIET_MS) return;
      }
    },
    onError: (keys, error) => actions.log(`Background build of ${keys.join(', ')} failed: ${error instanceof Error ? error.message : String(error)}`),
  });
}
