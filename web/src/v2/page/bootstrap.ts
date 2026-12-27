/**
 * The end of start-up, run by main.ts after every mount: build stamp, recipe sync, client init (then the boot splash
 * goes), the test hook (`window.__v2Test`), a city code or link, the autosave restore, and the first engine probe.
 */
import type { PageActions, PageState } from './contract';
import { registerMessages, setText } from '../i18n';
import { FAMILIES, stageById } from '../stageRegistry';
import { armAutosave, takeAutosave, mountNewButton, saveAutosaveNow } from '../autosave';
import { $ } from './dom';
import { inspectMachine, releaseMachineStyle } from '../machineTier';
import { mountMachineDefault, mountPerformancePolicy, persistedSettings, repairMachinePreset } from './machineDefault';
import { reloadPreviousMapAtStartup, startupPlan } from '../startup';
import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import { note } from '../deviceJournal';
import { openedForNewBuild } from '../newBuild';
import { acceptResume, offerResume } from '../resumeOffer';
import { COMPACT_QUERY } from './phoneLayout';
import { projectWorld } from '../project';
import { nativeCityRecords } from '../nativeProducts';
import { blockAddress } from '../../../../rust/bridge/urbanBlockEdits';
import { shapeToolsOf } from './shapeTools';
import { pickOnMap } from './worldPicking';
import { entitiesAt } from '../entityPick';
import { currentMapId, holdMapId, keepRecentMap, keepShownMap, mapName, mapPicture, mountRecentMaps } from './recentMaps';

const RESUME_OFFER = 'Your last map can be rebuilt.',
  RESUME = 'Resume';
registerMessages({ [RESUME_OFFER]: { en: RESUME_OFFER, fr: 'Votre dernière carte peut être reconstruite.' }, [RESUME]: { en: RESUME, fr: 'Reprendre' } });

export async function mountPageBoot(state: PageState, actions: PageActions): Promise<void> {
  setText($('#build-info'), `${import.meta.env.VITE_BUILD_DATE ?? 'dev'} · ${import.meta.env.VITE_BUILD_COMMIT ?? 'local'}`);

  actions.syncControls();

  document.getElementById('boot-splash')?.remove();

  // The test hook (`window.__v2Test`) only with `?test=1`; never awaited here (see the restore below).
  const query = new URLSearchParams(location.search);
  if (query.get('test') === '1') void import('../testHook').then(({ mountV2TestHook }) => mountTestHook(mountV2TestHook, state, actions));
  const debug = query.get('debug');
  if (debug === 'display') void import('../displayOverlay').then(({ mountDisplayOverlay }) => mountDisplayOverlay(() => state.client.displayReport()));
  if (debug === 'style') void import('../displayOverlay').then(({ mountStyleOverlay }) => mountStyleOverlay(() => state.client.styleReportInput()));

  const modelPreview = query.get('model-preview');
  if (modelPreview !== null) {
    // Finish evaluating the entry before the preview's lazy compositor imports it.
    void import('./modelPreview').then(({ showModelPreview }) => showModelPreview(modelPreview, query.get('model-lod') === 'overview', state, actions)).catch(error => actions.toast(String(error), true));
    return;
  }

  mountPerformancePolicy();
  const desktop = '__TAURI_INTERNALS__' in globalThis;
  const machineProbe = inspectMachine(desktop && /Windows/i.test(navigator.userAgent) ? 'high-performance' : undefined);

  // Explicit links/tests win. Previous-map restoration is opt-in; ordinary openings propose a new landscape, except a
  // phone or tablet without a stored preference, which resumes a map left recently (see `startupPlan`).
  // Never awaited here: the entry module (main.ts awaits this function) must finish evaluating before the restored run
  // draws its map. In the build, the lazy renderer chunk imports the entry chunk, so `import('./mapRenderer')` waited
  // for the entry module, which waited for the run.
  void (async () => {
    // City preview chunks also import the entry's shared exports. Let the entry finish evaluating
    // before waiting for a shared link, just as for the autosave's lazy renderer below.
    await state.cityCodeSharing.restoreFromLocation();
    const explicit = new URLSearchParams(location.hash.slice(1)).has('city') || new URLSearchParams(location.search).get('test') === '1';
    const previous = explicit ? undefined : await takeAutosave();
    const plan = startupPlan(state.settings, previous, { explicit, restore: openedForNewBuild() || reloadPreviousMapAtStartup(), handheld: handheldDevice(), now: Date.now() });
    const saved = plan.mode === 'restore' ? plan.saved : undefined;
    note('startup', `${plan.mode}${previous ? ` · autosave ${previous.savedAt ? Math.round((Date.now() - previous.savedAt) / 1000) + ' s old' : 'undated'}${previous.view ? ' with a map' : ''}` : ''}`);
    // Until the restored map is drawn, the autosave keeps its view and map: a tab discarded again meanwhile still resumes it.
    let restoringView = saved?.view,
      restoringWorld = saved?.world;
    if (plan.mode === 'fresh') {
      repairMachinePreset(plan.settings);
      state.settings = plan.settings;
      state.mods = [];
      state.projectRevision++;
      actions.syncControls();
    }
    const startAutosave = () =>
      armAutosave(() => ({
        settings: persistedSettings(state.settings),
        mods: state.mods,
        world: projectWorld(state) ?? restoringWorld,
        view: state.world ? state.client.viewer.getView() : restoringView,
        ui: { tab: state.currentTab },
        id: currentMapId(),
        name: mapName(state) ?? saved?.name,
        picture: state.world ? mapPicture() : saved?.picture,
      }));
    holdMapId(saved?.id);
    // The first save takes the place of the previous map: that one goes among the recent maps before.
    if (plan.mode === 'fresh') await keepRecentMap(previous);
    const machine = await machineProbe;
    if (saved) {
      actions.setBusy(true);
      try {
        await actions.loadProject({ settings: saved.settings, mods: saved.mods });
        actions.log('Restore: latest recipe');
      } catch (e) {
        console.info('Autosave restore failed, starting fresh:', e);
      }
      // Loading a project protects its style; the restored autosave is this device's own recipe.
      releaseMachineStyle();
    }
    // Mounted once state.settings is the recipe of this start (fresh or restored): the preset swap applies to it only.
    if (!new URLSearchParams(location.hash.slice(1)).has('city')) mountMachineDefault(state, actions, machine);
    if (saved) {
      actions.setBusy(false);
      startAutosave(); // Save edits and pagehide even while the restored generation is still running.
      const rebuild = async (): Promise<void> => {
        note('resume', 'rebuild');
        // A saved map reopens as a project file does, with every direct edit; only a recipe without one is regenerated.
        if (saved.world) {
          actions.setBusy(true);
          try {
            await actions.loadProject({ settings: state.settings, mods: state.mods, world: saved.world });
          } finally {
            actions.setBusy(false);
          }
          releaseMachineStyle();
        } else await actions.generate('all');
        restoringView = undefined;
        restoringWorld = undefined;
        try {
          if (saved.view) state.client.viewer.setView(saved.view as never);
        } catch {
          /* The viewport is optional. */
        }
        try {
          if (saved.ui?.tab) actions.selectTab(saved.ui.tab);
        } catch {
          /* View state is optional. */
        }
      };
      // The stored preference rebuilds at once. A handheld without it restored the recipe only: the generation waits
      // for the user's tap (resumeOffer.ts; the phone layout shows it on the empty map).
      if (openedForNewBuild() || reloadPreviousMapAtStartup() !== undefined) await rebuild();
      else {
        offerResume(() => void rebuild());
        if (!matchMedia(COMPACT_QUERY).matches) actions.toast(RESUME_OFFER, false, { label: RESUME, run: acceptResume });
      }
    }
    if (!saved) startAutosave();
    else saveAutosaveNow();
    // The first map does not wait for the engine, its shaders or its saved neural weights. A phone or a modest machine
    // spends that work only when a map is asked for.
    if (machine.tier === 'capable' && !machine.handheld && !document.hidden) setTimeout(() => void state.client.prepareEngine(state.settings).catch(() => undefined), 300);
  })();
  mountNewButton($('#import-open'), () => keepShownMap(state));
  mountRecentMaps(state, actions);
  $('#osm-open').before($('#city-code-open'));

  const startupProbe = actions.inspectHardware();

  state.client.capabilitiesReady = () => startupProbe;
}

/** The page's side of the test API (testHook.ts). */
function mountTestHook(mount: typeof import('../testHook').mountV2TestHook, state: PageState, actions: PageActions): void {
  mount({
    getSettings: () => state.settings,
    getWorld: () => state.world ?? undefined,
    blockAddress: (key, saved) => {
      const layout = nativeCityRecords(state.world)?.[key]?.layouts[0];
      return layout && blockAddress(layout, saved);
    },
    isBusy: () => state.busy,
    editSelection: () => {
      const area = state.selectedSubdivision;
      if (area) return { town: area.key, kind: area.kind, id: area.id, point: { ...area.point } };
      const house = state.selectedBuilding;
      if (house) {
        const building = house.building as typeof house.building & { nativeRequestId?: string; nativeId?: string };
        return { town: house.settlement, kind: 'house', id: building.nativeRequestId ?? building.nativeId ?? String(house.index) };
      }
      return state.selectedTown ? { town: state.selectedTown, kind: 'settlement' } : undefined;
    },
    load: actions.loadProject,
    run: async places => {
      if (places === 'main') await actions.generateMainOnly();
      else await actions.generate('all');
    },
    smallPlacesSettled: () => state.smallPlaces?.settled() ?? Promise.resolve(),
    getViewer: () => state.client.viewer,
    prepareCapture: () => state.client.prepareViewportCapture(),
    pick: (sx, sy) => {
      const { clientWidth: w, clientHeight: h } = $('#map'),
        picked = state.world && pickOnMap(state, sx, sy, w, h);
      if (!picked) return undefined;
      const at = picked.site ?? picked.point;
      return { ground: state.client.groundAt(sx, sy, w, h), volume: state.client.pickAt(sx, sy, w, h)?.building?.id, at, entities: entitiesAt(state.world!, at, 6 * picked.metresPerPixel, picked.building).map(({ kind, town, index }) => ({ kind, town, index })) };
    },
    rerollTown: key => void actions.rerollCityStep('composition', [key]),
    displaySettled: signal => state.client.displaySettled(signal),
    runStage: (id, reroll) => {
      const family = FAMILIES.find(family => family.id === id);
      if (family) {
        if (reroll) throw new Error('A family has no reroll: reroll one of its stages');
        return actions.runFamily(family.id);
      }
      const stage = stageById.get(id);
      if (!stage) throw new Error(`Unknown stage: ${id}`);
      return reroll ? actions.rerollStage(stage) : actions.runStage(stage);
    },
    lastRunError: () => state.lastRunError,
    frameState: () => state.client.frameState(),
    displayReport: () => state.client.displayReport(),
    styleReportInput: () => state.client.styleReportInput(),
    appearanceSettled: signal => actions.appearanceSettled(signal),
    appearanceIdle: () => state.client.appearanceIdle(),
    refreshAppearance: () => actions.refreshAppearance(),
    renderRequest: () => state.client.renderRequest(),
    setCapture: on => {
      state.client.captureRequests = on;
    },
    captured: () => state.client.capturedRequests,
    saveProject: async () => (await (await import('../projectBinary')).serializeProjectBinary(state.settings, projectWorld(state), state.mods)).arrayBuffer(),
    shapes: () => shapeToolsOf(state),
    wallShape: {
      start: (town, key) => state.wallShapeEditor.start(town, key),
      session: () => state.wallShapeEditor.session(),
      moveGate: (id, p) => state.wallShapeEditor.moveGate(id, p),
      moveVertex: (index, p) => state.wallShapeEditor.moveVertex(index, p),
      addGate: (p, kind) => state.wallShapeEditor.addGate(p, kind),
      gate: (id, action) => state.wallShapeEditor.gate(id, action),
      validate: () => state.wallShapeEditor.validate(),
      reset: async (town, key) => {
        const [{ applyWallOverride }, { wallOverride, withoutWallShape }] = await Promise.all([import('./wallEditor'), import('../wallShape')]);
        await applyWallOverride(state, actions, town, key, withoutWallShape(wallOverride(state.settings, town, key)));
      },
      stop: () => {
        state.wallShapeEditor.stop();
        window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' }));
      },
    },
  });
}
