/**
 * Runs: `generate` (one action of the chain, then the world swap and the inspector it kept), and the background
 * queue that builds the small places while the user does not touch the map. The queue is mounted by main.ts after
 * the recipe tracking; its gesture listeners capture every pointer, wheel and key event of the window.
 */
import { nativeCityRecords } from '../nativeProducts';
import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import { noteGenerationRun } from '../../render/generationActivity';
import type { PageActions, PageState } from './contract';
import { setText, translate } from '../i18n';
import { settlementDisplayName } from '../mapPresentation';
import type { UrbanBuilding, World } from '../../gen/types';
import type { Action } from '../client';
import type { TownGrowth, V2TownStage } from '../contracts';
import { editRefusal, HouseFitError } from '../urbanEditOptions';
import { runBase } from './housePreview';
import { applyBuildingEdits, followRebuiltHouses, sameBody, townUrban, buildingSignature, type BuildingEditConflict } from '../edits';
import { stagesForAction } from '../stageRegistry';
import { effectiveRegion } from '../regionSettings';
import { cityStageValidityKeys } from '../stageValidity';
import { SmallPlaceQueue, boundedSmallPlaceRun } from '../smallPlaces';
import { applyLabelEdits, applyRpgPins } from '../mapLabels';
import { migrateUrbanSeeds } from '../urbanSeeds';
import { scheduleAutosave } from '../autosave';
import { $ } from './dom';
import { confirmCustomSettlements } from './settlementAdd';
import { startProgressClock } from './editProgress';
import { displayedOrHidden } from './visibility';
import { beginLocalEditTrace } from '../localEditTrace';
import { createDisplayFollowUp } from '../localEditSettle';
import type { RustTownSnapshot } from '../rustUrban';
import { selectPopulation } from '../townTimeline';
import { setTownGrowth, GROWTH_PROTECTION_ERROR, shownTownProtections, townBuildingEdits, townGrowthEditIssue } from '../townGrowth';
import type { FmgRegionUpdate } from '../fmg/fmgRegionContinuation';
import type { FmgRegionSource } from '../fmg/fmgRegionSource';
import { sameContent } from '../terrainIntern';
import { carryLotEdits, lostLotEdits } from '../townEditLoss';
import type { Layout } from '../../../../rust/bridge/urban';

interface HistoryChange {
  recipes: ReadonlyMap<string, TownGrowth>;
  source?: FmgRegionSource;
}

/** How many buildings drawn by hand the run had to leave out, that the map showed before it. */
function newlyUnfit(before: World | undefined, unfit: ReadonlySet<string>): number {
  const towns = nativeCityRecords(before);
  return [...unfit].filter(key => {
    const town = key.slice(0, key.indexOf('/')),
      shown = towns?.[town]?.scene?.buildings.find(b => b.id === key.slice(town.length + 1)) as { programme?: { workshop?: unknown } } | undefined;
    return !before || shown?.programme?.workshop;
  }).length;
}

/** Cascaded neighbors can be evaluated against the new claims. Refuse an update
 * that would change a built origin or redraw a neighbor outside the new census. */
function checkFmgOrigins(before: World | undefined, after: World, recipes: ReadonlyMap<string, TownGrowth>): void {
  const old = before?.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined;
  const cities = after.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined;
  const geometry = (layout: Layout) => [layout.center, layout.streets, layout.quarters.map(quarter => quarter.shape), layout.blocks.map(block => block.shape), (layout.enclosures ?? []).map(wall => [wall.path, wall.gates, wall.towers])];
  for (const [key, previous] of Object.entries(old ?? {})) {
    const updated = cities?.[key];
    if (previous === updated || !previous.layouts[0]) continue;
    const recipe = recipes.get(key);
    const origin = recipe ? (previous.growthSource?.layout ?? previous.layouts[0]) : previous.layouts[0];
    const received = recipe ? updated?.growthSource?.layout : updated?.layouts[0];
    if (!recipe && previous.layoutKey === updated?.layoutKey) continue;
    const keptPlan = origin === received || (received && sameContent(geometry(origin), geometry(received), { left: Infinity }));
    const name = before?.settlements?.find(place => place.key === key)?.name ?? key;
    if (!keptPlan) throw new Error(`The Azgaar update would redraw the retained plan of ${name}.`);
    if (recipe && recipe.from > recipe.target && !recipe.events?.length && !previous.growthSource && previous.scene) {
      const byId = new Map(updated?.scene?.buildings.map(building => [building.id, building]));
      const keptBuildings =
        byId.size === previous.scene.buildings.length &&
        previous.scene.buildings.every(building => {
          const retained = byId.get(building.id);
          return retained && sameContent([building.footprint, building.roof_footprint], [retained.footprint, retained.roof_footprint], { left: Infinity });
        });
      if (!keptBuildings) throw new Error(`The Azgaar update would change existing building outlines in ${name}.`);
    }
  }
}

function checkHistoricalEdits(before: World | undefined, previous: World | undefined, result: World, mods: unknown[], local: boolean): void {
  const old = previous?.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined;
  const next = result.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined;
  for (const [key, plan] of Object.entries(next ?? {})) {
    const prior = old?.[key];
    if (!plan.growthSource || plan.compositionKey === prior?.compositionKey) continue;
    if (local && plan.growthSource.digest === prior?.growthSource?.digest && plan.layouts[0]?.programme?.population === prior?.layouts[0]?.programme?.population) continue;
    const issue = townGrowthEditIssue(mods, key);
    if (issue) throw new Error(issue);
    const edits = townBuildingEdits(mods, key);
    if (!edits.length) continue;
    const candidate = applyBuildingEdits(result, edits);
    const kept = shownTownProtections(candidate.world, edits, key);
    if (candidate.skipped || candidate.conflicts.some(conflict => conflict.reinstated) || [...shownTownProtections(before, edits, key)].some(signature => !kept.has(signature))) {
      throw new Error(GROWTH_PROTECTION_ERROR);
    }
  }
}

/** Report any generated buildings displaced by protected houses restored after regeneration. */
function reportProtectedConflicts(actions: PageActions, conflicts: BuildingEditConflict[]): void {
  const reinstated = conflicts.filter(c => c.reinstated);
  if (!reinstated.length) return;
  const displaced = reinstated.reduce((sum, c) => sum + c.displaced, 0);
  const message = `${reinstated.length} protected house(s) reinstated after regeneration${displaced ? `; ${displaced} generated building(s) in their way were removed` : ''}.`;
  actions.log(message);
  if (displaced) actions.toast(message);
}

export function createGenerationActions(state: PageState, actions: PageActions) {
  /** E15: a run unlocks the page before the progressive display ends; the latest run owns the follow-up work. */
  const displayFollowUp = createDisplayFollowUp();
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
  async function generate(
    action: Action,
    key?: string,
    townStage?: V2TownStage,
    terrainStage?: string,
    keys?: string[],
    cityOutput?: string,
    keepCustom = false,
    local: boolean | { reroll: string; prepared?: World; base?: World } = false,
    history?: HistoryChange,
  ): Promise<boolean> {
    const localEdit = !!local && action === 'town' && !!key;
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
    if (action === 'all' || action === 'terrain' || action === 'region' || action === 'settlements') actions.adoptRegion(true);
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
    actions.setBusy(true, false, localEdit);
    trace?.phase('accepted');
    // A user run takes the engine: the background place in flight (if any) completes and is dropped.
    await state.smallPlaces?.stop();
    trace?.phase('queueStopped');
    if (state.cancelled) {
      trace?.finish('cancelled');
      return false;
    }
    const started = performance.now();
    let revision = state.projectRevision;
    const token = displayFollowUp.claim();
    let completed = false;
    // The picture of a stage that another one follows is not waited for: the next stage computes while it is drawn.
    const drawnBehind = localEdit || (!!state.chained && !history && !terrainStage && ['terrain', 'region', 'roads'].includes(action));
    // That progressive display, still running when the page unlocks (E15).
    let pendingDisplay: Promise<void> | undefined;
    let showStart: number | undefined;
    if (['terrain', 'region', 'settlements', 'town'].includes(action)) state.chain.clearCityResults();
    state.chain.beginRun(action === 'town' ? [] : stagesForAction(action, townStage, terrainStage, state.settings.terrain?.procedural?.coastAfter));
    if (!state.editSteps) {
      setText($('#progress-label'), 'Preparing computation…');
      startProgressClock(state, started);
    }
    actions.log(`Started: ${action} · seed ${state.settings.options.seed}`);
    // Optional GPU work (the ground prewarm's warm-up draws) waits until the run, display included, has ended.
    const ended = noteGenerationRun();
    try {
      const retainedSelection = state.selectedBuilding ? { ...state.selectedBuilding } : undefined,
        retainedSubdivision = state.selectedSubdivision;
      const base = runBase(state);
      // A local edit comes back with the objects of `base` it did not change (localEditIntern.ts): the display redoes that town only.
      trace?.phase('engineStart');
      // Stage the recipe separately. A failed or cancelled run must leave
      // both the active map and its saved population untouched.
      let settings = history ? structuredClone(state.settings) : state.settings;
      if (history) for (const [town, recipe] of history.recipes) setTownGrowth(settings, town, recipe);
      for (const [town, control] of Object.entries(settings.urban?.local ?? {})) {
        if (!control.growth || (key && key !== town)) continue;
        const protectedBuildings = townBuildingEdits(state.mods, town).flatMap(edit => (edit.op === 'protect' && edit.nativeId ? [edit.nativeId] : []));
        if (!protectedBuildings.length) continue;
        if (settings === state.settings) settings = structuredClone(settings);
        settings.urban!.local![town].growth = { ...control.growth, protectedBuildings };
      }
      const workshop = !terrainStage && (action === 'town' || action === 'towns' || action === 'all') ? await import('../atelier/townWorkshop') : undefined;
      const unfit = new Set<string>();
      const single = workshop && base && key && typeof local === 'object' ? (local.prepared && local.base === base ? { world: local.prepared, settings } : await workshop.rollBuilding(base, settings, key, local.reroll, () => !state.cancelled)) : undefined;
      if (single) {
        settings = single.settings;
        state.settings = settings;
        state.client.invalidateRetained();
      }
      const native = async (from: World | undefined): Promise<World> => {
        const drawn = await state.client.run(action, settings, from, key, townStage, terrainStage, keys, cityOutput, undefined, false, undefined, localEdit, trace);
        if (history?.source) checkFmgOrigins(from, drawn, history.recipes);
        return drawn;
      };
      const draw = (from: World | undefined, run: typeof native): Promise<World> =>
        workshop
          ? workshop.runTowns(
              from,
              settings,
              key ? [key] : keys,
              run,
              () => !state.cancelled,
              id => unfit.add(id),
            )
          : run(from);
      let result = single?.world ?? (await draw(base, native));
      // A wall, a street or a quarter cuts lots again: what was made by hand on them follows its ground, in a second short run.
      const carried = !single && localEdit && !state.cancelled ? carryLotEdits(settings, base, result, key) : undefined;
      if (carried) {
        const own = settings;
        settings = carried;
        unfit.clear();
        const kept = await draw(result, from => state.client.run(action, carried, from, key, townStage, undefined, undefined, undefined, undefined, false, undefined, true)).catch(error => {
          actions.log(`Earlier edits could not follow their lots: ${error instanceof Error ? error.message : String(error)}`);
          return undefined;
        });
        if (!kept || state.cancelled) settings = own;
        else {
          result = kept;
          state.settings = carried;
          actions.touchRecipe();
          revision = state.projectRevision;
        }
      }
      trace?.phase('engineEnd');
      if (state.cancelled) return false;
      // A moved house stays where it was put when its lot builds it again.
      const mods = localEdit && state.pristine ? followRebuiltHouses(state.mods, state.pristine, result) : state.mods;
      checkHistoricalEdits(state.world, base, result, mods, localEdit);
      trace?.world(base, result);
      if (terrainStage && terrainStage !== 'cover-climate') {
        if (!state.world?.stats['v2.previewStage']) state.previewBase = { world: state.world, pristine: state.pristine };
      } else if (!history) state.previewBase = undefined;
      state.labelBaseline = undefined;
      if (!localEdit) applyLabelEdits(result, state.settings.naming?.labels);
      applyRpgPins(result, state.settings.naming);
      const edited = applyBuildingEdits(result, mods);
      setText($(state.editSteps ? '#progress-detail' : '#progress-label'), 'Drawing the map…');
      actions.showProgressSettlement();
      $<HTMLButtonElement>('#cancel-job').disabled = true;
      actions.log('Preparing the scene and drawing in the render worker…');
      trace?.phase('showStart');
      showStart = performance.now();
      if (history) {
        try {
          await displayedOrHidden(state.client.show(edited.world, true));
          await displayedOrHidden(state.client.displaySettled());
          if (state.cancelled) {
            if (state.world) await state.client.show(state.world, true);
            return false;
          }
        } catch (error) {
          if (state.world) await state.client.show(state.world, true);
          throw error;
        }
        for (const [town, recipe] of history.recipes) setTownGrowth(state.settings, town, recipe);
        if (history.source) state.settings.region = { ...state.settings.region, fmgSource: history.source };
        state.previewBase = undefined;
      }
      state.pristine = result;
      state.world = edited.world;
      state.mods = mods;
      if (history) {
        // This revision is the recipe just rendered. Keep detecting any
        // independent changes made while it was running.
        actions.touchRecipe();
        revision++;
      }
      if (edited.skipped) actions.log(`${edited.skipped} edit(s) no longer match their original building.`);
      const lost = localEdit || terrainStage || history ? 0 : lostLotEdits(state.settings, base, result);
      if (lost) actions.toast(translate('Edits made by hand that the new plan has no lot for: {count}').replace('{count}', String(lost)));
      // A house changed by hand earlier, on a lot this edit has reshaped: the edit went on without it.
      const told = new Set(key && nativeCityRecords(base)?.[key]?.unkeptEdits),
        engineUnkept = key && action === 'town' ? (nativeCityRecords(result)?.[key]?.unkeptEdits?.filter(id => !told.has(id)).length ?? 0) : 0,
        unkept = engineUnkept + newlyUnfit(base, unfit);
      if (unkept) actions.toast(translate('Changes that do not fit their lot, left aside: {count}').replace('{count}', String(unkept)));
      reportProtectedConflicts(actions, edited.conflicts);
      const shownWorld = state.world,
        shown = history ? undefined : displayedOrHidden(state.client.show(shownWorld, action === 'town' || action === 'towns')),
        reveal = (): void => {
          state.canvas.hidden = false;
          $('#empty-map').hidden = true;
        };
      // The engine starts the next stage while this one's map is prepared. If that stage ends first, its map is the one revealed.
      const overlapped = drawnBehind && !localEdit;
      if (overlapped)
        pendingDisplay = shown!.then(() => {
          if (state.world === shownWorld) reveal();
          return displayedOrHidden(state.client.displaySettled());
        });
      else {
        await shown;
        // A newer show (preference redraw, appearance change) took the map meanwhile: the display waits stay correct
        // because displaySettled always follows the renderer's last revision.
        reveal();
      }
      trace?.phase('showEnd');
      // A local edit reopens its inspector below: the open one is not closed in between.
      actions.updateWorld(localEdit);
      trace?.phase('worldUiEnd');
      // The town-name spinners complement this card: generation owns it until the view shows the new map whole. A local
      // edit's revision is already set in the renderer: navigation, inspection and the next edit do not wait for its
      // tiles. What prepares another view (volumes, shadows) finishes behind; captures still wait for the exact end
      // (`displaySettled`).
      if (!history) {
        if (!localEdit && !overlapped) await displayedOrHidden(state.client.displayCovered());
        pendingDisplay ??= displayedOrHidden(state.client.displaySettled());
      } else {
        performance.measure('v2:show', { start: showStart });
        trace?.phase('displayWaitEnd');
      }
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
        // The user hears of the places and people that are missing; how the engine arranged the rest stays in the journal.
        const told = warnings.split('\n').filter(line => /non implanté|unplaced|habitants —|people —|inaccessibles|unreachable/.test(line));
        if (!refused && told.length) actions.toast(told.join('\n'));
      }
      trace?.phase('inspectorStart');
      // For history changes updateWorld already refreshed any open
      // selection. Keep the current tools and camera under user control.
      if (!history) {
        if (key && retainedSelection?.settlement === key) {
          const buildings = townUrban(state.world, key)?.buildings ?? [],
            identity = retainedSelection.building as UrbanBuilding & { nativeRequestId?: string; nativeId?: string; nativeParcelId?: string };
          let index = sameBody(buildings, identity, b =>
            identity.nativeRequestId ? (b as typeof identity).nativeRequestId === identity.nativeRequestId : identity.nativeId ? (b as typeof identity).nativeId === identity.nativeId : buildingSignature(b) === buildingSignature(identity),
          );
          // A role change can replace the native request and its building ID.
          if (index < 0 && typeof local === 'object' && identity.nativeParcelId) {
            index = sameBody(buildings, identity, b => (b as typeof identity).nativeParcelId === identity.nativeParcelId);
          }
          if (index >= 0) actions.showBuilding({ settlement: key, index, building: buildings[index] });
          else actions.showInspector(key);
        } else if (key && retainedSubdivision?.key === key) {
          if (!actions.inspectSubdivision(retainedSubdivision.kind, retainedSubdivision.point, key, retainedSubdivision.id)) actions.showInspector(key);
        } else if (key) actions.showInspector(key);
      }
      trace?.phase('inspectorEnd');
      state.smallPlaceRecipe = ['town', 'towns', 'all'].includes(action) && !cityOutput && !terrainStage ? actions.smallPlaceRecipeKey() : undefined;
      completed = true;
    } catch (e) {
      if (!state.cancelled) {
        const message = e instanceof Error ? e.message : String(e);
        state.lastRunError = message;
        actions.log(`Failed: ${message}`);
        const refusal = e instanceof HouseFitError ? message : editRefusal(message);
        if (refusal) actions.toast(refusal, true);
        else void actions.reportGenerationFailure(message);
      }
    } finally {
      state.chain.endRun(completed);
      actions.setBusy(false);
      trace?.phase('unlocked');
      const request = state.client.renderRequest();
      const status = completed ? 'done' : state.cancelled ? 'cancelled' : 'refused';
      if (state.projectRevision !== revision) setText($('#footer-status'), 'New settings ready to generate');
      if (pendingDisplay) {
        // The measurement closes on the exact end of this revision's display; the optional GPU warm-up and the
        // background places wait for it too, and only for the latest run (a newer edit owns them otherwise).
        const start = showStart;
        void displayFollowUp.follow(pendingDisplay, token, (current, error) => {
          ended();
          if (error) actions.log(`Display of the edit failed: ${error instanceof Error ? error.message : String(error)}`);
          if (start !== undefined) performance.measure('v2:show', { start });
          trace?.phase('displayWaitEnd');
          trace?.finish(error ? 'refused' : status, error ? String(error) : state.lastRunError, request);
          if (completed && current && !state.busy) state.smallPlaces?.start();
        });
      } else {
        ended();
        trace?.finish(status, state.lastRunError, request);
        if (completed) state.smallPlaces?.start();
      }
    }
    return completed;
  }
  async function selectHistoryStage(key: string, population: number, recipe?: TownGrowth): Promise<boolean> {
    const growth = recipe ?? state.settings.urban?.local?.[key]?.growth;
    if (!growth || state.busy) return false;
    return generate('town', key, 'buildings', undefined, undefined, undefined, false, false, { recipes: new Map([[key, selectPopulation(growth, population)]]) });
  }
  async function applyFmgRegionUpdate(update: FmgRegionUpdate): Promise<boolean> {
    if (!update.updates.length || state.busy) return false;
    const recipes = new Map(update.updates.map(item => [item.key, item.recipe]));
    return generate('towns', undefined, 'buildings', undefined, [...recipes.keys()], undefined, false, false, { recipes, source: update.source });
  }
  return { smallPlaceRecipeKey, generateMainOnly, generate, selectHistoryStage, applyFmgRegionUpdate };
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
    build: async (base, keys) => {
      const { runTowns } = await import('../atelier/townWorkshop');
      const result = await runTowns(
        base,
        state.settings,
        keys,
        from => state.client.run('towns', state.settings, from, undefined, undefined, undefined, [...keys], undefined, () => undefined, true),
        () => true,
      );
      checkHistoricalEdits(state.world, base, result, state.mods, false);
      return result;
    },
    release: () => state.client.releaseUrbanLanes(),
    apply: async (result, keys) => {
      state.labelBaseline = undefined;
      applyLabelEdits(result, state.settings.naming?.labels);
      applyRpgPins(result, state.settings.naming);
      state.pristine = result;
      const edited = applyBuildingEdits(result, state.mods);
      state.world = edited.world;
      reportProtectedConflicts(actions, edited.conflicts);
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
