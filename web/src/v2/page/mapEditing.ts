/**
 * Direct edits of the map: the names and labels editor (and the name redraw, serialized and superseded by revision),
 * the river and road editors, the outline editor of quarters, blocks and parcels, the wall shape tool, and the town
 * mover. Each edit
 * replaces the displayed world through `applyDirectMapEdit`.
 */
import { beginLocalEditTrace } from '../localEditTrace';
import { byHand } from '../cityCode';
import type { PageActions, PageState } from './contract';
import { getLanguage, numberLocale, registerMessages, translate } from '../i18n';
import { settlementDisplayName } from '../mapPresentation';
import type { World } from '../../gen/types';
import { applyBuildingEdits, separateBuildingEdits } from '../edits';
import { mountMapLabelEditor } from '../mapLabelEditor';
import { mountNetworkEditor } from '../networkEditor';
import { askTownMoveRoads, mountTownMoveEditor } from '../townMoveEditor';
import { commitTownMoves } from '../townMove';
import { roadAffectedTowns, roadTownNeedsChoice } from '../roadTownAccess';
import { withRoadEditChanges } from '../urbanRoadEditing';
import { mountContourEditor } from '../contourEditor';
import { mountWallShapeEditor } from '../wallShapeEditor';
import { commitWallShape } from './wallEditor';
import { editableContours, settingsForContourEdit, controlledContour, type ContourEdit, type ContourState } from '../contourEdits';
import { chooseAction } from '../actionDialog';
import { validateSettings } from '../project';
import type { V2Settings } from '../contracts';
import { startEditProgress } from './editProgress';
import { editHistoryOf } from './editHistory';
import type { RustTownSnapshot } from '../rustUrban';
import { showPlanView } from './editingToolbar';
import { completeTerrainPreview } from './view3d';
import { refreshMapLabelPresentation, renameMap } from '../mapNaming';
import { withNamesOf } from '../namesOnlyWorld';
import { $ } from './dom';
import { mountSettlementAdd } from './settlementAdd';
import { editNetworkEntity } from './entitySheet';
import { inspectUrbanLabel } from '../urbanLabelInspector';
import { settingsComposition } from '../appearance';

const DIRECT_EDIT_BUSY = 'Wait for the current run to finish, then apply the edit again.';
registerMessages({ [DIRECT_EDIT_BUSY]: { en: DIRECT_EDIT_BUSY, fr: 'Attendez la fin du calcul en cours, puis appliquez de nouveau la modification.' } });

export function createMapEditingActions(state: PageState, actions: PageActions) {
  function syncNameOrigins(): void {
    state.nameOrigins.forEach(form => form.sync());
  }

  function redrawNames(mode: 'all' | 'labels' = 'all'): Promise<void> {
    if (state.busy) return Promise.resolve();
    state.labelBaseline = undefined;
    const revision = ++state.namingRevision;
    state.projectRevision++;
    $('#map-names-apply').setAttribute('aria-busy', 'true');
    state.namingWork = state.namingWork
      .catch(() => {})
      .then(async () => {
        if (revision !== state.namingRevision || state.busy) return;
        if (!state.world) {
          state.mapControls.sync();
          actions.syncNameOrigins();
          return;
        }
        const previous = state.pristine ?? state.world,
          shown = state.world;
        state.pristine = mode === 'labels' && previous.names ? refreshMapLabelPresentation(previous, state.settings) : renameMap(previous, state.settings, getLanguage());
        state.client.updateRetainedNames(previous, state.pristine);
        // A names-only edit keeps the geometry on screen and replaces the names overlay alone (top and tilted views,
        // no terrain, town or cartography pass). Anything more falls back to the whole snapshot and show().
        const sameBase = !state.previewBase && shown.terrain === previous.terrain && shown.roads === previous.roads && shown.landuse === previous.landuse;
        const renamed = sameBase ? withNamesOf(shown, previous, state.pristine) : undefined;
        state.world = renamed ?? applyBuildingEdits(state.pristine, state.mods).world;
        if (renamed) await state.client.showNames(state.world);
        else await state.client.show(state.world, true);
        if (revision === state.namingRevision) {
          actions.updateWorld(true);
          actions.syncNameOrigins();
          state.inspectorForms.forEach(form => form.sync());
        }
      })
      .catch(actions.reportAppearanceError)
      .finally(() => {
        if (revision === state.namingRevision) $('#map-names-apply').setAttribute('aria-busy', 'false');
      });
    return state.namingWork;
  }

  /** Direct map edits replace the current snapshot; the full project saves that result. The edit is accepted only once
   * shown: a refused edit (a run in progress) or a failed display throws, with the previous snapshot restored, so the
   * calling editor keeps its draft or session instead of believing it committed. */
  async function applyDirectMapEdit(next: World): Promise<void> {
    if (state.busy) throw new Error(DIRECT_EDIT_BUSY);
    const previous = { world: state.world, pristine: state.pristine, labelBaseline: state.labelBaseline, previewBase: state.previewBase, smallPlaceRecipe: state.smallPlaceRecipe };
    state.labelBaseline = undefined;
    state.previewBase = undefined;
    if (next.terrain !== state.world?.terrain) next.stats = { ...next.stats, 'v2.waterEditRevision': Math.max(Number(next.stats['v2.waterEditRevision'] ?? 0), Number(state.world?.stats['v2.waterEditRevision'] ?? 0) + 1) };
    // The building edits stay recorded: a later run draws the town again without them, then applies them.
    const { pristine, world } = separateBuildingEdits(next, state.mods);
    state.pristine = pristine;
    state.world = world;
    state.smallPlaceRecipe = undefined;
    state.client.invalidateRetained();
    try {
      await state.client.show(world, true);
    } catch (error) {
      // Only roll back while nothing newer replaced the snapshot meanwhile.
      if (state.world === world) {
        Object.assign(state, previous);
        state.client.invalidateRetained();
        if (previous.world) await state.client.show(previous.world, true).catch(actions.reportAppearanceError);
        actions.updateWorld();
      }
      throw error;
    }
    actions.touchRecipe();
    actions.updateWorld();
  }
  return { syncNameOrigins, redrawNames, applyDirectMapEdit };
}

/** Finish of a road session: the towns the edited roads reach are rebuilt (only their affected blocks) or keep their
 * buildings and only adapt their accesses, as the user chooses; those in `agreed` are rebuilt without asking again.
 * Undefined: the user goes on editing. */
async function prepareRoadEdit(state: PageState, actions: PageActions, before: World, next: World, agreed: readonly string[]): Promise<World | undefined> {
  // A run already in progress would race the town rebuild: the session stays open (the editor reports the error).
  if (state.busy) throw new Error(DIRECT_EDIT_BUSY);
  const keys = roadAffectedTowns(before, next);
  if (!keys.length) return { ...next, stats: { ...next.stats, 'v2.roadEditReport': translate('Road edits applied. No settlement needs rebuilding.') } };
  const towns = keys.filter(key => !agreed.includes(key) && roadTownNeedsChoice(next, key));
  let choice: 'access' | 'rebuild' | 'edit' = 'access';
  if (towns.length) {
    const answer = await chooseAction({
      id: 'road-towns-dialog',
      title: 'Update affected settlements',
      message: 'Keep the edited roads and rebuild only the affected blocks, or adapt the accesses while keeping the buildings.',
      details: towns.map(key => settlementDisplayName(next, key, state.settings) ?? key),
      cancelValue: 'edit',
      choices: [
        { value: 'edit', label: 'Continue road editing' },
        { value: 'rebuild', label: 'Rebuild affected blocks' },
        { value: 'access', label: 'Update accesses only', primary: true },
      ],
    });
    choice = answer.value ?? 'edit';
    if (choice === 'edit') return undefined;
    if (state.busy) throw new Error(DIRECT_EDIT_BUSY);
  }
  const rebuild = keys.filter(key => !towns.includes(key) || choice === 'rebuild'),
    access = choice === 'rebuild' ? [] : towns;
  await state.smallPlaces?.stop();
  const work = rebuild.length && access.length ? startEditProgress(state, 'Roads', 'Rebuild affected blocks', 2) : undefined;
  actions.setBusy(true, true);
  try {
    const { runTowns } = await import('../atelier/townWorkshop');
    const run = (from: World, towns: string[], how: 'rebuild' | 'access'): Promise<World> =>
      runTowns(
        separateBuildingEdits(from, []).pristine,
        state.settings,
        towns,
        base => state.client.run('towns', state.settings, base, undefined, undefined, undefined, towns, undefined, actions.updateProgress, false, how),
        () => true,
      );
    let updated = withRoadEditChanges(before, { ...next, stats: { ...next.stats, 'v2.roadRebuiltBlocks': 0, 'v2.roadAccessUnreachable': '' } }, keys);
    if (rebuild.length) updated = await run(updated, rebuild, 'rebuild');
    work?.next('Update accesses only');
    if (access.length) updated = await run(updated, access, 'access');
    work?.complete();
    if (updated.stats['v2.roadAccessUnreachable']) actions.toast('Some town accesses could not be routed. Try another waypoint or rebuild the affected town.', true);
    const blocks = Number(updated.stats['v2.roadRebuiltBlocks'] ?? 0);
    const report = translate('Road edits applied. Blocks rebuilt: {blocks}. Settlements checked: {places}.').replace('{blocks}', blocks.toLocaleString(numberLocale())).replace('{places}', keys.length.toLocaleString(numberLocale()));
    return { ...updated, terrain: next.terrain, stats: { ...updated.stats, 'v2.roadEditReport': report } };
  } finally {
    work?.finish();
    actions.setBusy(false);
  }
}

/** One town rebuilt with an edited copy of the settings, as one named undo step. The run starts from the generated map
 * and the building edits are applied to its result, as for any town run. `check` reads the result before anything is
 * replaced: a text refuses it, and the map and the settings stay as they were. `then` gives the settings of a second run
 * read from the result of the first one; only the last result is shown. */
export async function runTownEdit(state: PageState, actions: PageActions, edit: { town: string; settings: V2Settings; label: string; then?(updated: World): V2Settings | undefined; check?(updated: World, before: World): string | undefined }): Promise<string | undefined> {
  if (state.busy || !state.world || state.previewBase) throw new Error(DIRECT_EDIT_BUSY);
  validateSettings(edit.settings);
  const before = state.pristine ?? state.world;
  const trace = beginLocalEditTrace?.({ action: 'town', town: edit.town });
  actions.setBusy(true, true);
  trace?.phase('accepted');
  let updated: World,
    settings = edit.settings;
  const run = async (base: World): Promise<World> => {
    const { runTowns } = await import('../atelier/townWorkshop');
    return runTowns(
      base,
      settings,
      [edit.town],
      from => state.client.run('town', settings, from, edit.town, undefined, undefined, undefined, undefined, actions.updateProgress, false, undefined, true, trace),
      () => true,
    );
  };
  try {
    await state.smallPlaces?.stop();
    trace?.phase('queueStopped');
    trace?.phase('engineStart');
    updated = await run(before);
    const next = edit.then?.(updated);
    if (next) {
      validateSettings(next);
      settings = next;
      updated = await run(updated);
    }
    trace?.phase('engineEnd');
  } catch (error) {
    trace?.finish('refused', String(error));
    throw error;
  } finally {
    actions.setBusy(false);
  }
  const refusal = edit.check?.(updated, before);
  if (refusal) {
    trace?.finish('refused', refusal);
    return refusal;
  }
  trace?.world(before, updated);
  const commit = async (): Promise<void> => {
    state.settings = settings;
    state.labelBaseline = undefined;
    state.pristine = updated;
    state.world = applyBuildingEdits(updated, state.mods).world;
    trace?.phase('showStart');
    await state.client.show(state.world, true);
    trace?.phase('showEnd');
    actions.touchRecipe();
    actions.updateWorld();
    trace?.phase('worldUiEnd');
    trace?.finish('done');
  };
  const history = editHistoryOf(state);
  await (history ? history.edit(edit.label, commit) : commit());
  return undefined;
}

const OUTLINE_KEPT = 'Outline kept — site constraints';

/** One outline edit: the chosen town alone is rebuilt through its current stage with the edited recipe. Returns the
 * engine's warning when it refused or changed the outline. */
async function applyContourEdit(state: PageState, actions: PageActions, edit: ContourEdit): Promise<string | undefined> {
  if (!state.world) throw new Error('Create the terrain first.');
  const before = state.pristine ?? state.world,
    next = settingsForContourEdit(state.settings, edit);
  validateSettings(next);
  // An outline the control leaves unchanged only updates the recipe: nothing to rebuild.
  if (edit.shape && controlledContour(edit.target.shape, edit.shape) === edit.shape) {
    state.settings = next;
    await actions.applyDirectMapEdit({ ...state.world });
    return;
  }
  await state.smallPlaces?.stop();
  actions.setBusy(true, true);
  let updated: World;
  try {
    const { runTowns } = await import('../atelier/townWorkshop');
    updated = await runTowns(
      before,
      next,
      [edit.target.town],
      from => state.client.run('town', next, from, edit.target.town, undefined, undefined, undefined, undefined, actions.updateProgress, false, undefined, true),
      () => true,
    );
  } finally {
    actions.setBusy(false);
  }
  state.settings = next;
  await actions.applyDirectMapEdit(updated);
  return outlineResult(before, updated, edit).warning;
}

/** What the engine says when it refused or changed an outline, and whether it kept the former one. */
export function outlineResult(before: World, updated: World, edit: ContourEdit): { warning?: string; kept: boolean } {
  const warningsOf = (world: World) => (world.debug?.v2RustCities as Record<string, RustTownSnapshot> | undefined)?.[edit.target.town]?.warnings ?? [];
  const warnings = warningsOf(updated),
    previous = warningsOf(before);
  const pattern = /retouche|outline|contour|split|block edit|lot edit|parcel edit|quarter edit/i;
  const targets = editableContours(updated, edit.target.kind),
    actual = targets.find(t => t.town === edit.target.town && t.id === edit.target.id);
  const unchanged = edit.parts ? targets.length <= editableContours(before, edit.target.kind).length : edit.shape ? actual && controlledContour(edit.target.shape, actual.shape) === actual.shape : !!actual;
  const warning = warnings.find(w => !previous.includes(w) && pattern.test(w)) ?? (unchanged ? (warnings.find(w => pattern.test(w)) ?? OUTLINE_KEPT) : undefined);
  // The engine names a lot by its internal key: the reader has it under his eyes.
  return { warning: warning && translate(warning).replace(/\s+\S+\/\S+/g, ''), kept: !!unchanged };
}

export function mountMapEditing(state: PageState, actions: PageActions): void {
  const focus = (point: { x: number; y: number }) => {
    const view = state.client.viewer.getView();
    state.client.viewer.setView({ ...view, cx: point.x, cy: point.y });
  };
  state.labelEditor = mountMapLabelEditor($('#edit-labels'), {
    getWorld: () => (state.previewBase ? undefined : state.world),
    getSettings: () => state.settings,
    onChange: () => void actions.redrawNames('labels'),
    onNames: () => {
      void actions.redrawNames();
    },
    // No onPlace: picking a name never changes what the next run generates (selected town and cities, city scope).
    // A name's editor opens in its section of the Edit tab: City content for places and city objects, Paths for roads
    // and rivers.
    editPlace: key => actions.showInspector(key, true),
    editNetwork: (kind, key) => {
      const world = state.world;
      if (!world || state.busy) return;
      const features: readonly { nameKey?: string; path: readonly { x: number; y: number }[] }[] = kind === 'road' ? (world.roads ?? []) : world.terrain.rivers,
        index = features.findIndex(feature => feature.nameKey === key),
        path = features[index]?.path;
      if (path?.length) editNetworkEntity(state, kind, path[Math.floor(path.length / 2)], index, true);
      else actions.toast('No geometry at this location. Build this stage first.');
    },
    editUrban: address => {
      if (state.world && !state.busy && !inspectUrbanLabel(state.world, address, actions, focus)) actions.toast('No geometry at this location. Build this stage first.');
    },
    map: $('#map'),
    getView: () => state.client.viewer.getView(),
    projection: () => state.client.viewer.projection(),
    focus,
    textLayerOn: () => state.settings.appearance?.composition?.text.visible ?? settingsComposition(state.settings).text.visible,
    enableTextLayer: () => actions.writeRecipe('text.visible', true),
  });

  state.labelEditor.sync();

  registerMessages({ 'Names & labels': { en: 'Names & labels', fr: 'Noms et étiquettes' }, 'Edit name and visibility': { en: 'Edit name and visibility', fr: 'Modifier le nom et sa visibilité' } });

  const riverEditorHost = document.createElement('div');

  riverEditorHost.id = 'river-editor';

  $('#edit-rivers').append(riverEditorHost);

  const networkHost = {
    map: $('#map'),
    getWorld: () => (state.previewBase ? undefined : state.world),
    riverEdited: byHand,
    getView: () => state.client.viewer.getView(),
    planView: () => showPlanView(state),
    getSettings: () => state.settings,
    busy: () => state.busy,
    toast: actions.toast,
    resolvePreview: () => completeTerrainPreview(state, actions),
  };

  state.riverEditor = mountNetworkEditor({ ...networkHost, setWorld: next => actions.applyDirectMapEdit(next, 'River'), panel: riverEditorHost, tools: ['rivers', 'riverDraw', 'addRiver'] });

  state.roadEditor = mountNetworkEditor({ ...networkHost, setWorld: next => actions.applyDirectMapEdit(next, 'Road'), panel: $('#edit-roads'), tools: ['roads', 'draw'], prepareRoadEdit: (before, next, agreed) => prepareRoadEdit(state, actions, before, next, agreed) });

  $('#network-tool-slot').append($('.v2-network-shortcuts'));

  const contourTools = document.createElement('div');
  contourTools.id = 'contour-tool-slot';
  $('#network-tool-slot').append(contourTools);
  state.contourEditor = mountContourEditor({
    map: $('#map'),
    toolbar: contourTools,
    getView: networkHost.getView,
    planView: networkHost.planView,
    busy: () => state.busy,
    toast: actions.toast,
    capture: () => (state.world && !state.previewBase ? { world: state.world, settings: state.settings } : undefined),
    restore: async (snapshot: ContourState) => {
      state.settings = structuredClone(snapshot.settings);
      await actions.applyDirectMapEdit(snapshot.world);
    },
    apply: edit => applyContourEdit(state, actions, edit),
  });
  state.wallShapeEditor = mountWallShapeEditor({
    map: $('#map'),
    toolbar: contourTools,
    getView: networkHost.getView,
    planView: networkHost.planView,
    busy: () => state.busy,
    world: networkHost.getWorld,
    toast: actions.toast,
    commit: (target, draft) => commitWallShape(state, actions, target, draft),
  });

  mountSettlementAdd(state, actions, $('.v2-network-shortcuts'));

  state.townMover = mountTownMoveEditor({
    map: $('#map'),
    toolbar: $('.v2-network-shortcuts'),
    getWorld: networkHost.getWorld,
    getView: networkHost.getView,
    busy: () => state.busy,
    error: actions.reportAppearanceError,
    places: $('#places-panel'),
    setView: view => state.client.viewer.setView(view),
    groundAt: (sx, sy, width, height) => state.client.groundAt(sx, sy, width, height),
    projection: () => state.client.viewer.projection(),
    getSettings: networkHost.getSettings,
    getName: key => (state.world ? settlementDisplayName(state.world, key, state.settings) : undefined),
    current: () => state.selectedTown || undefined,
    commit: async positions => {
      const world = networkHost.getWorld();
      if (!world || state.busy) return;
      const move = () => commitTownMoves(world, state.settings, positions, { apply: actions.applyDirectMapEdit, generate: actions.generate, askRoads: askTownMoveRoads });
      // One gesture, one undo: the roads computed again for the move belong to it and keep the earlier edits.
      const history = editHistoryOf(state);
      await (history ? history.edit('Settlement edit', move) : move());
    },
  });
}
