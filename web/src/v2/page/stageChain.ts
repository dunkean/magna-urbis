/**
 * The generation chain in the sidebar: the terrain and region forms, the stage chain with its families and the map
 * stage controls, the urban forms mounted into the city stages, and the commands that run stages and families.
 * main.ts mounts it in three steps because other controls mount between them (see main.ts).
 */
import type { PageActions, PageState } from './contract';
import type { V2Progress } from '../contracts';
import { setDynamicText, setText, translate, registerMessages } from '../i18n';
import { progressPresentation } from '../progressPresentation';
import { firstPendingGeneration, placementPending, runRemainingGeneration } from '../fullGeneration';
import type { Options } from '../../gen/options';
import type { V2TownStage, UrbanSeedStage } from '../contracts';
import { isBuildingEdit, retainProtectedBuildingEdits } from '../edits';
import { mountTerrainControls, rerollReliefSeed } from '../terrainControls';
import { batchUrbanSync, mountUrbanControls, type UrbanControlParts } from '../urbanControls';
import { mountStageChain } from '../stageChain';
import type { StageDef, StageFamily } from '../stageRegistry';
import { mountHeightmapSource } from '../heightmapLibrary';
import { backendStatus } from '../settingsPanel';
import { mountRegionControls } from '../regionControls';
import { canMakeRegionalRoads, hasRegionalRoads, makeRegionalRoads } from './regionalRoads';
import { mountMapControls } from '../mapControls';
import { migrateUrbanSeeds, rerollTownEntrances, rerollUrbanSeeds } from '../urbanSeeds';
import { redrawTownPlan } from './editHistory';
import { rerollSeed } from '../../../../rust/bridge/generationSeed';
import { $ } from './dom';

/** Tooltip of the full-generation button for each family. */
const FULL_GENERATION_HELP: Record<StageFamily, { en: string; fr: string }> = {
  region: { en: 'Run every unfinished or stale stage, from relief through cities', fr: 'Exécuter toutes les étapes manquantes ou périmées, du relief aux villes' },
  settlements: { en: 'Run every unfinished or stale stage, including relief if needed, through cities', fr: 'Exécuter toutes les étapes manquantes ou périmées, y compris le relief si nécessaire, jusqu’aux villes' },
  cities: { en: 'Run every unfinished or stale stage through the targeted cities, including earlier stages if needed', fr: 'Exécuter toutes les étapes manquantes ou périmées jusqu’aux villes ciblées, y compris les étapes précédentes si nécessaire' },
  map: { en: 'Run every unfinished or stale stage, from relief through cities', fr: 'Exécuter toutes les étapes manquantes ou périmées, du relief aux villes' },
};

/** Label of the sidebar's main button for each family (run by runFamily). */
const FAMILY_LABELS: Record<StageFamily, string> = { region: 'Create the relief', settlements: 'Towns, roads, villages', cities: 'Generate all cities', map: 'Redraw the map' };

// The stage commands resolve with the run they start: true once it completed (the test API's runStage waits on them).
export function createStageChainActions(state: PageState, actions: PageActions) {
  function runCities(stage?: V2TownStage, output?: string): Promise<boolean> {
    const keys = actions.cityTargets();
    if (keys && !keys.length) {
      actions.toast(translate('Select at least one city in the list on the right.'));
      return Promise.resolve(false);
    }
    return actions.generate('towns', undefined, stage, undefined, keys, output);
  }

  async function rerollCityStep(stage: UrbanSeedStage, keys: string[], output?: string): Promise<boolean> {
    if (state.busy || !keys.length) return false;
    // New town entrances reroute the regional roads: only on a current placement, never applying pending Settlements changes.
    const placed = !!state.pristine && !placementPending(state.settings, state.pristine);
    rerollUrbanSeeds(state.settings, keys, stage);
    const entrances = (stage === 'composition' || stage === 'streets') && placed && rerollTownEntrances(state.settings, state.world, keys);
    actions.touchRecipe();
    state.urbanControls.sync();
    state.inspectorForms.forEach(form => form.sync());
    $<HTMLInputElement>('#seed').value = state.settings.options.seed;
    const order: V2TownStage[] = ['layout', 'parcels', 'programme', 'buildings'];
    const minimum: V2TownStage = stage === 'composition' || stage === 'streets' ? 'layout' : stage === 'parcels' ? 'parcels' : stage === 'programme' ? 'programme' : 'buildings';
    const target = order[Math.max(order.indexOf(minimum), ...keys.map(key => order.indexOf((state.world?.stats[`v2.urbanStage:${key}`] ?? 'buildings') as V2TownStage)))];
    const draw = () => (keys.length === 1 ? actions.generate('town', keys[0], target, undefined, undefined, output) : actions.generate('towns', undefined, target, undefined, keys, output));
    if (!entrances) return draw();
    return redrawTownPlan(state, async () => (await actions.generate('roads')) && draw());
  }

  /** `family`: run the whole family (cached upstream stages are kept) instead of previewing this stage. */
  function rerollStage(stage: StageDef, family = false): Promise<boolean> {
    if (state.busy) return Promise.resolve(false);
    const variation = typeof stage.variation === 'function' ? stage.variation(state.chain.context()) : stage.variation;
    if (!variation) return Promise.resolve(false);
    if (stage.family === 'cities') return actions.rerollCityStep(variation as UrbanSeedStage, actions.cityTargets() ?? state.world?.settlements?.map(place => place.key) ?? [], stage.id);
    migrateUrbanSeeds(state.settings);
    if (variation === 'settle-sites') actions.resetRegionEdits();
    state.settings.options.seed = rerollSeed(state.settings.options.seed, variation === 'settle-sites' ? [variation, 'city/*/default'] : [variation]);
    $<HTMLInputElement>('#seed').value = state.settings.options.seed;
    actions.touchRecipe();
    return family ? actions.runFamily(stage.family) : actions.runStage(stage);
  }

  function scheduleChainSync(): void {
    if (state.chainSyncFrame) return;
    state.chainSyncFrame = requestAnimationFrame(() => {
      state.chainSyncFrame = 0;
      state.chain.sync();
    });
  }

  function fullGenerationStatus(): string {
    const first = firstPendingGeneration(state.settings, state.previewBase?.pristine ?? state.previewBase?.world ?? state.pristine ?? state.world, actions.cityTargets());
    state.cityCodeSharing?.setPending(!!state.world && !!first);
    return first ? `Will run from ${first.family === 'region' ? 'Relief' : first.family === 'settlements' ? 'Settlements' : 'Cities'}` : 'Settings changed · ready to generate';
  }

  function syncFullGenerationButton(family: StageFamily): void {
    const button = $<HTMLButtonElement>('#run-chain'),
      label = translate(FULL_GENERATION_HELP[family].en);
    button.title = label;
    button.setAttribute('aria-label', label);
    button.hidden = false;
  }

  async function runFullGeneration(): Promise<void> {
    if (state.busy) return;
    state.chained = state.client.expectsNewLand = true;
    await runRemainingGeneration(state.chain.family(), {
      settings: () => state.settings,
      world: () => state.previewBase?.pristine ?? state.previewBase?.world ?? state.pristine ?? state.world,
      generate: (action, keys, through) => actions.generate(action, undefined, through, undefined, keys),
      targets: actions.cityTargets,
      progress: p => actions.log(p.label),
    }).finally(() => (state.chained = state.client.expectsNewLand = false));
  }

  function runFamily(family: StageFamily): Promise<boolean> {
    if (family === 'region') return actions.generate('terrain');
    if (family === 'settlements') return actions.generate('region');
    if (family === 'cities') return actions.runCities();
    return actions.refreshAppearance().then(() => true);
  }

  function runStage(stage: StageDef): Promise<boolean> {
    if (stage.id === 'map-export') {
      actions.dialog('#export-dialog');
      return Promise.resolve(false);
    }
    if (stage.id === 'map-naming') return actions.redrawNames().then(() => true);
    const run = stage.run;
    if (run.action === 'display') return actions.refreshAppearance().then(() => true);
    if (run.action === 'mask') {
      state.terrainControls.openEditor('symbolic');
      return Promise.resolve(false);
    }
    if (run.action === 'town') {
      const backend = state.settings.urban?.backend ?? state.settings.runtime?.backend ?? 'typescript';
      return actions.runCities(backend === 'typescript' ? undefined : run.townStage, stage.id);
    }
    return actions.generate(run.action, undefined, undefined, run.action === 'terrain' ? stage.id : undefined);
  }

  function cityControlDefaults(key: string): Partial<Options> | undefined {
    const source = state.world,
      place = source?.settlements?.find(place => place.key === key);
    return source && place ? { ...place.options, culture: String(source.stats[`v2.culture:${key}`] ?? place.culture), population: Number(source.stats[`v2.population:${key}`] ?? place.population) } : undefined;
  }
  function updateProgress(p: V2Progress): void {
    const presentation = progressPresentation(p);
    if (!state.editSteps) setText($('#progress-label'), presentation.title);
    const settlement = state.editSteps && p.settlement?.total === 1 ? undefined : p.settlement;
    actions.showProgressSettlement(settlement);
    const meter = $<HTMLProgressElement>('#progress');
    if (state.editSteps) meter.value = state.editSteps.progress(p);
    else if (p.total > 0) meter.value = Math.max(0, Math.min(100, (100 * p.completed) / p.total));
    else meter.removeAttribute('value');
    meter.setAttribute('aria-labelledby', 'progress-label');
    meter.setAttribute('aria-describedby', settlement ? 'progress-context progress-detail' : 'progress-detail');
    state.chain.progress(p);
    setDynamicText($('#progress-detail'), () => presentation.details.map(detail => translate(detail)).join(' · '));
    actions.log(p.label + (p.cache ? ` · ${p.cache}` : ''));
  }
  return { runCities, rerollCityStep, rerollStage, scheduleChainSync, fullGenerationStatus, syncFullGenerationButton, runFullGeneration, runFamily, runStage, cityControlDefaults, updateProgress };
}

/** Terrain and region forms, including placement picking on the map. */
export function mountGenerationControls(state: PageState, actions: PageActions): void {
  state.terrainControls = mountTerrainControls($('#terrain-controls'), {
    getSettings: () => state.settings,
    onChange: () => {
      actions.touchRecipe();
      state.regionControls?.sync();
      actions.syncUrbanBackend();
    },
    onAppearance: () => actions.scheduleAppearance(true),
    disabled: () => state.busy,
    context: { getWorld: () => state.world, onApply: () => void actions.generate('terrain') },
  });

  state.regionControls = mountRegionControls($('#region-controls'), {
    getSettings: () => state.settings,
    onChange: actions.touchRecipe,
    getWorld: () => state.world,
    disabled: () => state.busy,
    roads: { make: () => void makeRegionalRoads(state, actions), made: () => hasRegionalRoads(state), ready: () => canMakeRegionalRoads(state) },
    onPickPosition: key => {
      window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'placement' }));
      state.pendingRegionPosition = key;
      actions.toast(translate('Choose a position on the map'));
    },
  });

  window.addEventListener('v2-edit-mode', event => {
    if ((event as CustomEvent<string>).detail !== 'placement') state.pendingRegionPosition = undefined;
  });
}

/** The stage chain (families, stages, staging fields) and the map stage controls (names, export). */
export function mountStageControls(state: PageState, actions: PageActions): void {
  for (const copy of Object.values(FULL_GENERATION_HELP)) registerMessages({ [copy.en]: copy });

  registerMessages({
    'Will run from Relief': { en: 'Will run from Relief', fr: 'La génération commencera au relief' },
    'Will run from Settlements': { en: 'Will run from Settlements', fr: 'La génération commencera aux peuplements' },
    'Will run from Cities': { en: 'Will run from Cities', fr: 'La génération commencera aux villes' },
    'Towns, roads, villages': { en: 'Towns, roads, villages', fr: 'Villes, routes, villages' },
    'Select a city on the map or in the list on the right.': { en: 'Select a city on the map or in the list on the right.', fr: 'Sélectionnez une ville sur la carte ou dans la liste à droite.' },
  });

  state.chain = mountStageChain({
    root: $('#terrain-controls'),
    staging: $('#stage-staging'),
    terrain: state.terrainControls,
    regionRoot: $('#region-controls'),
    renderRoot: $('#render-controls'),
    getSettings: () => state.settings,
    getWorld: () => state.world,
    getPlace: () => {
      const place = state.world?.settlements?.find(s => s.key === state.selectedTown);
      return place ? { key: place.key, name: place.name ?? (place.main ? translate('Main settlement') : place.key) } : undefined;
    },
    busy: () => state.busy,
    cityScope: () => {
      const keys = (state.world?.settlements ?? [])
        .filter(place => state.cityScope === 'all' || state.selectedCities.has(place.key))
        .map(place => place.key)
        .sort();
      return { mode: state.cityScope, count: keys.length, total: state.world?.settlements?.length ?? 0, key: JSON.stringify([state.cityScope, keys]) };
    },
    onCityScope: mode => {
      // "Selected city" takes the place open in the inspector; with none, the list on the right picks it.
      if (mode === 'selection' && !state.selectedCities.size) {
        if (state.selectedTown) state.selectedCities.add(state.selectedTown);
        else actions.toast(translate('Select a city on the map or in the list on the right.'));
      }
      state.cityScope = mode;
      actions.syncCitySelection();
    },
    onChange: () => {
      actions.touchRecipe();
      state.regionControls.sync();
      actions.syncUrbanBackend();
    },
    onRegionChange: () => {
      actions.touchRecipe();
      state.regionControls.sync();
    },
    onAppearance: () => {
      state.projectRevision++;
      actions.scheduleAppearance();
    },
    run: actions.runStage,
    reroll: actions.rerollStage,
    runFamily: actions.runFamily,
    openPlace: () => {
      if (state.world && state.selectedTown) {
        $('#places-panel').hidden = false;
        actions.showInspector(state.selectedTown);
      }
    },
    openExecution: actions.openExecutionSettings,
    onNeuralSelected: () => void actions.inspectNeuralSelection(),
    availability: () => {
      const s = backendStatus();
      return { checked: s.checked, webgpu: s.webgpu, native: s.native.available, python: s.python.available };
    },
    heightmap: {
      source: host =>
        mountHeightmapSource(host, {
          getSettings: () => state.settings,
          disabled: () => state.busy,
          onChange: () => {
            actions.touchRecipe();
            state.terrainControls.sync();
            state.chain.sync();
          },
          importFile: () => $<HTMLButtonElement>('#terrain-import-heightmap').click(),
        }),
    },
    rerollRelief: () => {
      if (state.busy) return;
      migrateUrbanSeeds(state.settings);
      rerollReliefSeed(state.settings);
      $<HTMLInputElement>('#seed').value = state.settings.options.seed;
      actions.touchRecipe();
      state.terrainControls.sync();
      void actions.generate('terrain');
    },
    onFamily: family => {
      actions.syncFullGenerationButton(family);
      // The Edit tab reopens its last section (City content first); other tabs keep the map tool state.
      if (family === 'map' && state.world && !state.busy) state.editingTools.openTab();
      else window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'family' }));
      window.dispatchEvent(new CustomEvent('v2-family', { detail: family }));
      setText($('#generate-label'), FAMILY_LABELS[family]);
      actions.syncPlacesPanel(family);
      // Cities: the button names its scope (all cities / the selected city).
      if (family === 'cities') actions.syncCitySelection();
    },
  });

  state.mapControls = mountMapControls(state.chain.body('map-naming'), state.chain.body('map-export'), {
    getSettings: () => state.settings,
    getWorld: () => state.world,
    busy: () => state.busy,
    onNames: () => {
      void actions.redrawNames();
    },
    onExport: () => actions.dialog('#export-dialog'),
  });

  state.client.onEngineReset = () => state.chain.clearResults();
}

/** The urban forms, one per city stage, mounted into the chain's stage bodies; they replace the inert stand-in of `state.urbanControls`. */
export function mountUrbanStageForms(state: PageState, actions: PageActions): void {
  const urbanParts: [string, UrbanControlParts][] = [
    ['city-composition', { sections: ['layout', 'footprint', 'growth', 'fortifications', 'ports'], extras: ['header', 'phases', 'archetypes'] }],
    ['city-roads', { sections: ['streets'], extras: [] }],
    ['city-parcels', { sections: ['parcels'], extras: [] }],
    ['city-programme', { sections: ['programme'], extras: [] }],
    ['city-buildings', { sections: ['placement'], extras: [] }],
    ['city-houses', { sections: [], extras: ['mixtures'] }],
  ];

  {
    const forms = urbanParts.map(([stage, parts]) => {
      const host = document.createElement('div');
      state.chain.body(stage).append(host);
      return mountUrbanControls(
        host,
        () => state.settings,
        () => {
          // A stage form regenerates the targeted towns' buildings: protected houses keep all their edits.
          const kept = retainProtectedBuildingEdits(state.mods, m => isBuildingEdit(m) && (state.cityScope === 'all' || state.selectedCities.has(m.settlement)));
          state.mods = kept.mods;
          if (kept.dropped) actions.log(`${kept.dropped} building edit(s) dropped by this change; protected houses keep theirs.`);
          actions.touchRecipe();
          actions.syncUrbanBackend();
          state.urbanControls.sync();
        },
        { kind: 'global' },
        {
          ...parts,
          targets: () => (state.world?.settlements ?? []).filter(place => state.cityScope === 'all' || state.selectedCities.has(place.key)).map(place => place.key),
          placeDefaults: actions.cityControlDefaults,
          disabled: () => state.busy || (!!state.world?.settlements?.length && state.cityScope === 'selection' && !state.selectedCities.size),
        },
      );
    });
    state.urbanControls = { sync: () => batchUrbanSync(() => forms.forEach(form => form.sync())), dispose: () => forms.forEach(form => form.dispose()) };
  }
}
