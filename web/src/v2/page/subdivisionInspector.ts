/**
 * The quarter, block and parcel inspector: local overrides of one subdivision (reset of its descendants, regeneration)
 * and the one staged merge: Shift+click, or "Add to selection" then clicks (touch), gathers areas of the same level,
 * from a level target or from Anything once an area is open. The staging lives here only: the project settings change
 * when the merge is confirmed, as one transaction in the shared edit history.
 * Opened from a map click at those inspection levels, from the entity sheet and after the runs that kept it.
 */
import type { PageActions, PageState } from './contract';
import { setHTML, insertHTML, setText, translate, getLanguage, registerMessages } from '../i18n';
import { organizeInspector } from '../advancedPanel';
import { nativeCityRecords } from '../nativeProducts';
import type { UrbanBuilding } from '../../gen/types';
import { validateSettings } from '../project';
import type { QuarterOverride, BlockOverride, ParcelOverride } from '../../../../rust/bridge/urbanConfig';
import { garrisonWarning, polygonArea } from '../urbanEditOptions';
import type { LotShape } from '../parcelMerge';
import type { V2Settings } from '../contracts';
import { blockEditKey } from '../../../../rust/bridge/urbanBlockEdits';
import { quarterEditKey } from '../../../../rust/bridge/urbanQuarterEdits';
import { editableContours, settingsForContourEdit } from '../contourEdits';
import { pointInRing } from '../../gen/geo/poly';
import { townUrban } from '../edits';
import { featureDisplayName } from '../mapPresentation';
import { entityNameEntry } from '../entityFacts';
import { mountUrbanControls } from '../urbanControls';
import { mountSubdivisionActions, mountDeletedSubdivisions, mountGroupEditor, pickMapRegion, rerolledArea } from '../localUrbanEditor';
import { affectedFootprint, applyGroupPatch, areasInRegion, deleteAreas, deletedAreas, groupEligibility, groupExclusion, groupValues, NUMERIC_FIELDS, parseGroupInput, pendingFields, restoreArea, ringCentroid, type GroupPatch } from '../subdivisionGroup';
import { screenToWorld } from '../../render/view';
import { extendSelection, mergeSubdivisions, planMerge, quarterDrawing, rerollSubdivisionBuildings, resetSubdivisionChildren, runSettingsTransaction, type AreaSelection, type SelectedArea } from '../subdivisionEdits';
import { $, esc } from './dom';
import { areaRings, besideWater, quarterNear } from '../areaUse';
import { mountAreaUse, shapeToolsOf } from './shapeTools';
import { mountCultureScopeActions } from '../cultureScopeActions';
import { mountPaletteSection, paletteTarget } from './paletteSection';
import { mergeQuarters, planQuarterMerge, quarterMergeOf, renameQuarterMerge, syncQuarterMerge, unmergeQuarters, QUARTER_CHOICE_FIELDS, type QuarterCandidate, type QuarterChoiceField } from '../quarterMerge';

registerMessages({
  '{n} areas selected': { en: '{n} areas selected', fr: '{n} zones sélectionnées' },
  Merge: { en: 'Merge', fr: 'Fusionner' },
  'Merge {n}': { en: 'Merge {n}', fr: 'Fusionner {n}' },
  Cancel: { en: 'Cancel', fr: 'Annuler' },
  'Add to selection': { en: 'Add to selection', fr: 'Ajouter à la sélection' },
  'Clear selection': { en: 'Clear selection', fr: 'Effacer la sélection' },
  'Remove from selection': { en: 'Remove from selection', fr: 'Retirer de la sélection' },
  kept: { en: 'kept', fr: 'conservée' },
  absorbed: { en: 'absorbed', fr: 'absorbée' },
  'not touching': { en: 'not touching', fr: 'sans contact' },
  'Result: one area of {area} m², {b} building(s) rebuilt. Nothing changes until you confirm.': {
    en: 'Result: one area of {area} m², {b} building(s) rebuilt. Nothing changes until you confirm.',
    fr: 'Résultat : une zone de {area} m², {b} bâtiment(s) reconstruit(s). Rien ne change avant validation.',
  },
  'Shift+click adds or removes an area of the same level. Merge joins contiguous areas into the first one.': {
    en: 'Shift+click adds or removes an area of the same level. Merge joins contiguous areas into the first one.',
    fr: 'Maj+clic ajoute ou retire une zone du même niveau. Fusionner réunit les zones contiguës dans la première.',
  },
  'Click areas of the same level on the map to add or remove them.': { en: 'Click areas of the same level on the map to add or remove them.', fr: 'Cliquez des zones du même niveau sur la carte pour les ajouter ou les retirer.' },
  'Shift+click at least two areas to merge them.': { en: 'Shift+click at least two areas to merge them.', fr: 'Sélectionnez au moins deux zones avec Maj+clic pour les fusionner.' },
  'Pick parcels of the same block: a street separates these lots.': { en: 'Pick parcels of the same block: a street separates these lots.', fr: 'Choisissez des parcelles du même îlot : une rue sépare ces lots.' },
  'This area cannot be edited locally.': { en: 'This area cannot be edited locally.', fr: 'Cette zone ne peut pas être modifiée localement.' },
  'Merged {n} areas into one.': { en: 'Merged {n} areas into one.', fr: '{n} zones fusionnées en une seule.' },
  'The merge was refused or interrupted. Nothing was changed.': { en: 'The merge was refused or interrupted. Nothing was changed.', fr: 'La fusion a été refusée ou interrompue. Rien n’a été modifié.' },
  'There is no house here: first choose housing or crafts for this ground.': { en: 'There is no house here: first choose housing or crafts for this ground.', fr: 'Il n’y a pas de maison ici : choisissez d’abord habitat ou artisanat pour ce terrain.' },
  'The regeneration failed. The previous settings are restored.': { en: 'The regeneration failed. The previous settings are restored.', fr: 'La régénération a échoué. Les réglages précédents sont rétablis.' },
  'Quarters cannot be merged. Merge their blocks or parcels instead.': { en: 'Quarters cannot be merged. Merge their blocks or parcels instead.', fr: 'Les quartiers ne peuvent pas être fusionnés. Fusionnez plutôt leurs îlots ou leurs parcelles.' },
  'Pick blocks of the same quarter.': { en: 'Pick blocks of the same quarter.', fr: 'Choisissez des îlots du même quartier.' },
  'A part of a split block cannot be merged.': { en: 'A part of a split block cannot be merged.', fr: 'Une partie d’îlot découpé ne peut pas être fusionnée.' },
  'These areas do not touch: select areas that share a side.': { en: 'These areas do not touch: select areas that share a side.', fr: 'Ces zones ne se touchent pas : sélectionnez des zones qui partagent un côté.' },
  'Then click areas of the same level on the map (or Shift+click them) to merge them.': { en: 'Then click areas of the same level on the map (or Shift+click them) to merge them.', fr: 'Cliquez ensuite des zones du même niveau sur la carte (ou Maj+clic) pour les fusionner.' },
  'Pick an area of the same town and level.': { en: 'Pick an area of the same town and level.', fr: 'Choisissez une zone de la même ville et du même niveau.' },
  Rectangle: { en: 'Rectangle', fr: 'Rectangle' },
  Lasso: { en: 'Lasso', fr: 'Lasso' },
  'Select areas of this level in a rectangle': { en: 'Select areas of this level in a rectangle', fr: 'Sélectionner les zones de ce niveau dans un rectangle' },
  'Select areas of this level with a lasso': { en: 'Select areas of this level with a lasso', fr: 'Sélectionner les zones de ce niveau au lasso' },
  'Drag on the map to draw the region. Esc cancels.': { en: 'Drag on the map to draw the region. Esc cancels.', fr: 'Glissez sur la carte pour tracer la région. Échap annule.' },
  'No area of this level in the region.': { en: 'No area of this level in the region.', fr: 'Aucune zone de ce niveau dans la région.' },
  'Affected: {a} area(s), {m} m², {l} lot(s), {b} building(s).': { en: 'Affected: {a} area(s), {m} m², {l} lot(s), {b} building(s).', fr: 'Concerné : {a} zone(s), {m} m², {l} lot(s), {b} bâtiment(s).' },
  'Pending: {f}. Redraw to apply them, or discard them.': { en: 'Pending: {f}. Redraw to apply them, or discard them.', fr: 'En attente : {f}. Redessinez pour les appliquer, ou abandonnez-les.' },
  'Discard pending': { en: 'Discard pending', fr: 'Abandonner les changements' },
  'Pending changes discarded.': { en: 'Pending changes discarded.', fr: 'Changements en attente abandonnés.' },
  'Delete area': { en: 'Delete area', fr: 'Supprimer la zone' },
  'Delete {n}': { en: 'Delete {n}', fr: 'Supprimer {n}' },
  'Other houses ({n})': { en: 'Other houses ({n})', fr: 'Autres maisons ({n})' },
  'Other houses on the same plan; streets, blocks and lots stay.': { en: 'Other houses on the same plan; streets, blocks and lots stay.', fr: 'D’autres maisons sur le même plan ; rues, îlots et lots restent.' },
  'Deleted areas can be restored from this inspector.': { en: 'Deleted areas can be restored from this inspector.', fr: 'Les zones supprimées peuvent être restaurées depuis cet inspecteur.' },
  'Deleted area: restore it first.': { en: 'Deleted area: restore it first.', fr: 'Zone supprimée : restaurez-la d’abord.' },
  'A part of a split area keeps the settings of its source.': { en: 'A part of a split area keeps the settings of its source.', fr: 'Une partie de zone découpée garde les réglages de sa source.' },
  'Outside the type filter.': { en: 'Outside the type filter.', fr: 'Hors du filtre de type.' },
  'Nothing to apply: no eligible area or no changed value.': { en: 'Nothing to apply: no eligible area or no changed value.', fr: 'Rien à appliquer : aucune zone éligible ou aucune valeur changée.' },
  'Updated {n} areas; their other properties are unchanged.': { en: 'Updated {n} areas; their other properties are unchanged.', fr: '{n} zones modifiées ; leurs autres propriétés sont inchangées.' },
  'Shift+click or Add to selection gathers adjacent quarters into one merged quarter.': {
    en: 'Shift+click or Add to selection gathers adjacent quarters into one merged quarter.',
    fr: 'Maj+clic ou « Ajouter à la sélection » réunit des quartiers voisins en un seul quartier fusionné.',
  },
  'A part of a split quarter cannot be merged.': { en: 'A part of a split quarter cannot be merged.', fr: 'Une partie de quartier découpé ne peut pas être fusionnée.' },
  'These quarters do not touch: select quarters that share a boundary or a street.': {
    en: 'These quarters do not touch: select quarters that share a boundary or a street.',
    fr: 'Ces quartiers ne se touchent pas : sélectionnez des quartiers qui partagent une limite ou une rue.',
  },
  'Name of the merged quarter': { en: 'Name of the merged quarter', fr: 'Nom du quartier fusionné' },
  'Function to keep': { en: 'Function to keep', fr: 'Fonction à conserver' },
  'Tissue to keep': { en: 'Tissue to keep', fr: 'Trame à conserver' },
  'Culture to keep': { en: 'Culture to keep', fr: 'Culture à conserver' },
  'Blocks, lots and buildings': { en: 'Blocks, lots and buildings', fr: 'Îlots, lots et bâtiments' },
  'Keep their own edits': { en: 'Keep their own edits', fr: 'Garder leurs propres retouches' },
  'Inherit the merged quarter': { en: 'Inherit the merged quarter', fr: 'Hériter du quartier fusionné' },
  'Boundary: the quarters keep their outlines and the streets between them. The engine does not dissolve a quarter into its neighbour.': {
    en: 'Boundary: the quarters keep their outlines and the streets between them. The engine does not dissolve a quarter into its neighbour.',
    fr: 'Limite : les quartiers gardent leurs contours et les rues qui les séparent. Le moteur ne dissout pas un quartier dans son voisin.',
  },
  'Result: one quarter of {n} parts, {area} m², {b} building(s) rebuilt. Nothing changes until you confirm.': {
    en: 'Result: one quarter of {n} parts, {area} m², {b} building(s) rebuilt. Nothing changes until you confirm.',
    fr: 'Résultat : un quartier en {n} parties, {area} m², {b} bâtiment(s) reconstruit(s). Rien ne change avant validation.',
  },
  'Merged {n} quarters into one.': { en: 'Merged {n} quarters into one.', fr: '{n} quartiers fusionnés en un seul.' },
  'Merged quarter: {name} ({n} parts). Its settings apply to every part.': { en: 'Merged quarter: {name} ({n} parts). Its settings apply to every part.', fr: 'Quartier fusionné : {name} ({n} parties). Ses réglages s’appliquent à chaque partie.' },
  Rename: { en: 'Rename', fr: 'Renommer' },
  Unmerge: { en: 'Unmerge', fr: 'Défusionner' },
  'Split the merged quarter back into its quarters with their former settings.': { en: 'Split the merged quarter back into its quarters with their former settings.', fr: 'Redécouper le quartier fusionné en ses quartiers, avec leurs réglages d’avant.' },
  'Quarters unmerged.': { en: 'Quarters unmerged.', fr: 'Quartiers défusionnés.' },
  'Merged quarter renamed.': { en: 'Merged quarter renamed.', fr: 'Quartier fusionné renommé.' },
  '(generated)': { en: '(generated)', fr: '(généré)' },
});

export function createSubdivisionInspector(state: PageState, actions: PageActions) {
  /** The areas selected together; the single selection is a one-item list (Shift+click extends it). The world it was
   * picked in: a new world (any run) makes its indexes and outlines stale, so the staging starts again. */
  let selection: AreaSelection | undefined, selectionWorld: unknown;
  /** "Add to selection" is on: each map click on an area of the selection's level adds or removes it (touch, no Shift). */
  let picking = false;
  /** The dice of the area the inspector shows, for `rerollSubdivision`. */
  let rerollOpen: (() => void) | undefined;
  const kindLabel = (kind: 'quarter' | 'block' | 'parcel') => translate(kind === 'quarter' ? 'Quarter' : kind === 'block' ? 'Block' : 'Parcel');
  /** Lots and building requests of some blocks (or lots) of a town: the children a merge or a reroll resets. */
  function childrenOf(key: string, kind: 'quarter' | 'block' | 'parcel', indexes: number[]) {
    const urban = state.world && townUrban(state.world, key),
      native = state.world && nativeCityRecords(state.world)?.[key],
      layout = native?.layouts[0];
    const blocks = new Set(kind === 'quarter' ? (layout?.blocks.flatMap((b, i) => (indexes.includes(b.quarter) ? [i] : [])) ?? []) : kind === 'block' ? indexes : []);
    const parcels = new Set((urban?.parcels ?? []).flatMap((parcel, i) => (parcel.nativeId && (kind === 'parcel' ? indexes.includes(i) : blocks.has(parcel.block)) ? [parcel.nativeId] : [])));
    const requests = [
      ...new Set(
        [
          ...(native?.sites ?? []).filter(site => parcels.has(site.parcel_id)).map(site => site.id),
          ...(urban?.buildings ?? []).filter(building => parcels.has((building as UrbanBuilding & { nativeParcelId?: string }).nativeParcelId ?? '')).map(building => (building as UrbanBuilding & { nativeRequestId?: string }).nativeRequestId),
        ].filter((id): id is string => !!id),
      ),
    ];
    const savedBlocks = state.settings.urban?.local?.[key]?.parcels?.overrides?.blocks;
    return { blocks: layout ? [...blocks].flatMap(i => blockEditKey(layout, i, savedBlocks) ?? []) : [], parcels: [...parcels], requests };
  }
  /** A local run of the town's buildings stage with an edited copy of the settings (the other towns and stages are
   * kept), as one transaction: a refused, cancelled or failed run puts the previous settings back. */
  async function runLocal(key: string, next: V2Settings, failure = 'The regeneration failed. The previous settings are restored.'): Promise<boolean> {
    let ok = false,
      thrown = false;
    try {
      validateSettings(next);
      const host = {
        get: () => state.settings,
        set: (settings: V2Settings) => {
          state.settings = settings;
          actions.touchRecipe();
        },
      };
      ok = await runSettingsTransaction(host, next, () => actions.generate('town', key, 'buildings', undefined, undefined, undefined, false, true));
    } catch (e) {
      thrown = true;
      actions.toast(String(e), true);
    }
    if (!ok) {
      state.inspectorForms.forEach(form => form.sync());
      // The run has said why it stopped; one the user cancelled needs no word.
      if (!thrown && !state.cancelled && !state.lastRunError) actions.toast(failure, true);
    }
    return ok;
  }
  /** `runLocal` for an edit of the open area: a failure says the previous settings are back. */
  function runEdit(key: string, next: V2Settings): void {
    if (state.busy) {
      actions.toast('Wait for the current generation to finish.', true);
      return;
    }
    setPicking(false);
    void runLocal(key, next);
  }
  /** Turns "Add to selection" on or off: while on, the map click (toolbar) feeds `state.parcelMerge`. */
  function setPicking(on: boolean): void {
    picking = on && !!selection;
    const current = selection;
    state.parcelMerge =
      picking && current
        ? {
            key: current.key,
            id: current.items[0]?.id ?? '',
            add: p => {
              if (!state.busy && !inspectSubdivision(current.kind, p, current.key, undefined, true)) actions.toast('Pick an area of the same town and level.', true);
            },
          }
        : undefined;
    for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>('#selection-add'))) button.setAttribute('aria-pressed', String(picking));
  }
  const ringsOf = (shape: LotShape) => [shape.outer, ...(shape.holes ?? [])];
  /** Every editable area of one level of a town, in layer order (deterministic), with its edit id. */
  function areasOfLevel(key: string, kind: 'quarter' | 'block' | 'parcel'): SelectedArea[] {
    const urban = state.world && townUrban(state.world, key),
      native = state.world && nativeCityRecords(state.world)?.[key],
      layout = native?.layouts[0],
      savedBlocks = state.settings.urban?.local?.[key]?.parcels?.overrides?.blocks;
    if (!urban) return [];
    const at = (shape: LotShape) => ringCentroid(shape.outer);
    const out: SelectedArea[] = [];
    if (kind === 'quarter')
      urban.quarters.forEach((q, index) => {
        const shape = q.poly as unknown as LotShape;
        if (q.nativeId && shape.outer?.length) out.push({ id: q.nativeId, index, shape, parent: 0, point: at(shape) });
      });
    else if (kind === 'block')
      urban.blocks.forEach((ring, index) => {
        const block = layout?.blocks[index],
          id = layout ? blockEditKey(layout, index, savedBlocks) : undefined;
        if (!id || block?.kind === 'deleted') return;
        const shape = block?.shape ?? { outer: ring, holes: [] };
        out.push({ id, index, shape, parent: block?.quarter ?? -1, point: at(shape) });
      });
    else
      urban.parcels.forEach((parcel, index) => {
        if (!parcel.nativeId) return;
        const shape = native?.partitions?.[0]?.parcels[index]?.shape ?? { outer: parcel.poly, holes: [] };
        out.push({ id: parcel.nativeId, index, shape, parent: parcel.block, point: at(shape) });
      });
    return out;
  }
  /** The type of an area for the group filter: its own role, else the engine's (lots), else "inherited". */
  function typeOf(key: string, kind: 'quarter' | 'block' | 'parcel', id: string): string {
    const own = (kind === 'quarter' ? state.settings.urban?.local?.[key]?.layout?.overrides?.quarters : kind === 'block' ? state.settings.urban?.local?.[key]?.parcels?.overrides?.blocks : state.settings.urban?.local?.[key]?.parcels?.overrides?.parcels)?.[id] as
      { role?: string } | undefined;
    if (own?.role) return own.role;
    if (kind === 'parcel') {
      const native = state.world && nativeCityRecords(state.world)?.[key];
      const role = native?.programmePartitions?.[0]?.programme?.allocations.find(a => a.parcelId === id)?.role;
      if (role) return role;
    }
    return 'inherited';
  }
  /** "Affected: …" under an edit: the ground of the areas, the lots and the buildings an apply rebuilds. */
  function footprintText(shapes: LotShape[], children: { parcels: readonly string[]; requests: readonly string[] }): string {
    const f = affectedFootprint(shapes, children.parcels.length, children.requests.length);
    return translate('Affected: {a} area(s), {m} m², {l} lot(s), {b} building(s).')
      .replace('{a}', String(f.areas))
      .replace('{m}', String(Math.round(f.area)))
      .replace('{l}', String(f.lots))
      .replace('{b}', String(f.buildings));
  }
  /** Rectangle or lasso: the areas of the level inside the region join the selection after the ones already picked
   * (the kept area stays first); the merge, group edit and delete then act on them. */
  async function pickRegion(key: string, kind: 'quarter' | 'block' | 'parcel', mode: 'rectangle' | 'lasso'): Promise<void> {
    if (state.busy) {
      actions.toast('Wait for the current generation to finish.', true);
      return;
    }
    const map = $('#map'),
      world = state.world;
    setPicking(false);
    actions.toast('Drag on the map to draw the region. Esc cancels.');
    const ring = await pickMapRegion(
      map,
      (x, y) => {
        const r = map.getBoundingClientRect(),
          [wx, wy] = screenToWorld(state.client.viewer.getView(), r.width, r.height, x - r.left, y - r.top);
        return { x: wx, y: wy };
      },
      mode,
    );
    // A run or another map since the region started: its areas no longer hold.
    if (!ring || state.world !== world) return;
    const found = areasInRegion(areasOfLevel(key, kind), ring);
    if (!found.length) {
      actions.toast('No area of this level in the region.', true);
      return;
    }
    const base = selection?.key === key && selection.kind === kind && selectionWorld === world ? selection.items : [];
    const items = [...base, ...found.filter(a => !base.some(b => b.id === a.id))];
    selection = { key, kind, items };
    selectionWorld = world;
    if (items.length > 1) showSelection(selection);
    else inspectSubdivision(kind, items[0].point, key, items[0].id);
  }
  /** Rectangle and Lasso buttons for a level. */
  function regionButtons(host: HTMLElement, key: string, kind: 'quarter' | 'block' | 'parcel'): void {
    for (const [mode, text, title] of [
      ['rectangle', 'Rectangle', 'Select areas of this level in a rectangle'],
      ['lasso', 'Lasso', 'Select areas of this level with a lasso'],
    ] as const) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'quiet small';
      b.dataset.regionSelect = mode;
      setText(b, text);
      b.title = translate(title);
      b.onclick = () => void pickRegion(key, kind, mode);
      host.append(b);
    }
  }
  /** The tools of a multi-selection beyond the merge: affected footprint, Other houses for all, Delete, the group form
   * with mixed values and a type filter, rectangle and lasso. Each apply edits a copy committed by one local run. */
  function appendGroupTools(current: AreaSelection): void {
    const root = document.querySelector<HTMLElement>('#building-inspector .area-selection');
    if (!root) return;
    const ids = current.items.map(item => item.id);
    const all = childrenOf(
      current.key,
      current.kind,
      current.items.map(item => item.index),
    );
    const info = document.createElement('p');
    info.className = 'hint';
    info.dataset.affectedFootprint = '';
    info.textContent = footprintText(
      current.items.map(item => item.shape),
      all,
    );
    const tools = document.createElement('div');
    tools.className = 'v2-edit-actions';
    tools.id = 'selection-group-actions';
    const houses = document.createElement('button');
    houses.type = 'button';
    houses.className = 'small subdivision-reroll-houses';
    houses.textContent = translate('Other houses ({n})').replace('{n}', String(all.requests.length));
    houses.title = translate('Other houses on the same plan; streets, blocks and lots stay.');
    houses.disabled = !all.requests.length;
    houses.onclick = () => {
      if (state.busy) return actions.toast('Wait for the current generation to finish.', true);
      const next = structuredClone(state.settings);
      rerollSubdivisionBuildings(next, current.key, all);
      runEdit(current.key, next);
    };
    const deletable = ids.filter(id => !groupExclusion(state.settings, current.key, current.kind, id));
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'quiet small';
    remove.dataset.selectionDelete = '';
    remove.textContent = translate('Delete {n}').replace('{n}', String(deletable.length));
    remove.title = translate('Deleted areas can be restored from this inspector.');
    remove.disabled = !deletable.length;
    remove.onclick = () => {
      if (state.busy) return actions.toast('Wait for the current generation to finish.', true);
      const next = structuredClone(state.settings);
      if (!deleteAreas(next, current.key, current.kind, deletable).length) return;
      resetSubdivisionChildren(next, current.key, current.kind, all);
      runEdit(current.key, next);
    };
    tools.append(houses, remove);
    regionButtons(tools, current.key, current.kind);
    root.append(info, tools);
    const types = [...new Set(ids.map(id => typeOf(current.key, current.kind, id)))].sort();
    const filterOf = (value: string) => (value ? (id: string) => typeOf(current.key, current.kind, id) === value : undefined);
    const patchOf = (pending: Record<string, string>): GroupPatch => {
      const patch: GroupPatch = {};
      for (const [field, raw] of Object.entries(pending)) {
        const value = parseGroupInput(field, raw);
        if (value !== undefined) patch[field] = value;
      }
      return patch;
    };
    mountGroupEditor(root, {
      french: getLanguage() === 'fr',
      fields: groupValues(state.settings, current.key, current.kind, ids).map(v => ({ ...v, numeric: NUMERIC_FIELDS.has(v.field) })),
      filters: types.map(t => ({ value: t, label: t })),
      describe: (filter, pending) => {
        const e = groupEligibility(state.settings, current.key, current.kind, ids, filterOf(filter));
        let fields: string[] = [];
        try {
          fields = Object.keys(patchOf(pending));
        } catch {}
        return { eligible: e.eligible.length, excluded: e.excluded.map(x => ({ id: x.id, reason: translate(x.reason) })), pending: fields };
      },
      apply: (filter, pending) => {
        if (state.busy) return actions.toast('Wait for the current generation to finish.', true);
        try {
          const next = structuredClone(state.settings);
          const written = applyGroupPatch(next, current.key, current.kind, ids, patchOf(pending), filterOf(filter));
          if (!written.length) return actions.toast('Nothing to apply: no eligible area or no changed value.', true);
          setPicking(false);
          void runLocal(current.key, next).then(ok => ok && actions.toast(translate('Updated {n} areas; their other properties are unchanged.').replace('{n}', String(written.length))));
        } catch (e) {
          actions.toast(String(e), true);
        }
      },
    });
  }
  /** The tools of one open area beyond regenerate: affected footprint, pending fields of its Edit tab (with Discard,
   * which drops the tab's draft), Delete, restore of the deleted areas of its level, and rectangle / lasso to start a
   * group from it. */
  function appendAreaTools(key: string, kind: 'quarter' | 'block' | 'parcel', id: string, shape: LotShape, children: ReturnType<typeof childrenOf>, read: () => Record<string, unknown> | undefined, dropDraft: () => void): { changed(): void } {
    const opened = structuredClone(read());
    const root = $('#building-inspector');
    const info = document.createElement('p');
    info.className = 'hint';
    info.dataset.affectedFootprint = '';
    info.textContent = footprintText([shape], children);
    const pending = document.createElement('p');
    pending.className = 'hint warning';
    pending.dataset.pendingFields = '';
    pending.hidden = true;
    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'quiet small';
    discard.dataset.discardPending = '';
    setText(discard, 'Discard pending');
    discard.hidden = true;
    const changed = () => {
      const fields = pendingFields(opened, read());
      pending.hidden = discard.hidden = !fields.length;
      pending.textContent = fields.length ? translate('Pending: {f}. Redraw to apply them, or discard them.').replace('{f}', fields.join(', ')) : '';
    };
    discard.onclick = () => {
      // The project was never written: the draft starts again from it.
      dropDraft();
      state.inspectorForms.forEach(form => form.sync());
      changed();
      actions.toast('Pending changes discarded.');
    };
    const tools = document.createElement('div');
    tools.className = 'v2-edit-actions';
    tools.id = 'subdivision-area-tools';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'quiet small';
    remove.dataset.subdivisionDelete = '';
    setText(remove, 'Delete area');
    remove.title = translate('Deleted areas can be restored from this inspector.');
    const excluded = groupExclusion(state.settings, key, kind, id);
    remove.disabled = !!excluded && !id.includes('/');
    remove.onclick = () => {
      if (state.busy) return actions.toast('Wait for the current generation to finish.', true);
      // A split piece goes through the outline edit, which deletes the piece and keeps its siblings.
      const chosen = id.includes('/') && kind !== 'parcel' && state.world ? editableContours(state.world, kind, state.settings).find(t => t.town === key && t.id === id) : undefined;
      let next: V2Settings;
      if (chosen) next = settingsForContourEdit(state.settings, { target: chosen });
      else {
        next = structuredClone(state.settings);
        if (!deleteAreas(next, key, kind, [id]).length) return;
      }
      resetSubdivisionChildren(next, key, kind, children);
      runEdit(key, next);
    };
    tools.append(remove, discard);
    regionButtons(tools, key, kind);
    root.append(info, pending, tools);
    mountDeletedSubdivisions(
      root,
      getLanguage() === 'fr',
      deletedAreas(state.settings, key).filter(entry => entry.kind === kind),
      (k, deletedId, part) => {
        if (state.busy) return actions.toast('Wait for the current generation to finish.', true);
        const next = structuredClone(state.settings);
        if (restoreArea(next, key, { kind: k, id: deletedId, part })) runEdit(key, next);
      },
    );
    changed();
    return { changed };
  }
  /** Confirms the staged merge: the settings change only now, on a copy committed by the run (rolled back if it fails). */
  async function confirmMerge(current: AreaSelection, children: ReturnType<typeof childrenOf>): Promise<void> {
    if (state.busy) {
      actions.toast('Wait for the current generation to finish.', true);
      return;
    }
    const [first] = current.items;
    const native = state.world && nativeCityRecords(state.world)?.[current.key];
    const role = current.kind === 'parcel' ? native?.programmePartitions?.[0]?.programme?.allocations.find(a => a.parcelId === first.id)?.role : undefined;
    const before = state.settings,
      next = structuredClone(before);
    const outline = mergeSubdivisions(next, current, children, role);
    if (!outline) {
      actions.toast(planMerge(before, current).refusal ?? 'These areas do not touch: select areas that share a side.', true);
      return;
    }
    const world = state.world;
    setPicking(false);
    selection = { ...current, items: [first] };
    state.selectionOutline.set(ringsOf(outline));
    for (const id of ['#selection-merge', '#selection-add', '#selection-clear']) {
      const button = document.querySelector<HTMLButtonElement>(id);
      if (button) button.disabled = true;
    }
    const ok = await runLocal(current.key, next, 'The merge was refused or interrupted. Nothing was changed.');
    if (!ok) {
      // The same world is still shown: the staging comes back as it was.
      if (state.world === world) {
        selection = current;
        selectionWorld = world;
        showSelection(current);
      }
      return;
    }
    actions.toast(translate('Merged {n} areas into one.').replace('{n}', String(current.items.length)));
  }
  /** Display name of quarter `index` of a town: its toponym, else "Quarter n". */
  function quarterName(key: string, index: number, shape: LotShape, point: { x: number; y: number }): string {
    const entry = state.world && entityNameEntry(state.world, { kind: 'quarter', town: key, index, point, rings: ringsOf(shape) });
    return (entry && state.world && featureDisplayName(state.world, entry.id, state.settings)) || `${translate('Quarter')} ${index + 1}`;
  }
  /** A selected quarter with its effective values: its saved override over the generated district and phase. */
  function quarterCandidate(key: string, item: SelectedArea): QuarterCandidate {
    const layout = state.world && nativeCityRecords(state.world)?.[key]?.layouts[0];
    const quarter = layout?.quarters[item.index];
    const district = layout?.structure?.districts?.find(d => d.quarters.includes(item.index));
    const own = state.settings.urban?.local?.[key]?.layout?.overrides?.quarters?.[item.id];
    const generated = { role: district?.role, tissue: district?.tissue, wealth: district?.wealth, culture: layout?.phases?.[quarter?.phase ?? 0]?.culture ?? layout?.culture, zone: quarter?.zone };
    const values = Object.fromEntries(Object.entries({ ...generated, ...own }).filter(([field, v]) => v !== undefined && field !== 'shape' && field !== 'parts' && field !== 'deleted' && field !== 'deletedParts' && field !== 'salt'));
    return { id: item.id, shape: item.shape, name: quarterName(key, item.index, item.shape, item.point), values };
  }
  /** Outline rings of every member of a merged quarter (current world). */
  function memberRings(key: string, members: readonly string[]) {
    const urban = state.world && townUrban(state.world, key);
    return (urban?.quarters ?? []).flatMap(q => (q.nativeId && members.includes(q.nativeId) ? ringsOf(q.poly) : []));
  }
  /** Confirms a staged quarter merge with the strategy read from the panel, as one transaction. */
  async function confirmQuarterMerge(current: AreaSelection, candidates: QuarterCandidate[], strategy: Parameters<typeof mergeQuarters>[3], children: ReturnType<typeof childrenOf>): Promise<void> {
    if (state.busy) {
      actions.toast('Wait for the current generation to finish.', true);
      return;
    }
    const next = structuredClone(state.settings);
    const record = mergeQuarters(next, current.key, candidates, strategy, children);
    if (!record) {
      actions.toast(planQuarterMerge(state.settings, current.key, candidates).refusal ?? 'The merge was refused or interrupted. Nothing was changed.', true);
      return;
    }
    const world = state.world;
    setPicking(false);
    for (const id of ['#selection-merge', '#selection-add', '#selection-clear']) {
      const button = document.querySelector<HTMLButtonElement>(id);
      if (button) button.disabled = true;
    }
    const ok = await runLocal(current.key, next, 'The merge was refused or interrupted. Nothing was changed.');
    if (!ok) {
      if (state.world === world) {
        selection = current;
        selectionWorld = world;
        showSelection(current);
      }
      return;
    }
    actions.toast(translate('Merged {n} quarters into one.').replace('{n}', String(record.members.length)));
    const [first] = current.items;
    inspectSubdivision('quarter', first.point, current.key, first.id);
  }
  /** The staged merge of adjacent quarters: members, name, a choice for each conflicting function, tissue or culture,
   * the descendants' strategy and the kept boundary. Writes nothing until Merge. */
  function showQuarterSelection(current: AreaSelection): void {
    const [first] = current.items;
    actions.openInspector(current.key, current.kind);
    state.selectedSubdivision = { key: current.key, kind: current.kind, id: first.id, point: first.point };
    const candidates = current.items.map(item => quarterCandidate(current.key, item));
    const plan = planQuarterMerge(state.settings, current.key, candidates),
      detached = new Set(plan.detached);
    const children = childrenOf(
      current.key,
      'quarter',
      current.items.map(item => item.index),
    );
    const count = current.items.length;
    state.selectionOutline.set(
      current.items.flatMap(item => ringsOf(item.shape)),
      `${count} → 1`,
    );
    const area = current.items.reduce((sum, item) => sum + polygonArea(item.shape), 0);
    const preview = plan.refusal
      ? ''
      : translate('Result: one quarter of {n} parts, {area} m², {b} building(s) rebuilt. Nothing changes until you confirm.')
          .replace('{n}', String(count))
          .replace('{area}', String(Math.round(area)))
          .replace('{b}', String(children.requests.length));
    const labels: Record<QuarterChoiceField, string> = { role: 'Function to keep', tissue: 'Tissue to keep', culture: 'Culture to keep' };
    const choices = QUARTER_CHOICE_FIELDS.flatMap(field => {
      const values = plan.conflicts[field];
      return values ? [`<label class="quarter-merge-choice">${esc(translate(labels[field]))} <select data-quarter-merge-choice="${field}">${values.map(v => `<option value="${esc(v)}" data-l10n-keep>${esc(v)}</option>`).join('')}</select></label>`] : [];
    }).join('');
    const hint = picking ? 'Click areas of the same level on the map to add or remove them.' : 'Shift+click or Add to selection gathers adjacent quarters into one merged quarter.';
    const role = (item: SelectedArea, i: number) => translate(i === 0 ? 'kept' : detached.has(item.id) ? 'not touching' : 'absorbed');
    setHTML(
      $('#building-inspector'),
      `<div class="edit-building area-selection quarter-merge" data-subdivision-kind="quarter" data-subdivision-key="${esc(current.key)}" data-selection-count="${count}"><h3>${esc(translate('{n} areas selected').replace('{n}', String(count)))}</h3><ol class="selection-list">${current.items
        .map(
          (item, i) =>
            `<li data-selection-item="${esc(item.id)}" data-selection-role="${i === 0 ? 'kept' : detached.has(item.id) ? 'detached' : 'absorbed'}"${detached.has(item.id) ? ' class="warning"' : ''}><span data-l10n-keep>${esc(candidates[i].name)}</span> <small class="hint">${esc(role(item, i))}</small><button type="button" class="quiet small" data-selection-remove="${esc(item.id)}" aria-label="${esc(translate('Remove from selection'))}">×</button></li>`,
        )
        .join('')}</ol>${
        plan.refusal
          ? ''
          : `<div class="quarter-merge-strategy"><label>${esc(translate('Name of the merged quarter'))} <input id="quarter-merge-name" type="text" maxlength="80" value="${esc(candidates[0].name)}" list="quarter-merge-names"></label><datalist id="quarter-merge-names">${candidates.map(c => `<option value="${esc(c.name)}"></option>`).join('')}</datalist>${choices}<label>${esc(translate('Blocks, lots and buildings'))} <select id="quarter-merge-descendants"><option value="keep">${esc(translate('Keep their own edits'))}</option><option value="inherit">${esc(translate('Inherit the merged quarter'))}</option></select></label><p class="hint">${esc(translate('Boundary: the quarters keep their outlines and the streets between them. The engine does not dissolve a quarter into its neighbour.'))}</p></div>`
      }<div id="subdivision-actions" class="v2-edit-actions"><button id="selection-merge" type="button" class="small"${plan.refusal ? ` disabled title="${esc(translate(plan.refusal))}"` : ''}>${esc(translate('Merge {n}').replace('{n}', String(count)))}</button><button id="selection-add" type="button" class="small" aria-pressed="${picking}">${esc(translate('Add to selection'))}</button><button id="selection-clear" type="button" class="quiet small">${esc(translate('Cancel'))}</button></div><p id="selection-preview" class="hint"${preview ? '' : ' hidden'}>${esc(preview)}</p><p id="selection-status" class="hint selection-status${plan.refusal ? ' warning' : ''}" role="status">${esc(translate(plan.refusal ?? hint))}</p></div>`,
    );
    for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-selection-remove]')))
      button.onclick = () => {
        const item = current.items.find(x => x.id === button.dataset.selectionRemove)!;
        inspectSubdivision(current.kind, item.point, current.key, item.id, true);
      };
    $('#selection-add').onclick = () => {
      setPicking(!picking);
      if (!plan.refusal) setText($('#selection-status'), picking ? 'Click areas of the same level on the map to add or remove them.' : 'Shift+click or Add to selection gathers adjacent quarters into one merged quarter.');
    };
    $('#selection-clear').onclick = () => {
      picking = false;
      inspectSubdivision(current.kind, first.point, current.key, first.id);
    };
    $('#selection-merge').onclick = () => {
      const chosen: Partial<Record<QuarterChoiceField, string>> = {};
      for (const select of Array.from(document.querySelectorAll<HTMLSelectElement>('[data-quarter-merge-choice]'))) chosen[select.dataset.quarterMergeChoice as QuarterChoiceField] = select.value;
      const name = document.querySelector<HTMLInputElement>('#quarter-merge-name')?.value ?? candidates[0].name;
      const descendants = document.querySelector<HTMLSelectElement>('#quarter-merge-descendants')?.value === 'inherit' ? 'inherit' : 'keep';
      void confirmQuarterMerge(current, candidates, { name, descendants, choices: chosen }, children);
    };
    setPicking(picking);
    $('#building-inspector').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  /** The merged quarter holding the open quarter: its name (renamable), its parts outlined, and Unmerge. */
  function appendQuarterMergeTools(key: string, id: string): void {
    const record = quarterMergeOf(state.settings, key, id);
    if (!record) return;
    state.selectionOutline.set(memberRings(key, record.members));
    insertHTML(
      $('#subdivision-controls'),
      'beforebegin',
      `<div class="quarter-merge-record" data-quarter-merge="${esc(record.members.join(','))}"><p class="hint" role="status">${esc(translate('Merged quarter: {name} ({n} parts). Its settings apply to every part.').replace('{name}', record.name).replace('{n}', String(record.members.length)))}</p><label>${esc(translate('Name of the merged quarter'))} <input id="quarter-merge-rename" type="text" maxlength="80" value="${esc(record.name)}"></label><div class="v2-edit-actions"><button id="quarter-merge-rename-apply" type="button" class="small">${esc(translate('Rename'))}</button><button id="quarter-unmerge" type="button" class="small" title="${esc(translate('Split the merged quarter back into its quarters with their former settings.'))}">${esc(translate('Unmerge'))}</button></div></div>`,
    );
    $('#quarter-merge-rename-apply').onclick = () => {
      const next = structuredClone(state.settings);
      if (!renameQuarterMerge(next, key, id, ($('#quarter-merge-rename') as HTMLInputElement).value)) return;
      // The name is display data only: no regeneration.
      state.settings = next;
      actions.touchRecipe();
      $('#building-inspector h3').textContent = quarterMergeOf(next, key, id)!.name;
      actions.toast('Merged quarter renamed.');
    };
    $('#quarter-unmerge').onclick = async () => {
      if (state.busy) {
        actions.toast('Wait for the current generation to finish.', true);
        return;
      }
      const next = structuredClone(state.settings);
      if (!unmergeQuarters(next, key, id).length) return;
      setPicking(false);
      if (await runLocal(key, next)) actions.toast('Quarters unmerged.');
    };
  }
  /** The staged merge of several areas: the kept area first, the absorbed ones, the future outline's size and the
   * buildings rebuilt, why it is refused, Merge {n}, Add to selection and Cancel. Writes nothing to the settings. */
  function showSelection(current: AreaSelection): void {
    if (current.kind === 'quarter') return showQuarterSelection(current);
    const [first] = current.items;
    actions.openInspector(current.key, current.kind);
    state.selectedSubdivision = { key: current.key, kind: current.kind, id: first.id, point: first.point };
    const plan = planMerge(state.settings, current),
      detached = new Set(plan.detached);
    const absorbed = current.kind === 'parcel' ? current.items.slice(1) : current.items;
    const children = childrenOf(
      current.key,
      current.kind,
      absorbed.map(item => item.index),
    );
    const count = current.items.length;
    // Every selected area stays outlined; the label counts the merge.
    state.selectionOutline.set(
      current.items.flatMap(item => ringsOf(item.shape)),
      `${count} → 1`,
    );
    const role = (item: SelectedArea, i: number) => translate(i === 0 ? 'kept' : detached.has(item.id) ? 'not touching' : 'absorbed');
    const preview = plan.outline
      ? translate('Result: one area of {area} m², {b} building(s) rebuilt. Nothing changes until you confirm.')
          .replace('{area}', String(Math.round(polygonArea(plan.outline))))
          .replace('{b}', String(children.requests.length))
      : '';
    const hint = picking ? 'Click areas of the same level on the map to add or remove them.' : 'Shift+click adds or removes an area of the same level. Merge joins contiguous areas into the first one.';
    setHTML(
      $('#building-inspector'),
      `<div class="edit-building area-selection" data-subdivision-kind="${current.kind}" data-subdivision-key="${esc(current.key)}" data-selection-count="${count}"><h3>${esc(translate('{n} areas selected').replace('{n}', String(count)))}</h3><ol class="selection-list">${current.items
        .map(
          (item, i) =>
            `<li data-selection-item="${esc(item.id)}" data-selection-role="${i === 0 ? 'kept' : detached.has(item.id) ? 'detached' : 'absorbed'}"${detached.has(item.id) ? ' class="warning"' : ''}><span data-l10n-keep>${esc(kindLabel(current.kind))} ${item.index + 1}</span> <small class="hint">${esc(role(item, i))}</small><button type="button" class="quiet small" data-selection-remove="${esc(item.id)}" aria-label="${esc(translate('Remove from selection'))}">×</button></li>`,
        )
        .join(
          '',
        )}</ol><div id="subdivision-actions" class="v2-edit-actions"><button id="selection-merge" type="button" class="small"${plan.refusal ? ` disabled title="${esc(translate(plan.refusal))}"` : ''}>${esc(translate('Merge {n}').replace('{n}', String(count)))}</button><button id="selection-add" type="button" class="small" aria-pressed="${picking}">${esc(translate('Add to selection'))}</button><button id="selection-clear" type="button" class="quiet small">${esc(translate('Cancel'))}</button></div><p id="selection-preview" class="hint"${preview ? '' : ' hidden'}>${esc(preview)}</p><p id="selection-status" class="hint selection-status${plan.refusal ? ' warning' : ''}" role="status">${esc(translate(plan.refusal ?? hint))}</p></div>`,
    );
    for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-selection-remove]')))
      button.onclick = () => {
        const item = current.items.find(x => x.id === button.dataset.selectionRemove)!;
        inspectSubdivision(current.kind, item.point, current.key, item.id, true);
      };
    $('#selection-add').onclick = () => {
      setPicking(!picking);
      if (!plan.refusal) setText($('#selection-status'), picking ? 'Click areas of the same level on the map to add or remove them.' : 'Shift+click adds or removes an area of the same level. Merge joins contiguous areas into the first one.');
    };
    // Cancel: back to the kept area alone; nothing was written.
    $('#selection-clear').onclick = () => {
      picking = false;
      inspectSubdivision(current.kind, first.point, current.key, first.id);
    };
    $('#selection-merge').onclick = () => void confirmMerge(current, children);
    appendGroupTools(current);
    setPicking(picking);
    $('#building-inspector').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  /** "Add to selection" of a single area is the touch equivalent of Shift+click. */
  function mountMergeActions(kind: 'quarter' | 'block' | 'parcel'): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'selection-add';
    button.className = 'small';
    button.setAttribute('aria-pressed', String(picking));
    setText(button, 'Add to selection');
    if (kind === 'quarter') button.title = translate('Shift+click or Add to selection gathers adjacent quarters into one merged quarter.');
    else button.title = translate('Then click areas of the same level on the map (or Shift+click them) to merge them.');
    button.onclick = () => {
      setPicking(!picking);
      setText($('#selection-status'), picking ? 'Click areas of the same level on the map to add or remove them.' : 'A redraw keeps the seed. The dice draws another plan and other buildings.');
    };
    $('#subdivision-actions').append(button);
  }

  /** Opens the controls of the area at `p` (or `selectedId`); `extend` (Shift+click) adds it to the selection of the same
   * town and level instead, or removes it when already selected. */
  function inspectSubdivision(kind: 'quarter' | 'block' | 'parcel', p: { x: number; y: number }, settlementKey?: string, selectedId?: string, extend = false): boolean {
    if (!state.world) return false;
    state.parcelMerge = undefined;
    // A staging picked in another world (any run since) is stale: its indexes and outlines no longer hold.
    if (selectionWorld !== state.world) selection = undefined;
    // A plain open (map click, entity sheet, run end, Cancel) ends the picking; staging clicks keep it.
    if (!extend) picking = false;
    for (const settlement of state.world.settlements ?? []) {
      if (settlementKey && settlement.key !== settlementKey) continue;
      const urban = townUrban(state.world, settlement.key);
      if (!urban) continue;
      const native = nativeCityRecords(state.world)?.[settlement.key],
        layout = native?.layouts[0],
        savedBlocks = state.settings.urban?.local?.[settlement.key]?.parcels?.overrides?.blocks;
      const items =
        kind === 'quarter'
          ? urban.quarters.map((q, i) => ({ shape: q.poly, id: q.nativeId ?? (layout && quarterEditKey(layout, i)), index: i }))
          : kind === 'block'
            ? urban.blocks.map((ring, i) => ({ shape: layout?.blocks[i]?.shape ?? { outer: ring, holes: [] }, id: layout ? blockEditKey(layout, i, savedBlocks) : undefined, index: i }))
            : urban.parcels.map((parcel, i) => ({ shape: native?.partitions?.[0]?.parcels[i]?.shape ?? { outer: parcel.poly, holes: [] }, id: parcel.nativeId, index: i }));
      const holds = (shape: LotShape) => shape.outer.length >= 3 && pointInRing(shape.outer, p) && !shape.holes?.some(h => pointInRing(h, p));
      let item = items.find(item => (selectedId !== undefined ? item.id === selectedId : holds(item.shape)));
      // An unused quarter keeps no outline of its own: the block under the point stands for it.
      let unbuiltRings: { x: number; y: number }[][] | undefined;
      if (kind === 'quarter' && layout && (!item || item.shape.outer.length < 3)) {
        const under = layout.blocks.findIndex(block => holds(block.shape)),
          index = item?.index ?? layout.blocks[under]?.quarter;
        unbuiltRings = index === undefined ? undefined : areaRings(layout, 'quarter', index);
        item = unbuiltRings?.length && items[index!] ? { ...items[index!], shape: { outer: unbuiltRings[0], holes: [] } } : undefined;
      }
      if (!item && kind === 'quarter' && selectedId === undefined)
        item =
          items[
            quarterNear(
              items.map(q => q.shape),
              p,
            )
          ];
      if (!item) continue;
      const nativeId = item.id;
      const area: SelectedArea | undefined = nativeId ? { id: nativeId, index: item.index, shape: item.shape, parent: kind === 'parcel' ? urban.parcels[item.index].block : kind === 'block' ? (layout?.blocks[item.index]?.quarter ?? -1) : 0, point: p } : undefined;
      const staging = extend && selection?.key === settlement.key && selection.kind === kind;
      if (staging && !area) {
        // An area without an edit id (deleted, or no Rust engine) cannot join: the staging stays as it was.
        actions.toast('This area cannot be edited locally.', true);
        setPicking(picking);
        return true;
      }
      if (staging && area) {
        const next = extendSelection(selection, settlement.key, kind, area);
        if (next.items.length > 1) {
          selection = next;
          showSelection(next);
          return true;
        }
        // Back to one area: its own controls (the picking stays on to add another).
        // The last one left stays held when it is clicked again.
        const [only = area] = next.items,
          keep = picking,
          opened = inspectSubdivision(kind, only.point, settlement.key, only.id);
        if (keep && opened) {
          setPicking(true);
          setText($('#selection-status'), 'Click areas of the same level on the map to add or remove them.');
        }
        return opened;
      }
      picking = false;
      selection = area ? { key: settlement.key, kind, items: [area] } : undefined;
      selectionWorld = state.world;
      actions.openInspector(settlement.key, kind);
      state.selectedSubdivision = { key: settlement.key, kind, id: nativeId ?? String(item.index), point: p };
      const rings = unbuiltRings ?? [item.shape.outer, ...(item.shape.holes ?? [])];
      state.selectionOutline.set(rings);
      shapeToolsOf(state)?.select(nativeId ? { kind, town: settlement.key, id: nativeId } : undefined);
      // The user's (or the generator's) name of this very area, wherever its label stands.
      const name = entityNameEntry(state.world, { kind, town: settlement.key, index: item.index, point: p, rings }),
        redraw = { quarter: 'Redraw this quarter', block: 'Redraw this block', parcel: 'Redraw this lot' }[kind],
        merged = kind === 'quarter' && nativeId ? quarterMergeOf(state.settings, settlement.key, nativeId) : undefined,
        title = merged?.name || (name && featureDisplayName(state.world, name.id, state.settings)) || translate(kind === 'quarter' ? 'Quarter' : kind === 'block' ? 'Block' : 'Parcel') + ' ' + (item.index + 1);
      setHTML(
        $('#building-inspector'),
        `<div class="edit-building" data-subdivision-kind="${kind}" data-subdivision-key="${esc(settlement.key)}" data-selection-count="1"><h3 data-l10n-keep>${esc(title)}</h3><p class="hint" data-i18n="Redraws this area and everything in it. Display settings stay unchanged.">${translate('Redraws this area and everything in it. Display settings stay unchanged.')}</p><div id="subdivision-actions" class="v2-edit-actions"><button id="subdivision-apply" class="small selection-rebuild">↻ <span data-i18n="${redraw}">${translate(redraw)}</span></button><button id="subdivision-reset" class="quiet small selection-reset" data-i18n="Use parent settings">${translate('Use parent settings')}</button></div><p id="selection-status" class="hint selection-status" role="status" data-i18n="Regenerate keeps the seed. The dice creates a new random layout and descendants.">${translate('A redraw keeps the seed. The dice draws another plan and other buildings.')}</p><div id="subdivision-controls"></div></div>`,
      );
      if (!nativeId) {
        setText($('#subdivision-controls'), 'Local editing requires the Rust engine.');
        $('#subdivision-actions').hidden = true;
        actions.appendLocalFacts($('#building-inspector'), settlement.key, { kind, index: item.index });
        return true;
      }
      // Saved recipes name a quarter or block by its stable edit key; the native index only addresses this layout.
      const quarterIndex = kind === 'quarter' ? item.index : kind === 'block' ? layout!.blocks[item.index].quarter : (layout?.blocks[urban.parcels[item.index].block]?.quarter ?? 0);
      const quarterId = layout ? quarterEditKey(layout, quarterIndex) : String(quarterIndex);
      const blockId = kind === 'block' ? nativeId : kind === 'parcel' && layout ? blockEditKey(layout, urban.parcels[item.index].block, savedBlocks) : undefined;
      const children = childrenOf(settlement.key, kind, [item.index]),
        parcelIds = new Set(children.parcels);
      // The Edit tab writes on a draft of the settings, never on the project: the redraw (`apply`) copies this area's entry
      // into the project and runs it as one transaction; Discard, a refused run or leaving the area keep the project as it
      // was. A project replaced meanwhile (a run, an undo, another file) starts a new draft.
      let draft = { base: state.settings, settings: structuredClone(state.settings) };
      const edited = (): V2Settings => {
        if (draft.base !== state.settings) draft = { base: state.settings, settings: structuredClone(state.settings) };
        return draft.settings;
      };
      const get = (): QuarterOverride | BlockOverride | ParcelOverride | undefined => {
        const local = edited().urban?.local?.[settlement.key];
        return kind === 'quarter' ? local?.layout?.overrides?.quarters?.[nativeId] : kind === 'block' ? local?.parcels?.overrides?.blocks?.[nativeId] : local?.parcels?.overrides?.parcels?.[nativeId];
      };
      // Edits are written on a copy; the run commits it, a failed run restores the previous settings.
      const apply = (value: QuarterOverride | BlockOverride | ParcelOverride | undefined) => {
        if (state.busy) {
          actions.toast('Wait for the current generation to finish.', true);
          return;
        }
        // The draft's entry, copied: the project and the draft never share it.
        value = value && structuredClone(value);
        const next = structuredClone(state.settings);
        next.urban ??= { backend: state.settings.runtime?.backend ?? 'rust' };
        const local = (next.urban.local ??= {});
        const scope = (local[settlement.key] ??= {});
        if (kind === 'quarter') {
          scope.layout ??= {};
          scope.layout.overrides ??= {};
          const entries = (scope.layout.overrides.quarters ??= {});
          if (value) entries[nativeId] = quarterDrawing(entries[nativeId], value as QuarterOverride);
          else delete entries[nativeId];
          // A merged quarter stays one quarter: its other parts take the same settings.
          syncQuarterMerge(next, settlement.key, nativeId);
        } else {
          scope.parcels ??= {};
          scope.parcels.overrides ??= {};
          if (kind === 'block') {
            const entries = (scope.parcels.overrides.blocks ??= {});
            if (value) entries[nativeId] = value as BlockOverride;
            else delete entries[nativeId];
          } else {
            const entries = (scope.parcels.overrides.parcels ??= {});
            if (value) entries[nativeId] = value as ParcelOverride;
            else delete entries[nativeId];
          }
        }
        resetSubdivisionChildren(next, settlement.key, kind, children);
        validateSettings(next);
        runEdit(settlement.key, next);
      };
      rerollOpen = () => apply(rerolledArea(get()));
      mountSubdivisionActions($('#subdivision-actions'), {
        kind,
        french: getLanguage() === 'fr',
        get,
        apply: value => {
          try {
            apply(value);
          } catch (e) {
            actions.toast(String(e), true);
          }
        },
        rerollBuildings: () => {
          if (state.busy) {
            actions.toast('Wait for the current generation to finish.', true);
            return;
          }
          if (!children.requests.length) return actions.toast('There is no house here: first choose housing or crafts for this ground.');
          const next = structuredClone(state.settings);
          rerollSubdivisionBuildings(next, settlement.key, children);
          runEdit(settlement.key, next);
        },
        shape: item.shape,
        map: $('#map'),
        getView: () => state.client.viewer.getView(),
      });
      const contourButton = document.createElement('button');
      contourButton.type = 'button';
      contourButton.className = 'small';
      contourButton.dataset.editContour = kind;
      setText(contourButton, 'Edit outline');
      contourButton.onclick = () => {
        const chosen = state.world && editableContours(state.world, kind, state.settings).find(t => t.town === settlement.key && t.id === nativeId);
        if (!chosen) return;
        setPicking(false);
        state.selectionOutline.set();
        state.contourEditor.edit(chosen);
      };
      $('#subdivision-actions').append(contourButton);
      $('#subdivision-apply').onclick = () => {
        try {
          apply(get() ?? {});
        } catch (e) {
          actions.toast(String(e), true);
        }
      };
      $('#subdivision-reset').title = translate('Remove local overrides and regenerate using the parent settings.');
      $('#subdivision-reset').onclick = () => {
        try {
          apply(undefined);
        } catch (e) {
          actions.toast(String(e), true);
        }
      };
      const controls = $('#subdivision-controls');
      if (kind !== 'parcel') {
        const use = document.createElement('div');
        $('#subdivision-actions').before(use);
        mountAreaUse(use, state, { town: settlement.key, kind, id: nativeId, index: item.index });
      }
      const colours = document.createElement('div');
      controls.after(colours);
      state.inspectorForms.push(mountPaletteSection(colours, state, actions, paletteTarget(state, settlement.key, kind, item.index)));
      let areaTools: { changed(): void } | undefined;
      const allocation = kind === 'parcel' ? native?.programmePartitions?.[0]?.programme?.allocations.find(a => a.parcelId === nativeId) : undefined;
      mountMergeActions(kind);
      const quarter = layout?.quarters[quarterIndex];
      const defaults: Record<string, unknown> =
        kind === 'quarter'
          ? { culture: layout?.phases?.[quarter?.phase ?? 0]?.culture ?? layout?.culture, zone: quarter?.zone }
          : kind === 'block'
            ? { culture: layout?.config?.overrides?.quarters?.[quarterId]?.culture ?? layout?.phases?.[layout.blocks[item.index].phase ?? quarter?.phase ?? 0]?.culture ?? layout?.culture }
            : allocation
              ? { culture: allocation.culture, role: allocation.role, function: allocation.function, households: allocation.households }
              : {};
      const available = urban.parcels
        .filter(parcel => parcelIds.has(parcel.nativeId ?? ''))
        .map(parcel => polygonArea(native?.partitions?.[0]?.parcels.find(p => p.id === parcel.nativeId)?.envelope ?? native?.partitions?.[0]?.parcels.find(p => p.id === parcel.nativeId)?.shape ?? { outer: parcel.poly }));
      Object.assign(defaults, {
        area: kind === 'parcel' ? available[0] : available.length ? Math.min(...available) : polygonArea(item.shape),
        blockArea: polygonArea(item.shape),
        historicalMode: layout?.config?.programme.mode ?? 'inspired',
        period: layout?.config?.programme.period,
        // The uses of a port are offered to any ground beside the water, in a town that is no port as well.
        navigableAccess: layout?.config?.programme.navigableAccess || besideWater(state.world, [item.shape.outer]),
      });
      const source = (native?.sites ?? []).find(site => parcelIds.has(site.parcel_id));
      if (source) defaults.houseConfig = { pack: source.culture.pack, mode: source.culture.mode };
      state.inspectorForms.push(
        mountUrbanControls(
          controls,
          edited,
          () => {
            setText($('#selection-status'), 'These choices wait for a redraw.');
            areaTools?.changed();
          },
          { kind, key: settlement.key, id: nativeId, quarter: quarterId, block: blockId, defaults },
          { hideReset: true },
        ),
      );
      state.inspectorForms.push(
        mountCultureScopeActions(
          controls,
          state,
          actions,
          { kind, key: settlement.key, id: nativeId, quarter: quarterId, block: blockId },
          { children: target => (target.kind === kind ? childrenOf(settlement.key, kind, [item.index]) : undefined), culture: () => defaults.culture as string | undefined },
        ),
      );
      // A requested garrison fort the engine could not place says why, where it was asked.
      const garrison = kind === 'quarter' && native ? garrisonWarning([...native.layouts.flatMap(layout => layout.warnings ?? []), ...(native.warnings ?? [])], item.index) : undefined;
      if (garrison) insertHTML(controls, 'beforebegin', `<p class="warning" role="status">${esc(translate(garrison))}</p>`);
      if (kind === 'quarter') appendQuarterMergeTools(settlement.key, nativeId);
      areaTools = appendAreaTools(
        settlement.key,
        kind,
        nativeId,
        item.shape,
        children,
        () => get() as Record<string, unknown> | undefined,
        () => {
          draft = { base: state.settings, settings: structuredClone(state.settings) };
        },
      );
      organizeInspector($('#building-inspector'));
      actions.appendLocalFacts($('#building-inspector'), settlement.key, { kind, index: item.index });
      insertHTML($('#building-inspector'), 'afterbegin', '<button id="back-to-city" class="quiet small">← ' + translate('Back to city') + '</button>');
      $('#back-to-city').onclick = () => {
        setPicking(false);
        actions.showInspector(settlement.key);
      };
      setPicking(picking);
      $('#building-inspector').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return true;
    }
    return false;
  }
  /** Opens an area and draws it again, as its dice does (the entity sheet's Redraw). */
  function rerollSubdivision(kind: 'quarter' | 'block' | 'parcel', p: { x: number; y: number }, settlementKey?: string): boolean {
    rerollOpen = undefined;
    if (!inspectSubdivision(kind, p, settlementKey)) return false;
    // Set by the open above, when the area has a native layout to draw again.
    const reroll = rerollOpen as (() => void) | undefined;
    if (!reroll) return false;
    try {
      reroll();
    } catch (e) {
      actions.toast(String(e), true);
    }
    return true;
  }
  return { inspectSubdivision, rerollSubdivision };
}
