import { ultraTown } from '../../render/ultraPilot';
/**
 * Opening a project: the import dialog (project, recipe or composition, heightmap), the expert recipe dialog, city
 * codes and links, and `loadProject`, which replaces the page's project (also used by the autosave restore).
 */
import { protectMachineStyle } from '../machineTier';
import type { PageActions, PageState } from './contract';
import { setHTML, insertHTML, setText, getLanguage, registerMessages } from '../i18n';
import type { World } from '../../gen/types';
import { readHeightmap } from '../../ui/terrainHeightmap';
import { acceptHeightmap, heightmapPixels } from '../heightmapModel';
import { mountHeightmapImportOptions } from '../heightmapLibrary';
import { hasPrivatePart } from '../gameNotes';
import { MAX_JSON_PROJECT_BYTES, projectWorld, validateSettings } from '../project';
import type { V2Settings } from '../contracts';
import { applyBuildingEdits } from '../edits';
import { isBinaryProject, MAX_BINARY_PROJECT_BYTES, openProjectPayload } from '../projectBinary';
import { resolveAutoBackend } from '../runtimeChoices';
import { restoreMapNames } from '../mapNaming';
import { mountCityCodeSharing } from '../cityCodeSharing';
import { firstPendingGeneration } from '../fullGeneration';
import { nativeCityRecords } from '../nativeProducts';
import { continueFmgRegion, FMG_REGION_UPDATE_FAILED } from '../fmg/fmgRegionContinuation';
import { blockAddress } from '../../../../rust/bridge/urbanBlockEdits';
import { $ } from './dom';
import { composeJob, projectJob } from './projectWorkers';
import { mountOsmImport, osmCredits } from '../osm/osmDialog';
import { mountMapExtentEditor } from '../mapExtentDialog';
import { leaveLinkedTown, openLinkedTown } from './linkedTown';
import { holdMapId, keepShownMap } from './recentMaps';
import { adoptPicture } from '../beta/tracing/picture';

export function createProjectsActions(state: PageState, actions: PageActions) {
  async function loadProject(project: { settings: V2Settings; mods: unknown[]; world?: World }, rebuilds = false): Promise<void> {
    await leaveLinkedTown(state, actions);
    if (state.world) {
      await keepShownMap(state);
      holdMapId();
    }
    if (project.settings.tracing) await adoptPicture(project.settings.tracing);
    state.historyDock?.close();
    protectMachineStyle();
    state.labelBaseline = undefined;
    state.smallPlaceRecipe = undefined;
    await state.smallPlaces?.stop();
    const connections = { localServer: state.settings.runtime?.localServer ?? state.bootRuntime.localServer, pythonServer: state.settings.runtime?.pythonServer ?? state.bootRuntime.pythonServer };
    if (state.connectLocal && project.settings.runtime) project.settings.runtime = { ...project.settings.runtime, ...connections };
    state.client.invalidateRetained();
    state.chain.clearResults();
    state.previewBase = undefined;
    state.selectedCities.clear();
    state.cityScope = 'all';
    state.selectedTown = 'main';
    actions.closeInspector();
    state.pendingRegionPosition = undefined;
    state.pendingSettlement = undefined;
    state.settings = resolveAutoBackend(project.settings);
    state.mods = project.mods;
    state.pristine = project.world ? restoreMapNames(project.world, state.settings, getLanguage()) : undefined;
    state.world = state.pristine ? applyBuildingEdits(state.pristine, state.mods).world : undefined;
    actions.touchRecipe();
    await actions.syncControls();
    if (state.world) {
      await state.client.show(state.world);
      state.canvas.hidden = false;
      $('#empty-map').hidden = true;
      actions.updateWorld();
      const notice = state.world.stats['v2.compositionNotice'];
      if (notice) actions.toast(String(notice));
    } else {
      await state.client.clear();
      state.canvas.hidden = true;
      $('#empty-map').hidden = false;
      actions.updateWorld();
      setHTML($('#settlement-list'), '<p class="hint">Create the region to restore this recipe’s settlements.</p>');
      if (!rebuilds) actions.toast('Recipe loaded. Create the region to rebuild it.');
    }
  }

  return { loadProject };
}

registerMessages({
  'This code was shared from an imported or hand-drawn relief: load its heightmap or project to get the same land.': {
    en: 'This code was shared from an imported or hand-drawn relief: load its heightmap or project to get the same land.',
    fr: 'Ce code vient d’un relief importé ou dessiné : chargez sa heightmap ou son projet pour retrouver le même terrain.',
  },
});

/** A dialog's own close control: its `[data-close]` buttons or the × ending its head. */
const DIALOG_CLOSE = '[data-close], .dialog-head > button:last-child, :scope > header > button:last-child';
/**
 * Touch has no Escape key: a tap on the backdrop of a modal dialog clicks its close control, so the dialog's own close
 * logic runs. A dialog without one (a blocking choice) stays open. Touch events only: mouse and pen keep today's
 * behaviour. The touchend is cancelled so its compatibility click does not land on what lay under the dialog.
 */
function closeDialogsOnBackdropTap(): void {
  let pressed: HTMLDialogElement | undefined;
  const backdrop = (target: EventTarget | null, touch: Touch | undefined): HTMLDialogElement | undefined => {
    if (!touch || !(target instanceof HTMLDialogElement) || !target.open) return undefined;
    const box = target.getBoundingClientRect();
    return touch.clientX < box.left || touch.clientX > box.right || touch.clientY < box.top || touch.clientY > box.bottom ? target : undefined;
  };
  document.addEventListener('touchstart', event => (pressed = event.touches.length === 1 ? backdrop(event.target, event.changedTouches[0]) : undefined), { capture: true, passive: true });
  document.addEventListener(
    'touchend',
    event => {
      const dialog = backdrop(event.target, event.changedTouches[0]),
        close = dialog && dialog === pressed ? dialog.querySelector<HTMLElement>(DIALOG_CLOSE) : null;
      pressed = undefined;
      if (!close) return;
      event.preventDefault();
      close.click();
    },
    { capture: true, passive: false },
  );
}

export function mountProjectFiles(state: PageState, actions: PageActions): void {
  insertHTML($('#import-dialog'), 'afterend', '<dialog id="osm-dialog" aria-labelledby="osm-title"></dialog>');
  insertHTML($('.map-bottom'), 'beforeend', `<div id="map-attribution" hidden>${osmCredits}</div>`);
  mountOsmImport(state, actions);
  insertHTML(
    $('#project-file'),
    'beforebegin',
    `<label class="label" for="import-scope">What should be imported from this file?</label><select id="import-scope"><option value="complete">Complete project · map + recipe + edits</option><option value="terrain">Territory · keep my settlement recipe</option><option value="urban">Settlement recipe · keep my territory</option></select><p class="hint" style="margin:8px 0 14px">Compositions retain the exact terrain and reset urban geometry: rebuild the settlements with the selected recipe.</p>`,
  );

  document.querySelectorAll<HTMLButtonElement>('[data-close]').forEach(
    b =>
      (b.onclick = () => {
        $<HTMLDialogElement>(`#${b.dataset.close}`).close();
      }),
  );
  closeDialogsOnBackdropTap();

  $('#import-open').onclick = () => actions.dialog('#import-dialog');

  $('#heightmap-import-quick').onclick = () => actions.dialog('#import-dialog');

  $('#export-open').onclick = () => {
    actions.dialog('#export-dialog');
  };

  // E34: crop / extend the current map (its own dialog, preflight and undo).
  mountMapExtentEditor(state, actions, $('#expert-open'));

  $('#expert-open').onclick = () => {
    // A text to copy and send: the private notes stay out, and come back when the recipe is applied.
    const { pins, ...recipe } = state.settings,
      clone = structuredClone(hasPrivatePart(state.settings) ? recipe : state.settings);
    delete clone.tracing;
    delete clone.options.importedHeight;
    $<HTMLTextAreaElement>('#expert-json').value = JSON.stringify(clone, null, 2);
    setText($('#expert-error'), '');
    actions.dialog('#expert-dialog');
  };

  $('#expert-apply').onclick = () => {
    try {
      const next = JSON.parse($<HTMLTextAreaElement>('#expert-json').value);
      if (state.settings.options.importedHeight) next.options.importedHeight = state.settings.options.importedHeight;
      next.tracing ??= state.settings.tracing;
      if (hasPrivatePart(state.settings)) next.pins ??= state.settings.pins;
      validateSettings(next);
      state.settings = next;
      actions.touchRecipe();
      actions.syncControls();
      $<HTMLDialogElement>('#expert-dialog').close();
      actions.toast('Recipe applied. Run the generation you need.');
    } catch (e) {
      setText($('#expert-error'), String(e));
    }
  };

  state.cityCodeSharing = mountCityCodeSharing({
    pending: () => !!state.world && !!firstPendingGeneration(state.settings, state.pristine ?? state.world, actions.cityTargets()),
    getSettings: () => state.settings,
    getWorld: () => state.world,
    getMods: () => state.mods,
    extendRegion: {
      available: () => !!state.settings.region?.fmgSource && !!state.world?.settlements?.length,
      plan: map => {
        const cities = nativeCityRecords(state.world);
        return continueFmgRegion(
          state.settings,
          map,
          (state.world?.settlements ?? []).map(place => ({ key: place.key, population: place.population, culture: place.culture, walls: cities?.[place.key]?.layouts[0] ? (cities[place.key].layouts[0].enclosures ?? []).filter(wall => !wall.purpose) : undefined })),
        );
      },
      apply: async update => {
        if (!(await actions.applyFmgRegionUpdate(update))) throw new Error(state.lastRunError || FMG_REGION_UPDATE_FAILED);
      },
    },
    extendBurg: async hints => {
      const current = state.world?.settlements?.find(place => place.key === 'main');
      if (!current || !nativeCityRecords(state.world)?.main) throw new Error('Open the original burg first.');
      const { continueBurg } = await import('../externalCity/fmgContinuation');
      const recipe = continueBurg(state.settings, current, hints);
      if (!(await actions.selectHistoryStage('main', hints.population!, recipe))) throw new Error('The population change was not applied.');
    },
    blockAddress: (key, saved) => {
      const layout = nativeCityRecords(state.world)?.[key]?.layouts[0];
      return layout && blockAddress(layout, saved);
    },
    busy: () => state.busy,
    toast: message => actions.toast(message),
    loadPreview: async (source, link) => {
      const { openCityPreview, openPreviewQuality } = await import('../openCityPreview');
      openPreviewQuality(link);
      await openLinkedTown(state, actions, source, () => {
        $<HTMLButtonElement>('#cancel-job').disabled = true;
        const project = openCityPreview(source, link, actions.updateProgress);
        if (!ultraTown) return project;
        return project.then(async p => ({ ...p, world: await (await import('../atelier/townPilot')).seedTown(p.world, () => !state.cancelled, p.settings) }));
      });
      actions.log('Import: Azgaar FMG');
    },
    load: async (recipe, source) => {
      if (state.busy) return;
      actions.setBusy(true);
      try {
        await actions.loadProject(recipe, true);
        actions.log(source ? 'Import: Azgaar FMG' : 'Import: generation code');
        if (recipe.reliefMissing) actions.toast('This code was shared from an imported or hand-drawn relief: load its heightmap or project to get the same land.');
      } finally {
        actions.setBusy(false);
      }
      // An opened code or link shows its city: run the whole chain without waiting for a click
      // (not awaited, so the import dialog closes while it runs).
      void actions.runFullGeneration();
    },
  });

  $<HTMLInputElement>('#project-file').onchange = async e => {
    const input = e.target as HTMLInputElement,
      file = input.files?.[0];
    if (!file || state.busy) return;
    actions.setBusy(true);
    $<HTMLButtonElement>('#cancel-job').disabled = true;
    setText($('#progress-label'), 'Reading & preparing the project…');
    setText($('#progress-time'), '');
    try {
      if (file.size > MAX_BINARY_PROJECT_BYTES) throw new Error('Binary project is too large (2 GiB compressed maximum).');
      const binary = isBinaryProject(new Uint8Array(await file.slice(0, 8).arrayBuffer()));
      if (!binary && file.size > MAX_JSON_PROJECT_BYTES) throw new Error('JSON project is too large (256 MiB maximum). Use a .muproj file for large maps.');
      const source = binary ? { buffer: await file.arrayBuffer() } : { text: await file.text() },
        transfer = 'buffer' in source ? [source.buffer!] : [],
        scope = $<HTMLSelectElement>('#import-scope').value;
      const project =
        scope === 'complete'
          ? source.buffer
            ? await openProjectPayload(await projectJob<Blob>({ action: 'unpack', buffer: source.buffer }, transfer))
            : await projectJob<{ settings: V2Settings; world?: World; mods: unknown[] }>({ action: 'parse', text: source.text! })
          : await composeJob({ scope, ...source, current: state.settings, world: projectWorld(state), mods: state.mods }, transfer);
      await actions.loadProject(project);
      $<HTMLDialogElement>('#import-dialog').close();
      actions.log(`Import ${scope} : ${file.name}`);
    } catch (e) {
      actions.reportAppearanceError(e);
    } finally {
      input.value = '';
      actions.setBusy(false);
    }
  };

  const heightInfo = $('#import-height-info');
  const heightSettings = document.createElement('div');
  heightInfo.after(heightSettings);
  const heightOptions = mountHeightmapImportOptions(heightSettings, {
    getSettings: () => state.settings,
    disabled: () => state.busy,
    onChange: () => {
      actions.touchRecipe();
      actions.syncControls();
    },
  });
  const syncHeightmap = () => {
    const pixels = heightmapPixels(state.settings);
    const name = state.settings.terrain?.heightmap?.name ?? state.settings.options.importedHeight?.name;
    setText(heightInfo, pixels ? `${name ?? 'Heightmap'} · ${pixels} × ${pixels} px` : 'No heightmap imported.');
    heightOptions.sync();
  };
  new MutationObserver(syncHeightmap).observe($('#import-dialog'), { attributes: true, attributeFilter: ['open'] });

  $<HTMLInputElement>('#heightmap-file').onchange = async e => {
    const input = e.target as HTMLInputElement,
      file = input.files?.[0];
    if (!file || state.busy) return;
    const settings = state.settings;
    try {
      const imported = await readHeightmap(file);
      if (settings !== state.settings || state.busy) return;
      acceptHeightmap(settings, imported, file.name);
      state.terrainControls.sketchHost.dispatchEvent(new CustomEvent('relief-source-changed', { bubbles: true, detail: 'import' }));
      actions.touchRecipe();
      actions.syncControls();
      syncHeightmap();
      actions.toast('Heightmap ready. Set the elevations, then create the topography.');
    } catch (e) {
      actions.toast(String(e), true);
    } finally {
      input.value = '';
    }
  };

  $('#clear-heightmap').onclick = () => {
    delete state.settings.options.importedHeight;
    if (state.settings.terrain) {
      delete state.settings.terrain.sketch;
      delete state.settings.terrain.heightmap;
      delete state.settings.terrain.zones;
      delete state.settings.terrain.modification;
    }
    actions.touchRecipe();
    actions.syncControls();
    syncHeightmap();
  };
}
