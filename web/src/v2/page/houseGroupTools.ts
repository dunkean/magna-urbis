/**
 * Group house edits in the house inspector (backlog E28): select houses of the active town by rectangle, lasso or
 * type, see their mixed roofs and the houses left out, then change the roof of all of them, or protect them, in one
 * transaction (one undo entry, the previous state back when it fails). Planning lives in `../houseGroupEdit.ts`.
 *
 * The rectangle and lasso use the one-shot map region tool (`pickMapRegion`): the map takes no gesture until a
 * region button is pressed, and Esc cancels. The selection is kept per town while the inspector moves between its
 * houses, and found again after an edit replaced the map.
 */
import type { PageActions, PageState } from './contract';
import type { UrbanBuilding, World } from '../../gen/types';
import { getLanguage, registerMessages, setHTML, translate } from '../i18n';
import { buildingOrigin, buildingSignature, townUrban } from '../edits';
import { pickMapRegion } from '../localUrbanEditor';
import { screenToWorld } from '../../render/view';
import { exclusionCounts, GROUP_EXCLUSION_TEXT, GROUP_ROOF_SHAPES, groupEligibility, groupRoofValue, houseKinds, housesInRegion, planGroupProtection, planGroupRoof, type GroupHouse, type GroupRoofShape } from '../houseGroupEdit';
import { commitHouseEdit, houseEditTarget } from './houseEditTools';
import { editHistoryOf } from './editHistory';
import { buildingVolumeId } from './worldPicking';
import { $, esc } from './dom';

registerMessages({
  'Group edit': { en: 'Group edit', fr: 'Édition groupée' },
  Rectangle: { en: 'Rectangle', fr: 'Rectangle' },
  Lasso: { en: 'Lasso', fr: 'Lasso' },
  'Select houses in a rectangle': { en: 'Select houses in a rectangle', fr: 'Sélectionner des maisons dans un rectangle' },
  'Select houses with a lasso': { en: 'Select houses with a lasso', fr: 'Sélectionner des maisons au lasso' },
  'Add this house': { en: 'Add this house', fr: 'Ajouter cette maison' },
  'Remove this house': { en: 'Remove this house', fr: 'Retirer cette maison' },
  'Clear selection': { en: 'Clear selection', fr: 'Vider la sélection' },
  'Type filter': { en: 'Type filter', fr: 'Filtre de type' },
  'All types': { en: 'All types', fr: 'Tous les types' },
  'Select all of this type': { en: 'Select all of this type', fr: 'Sélectionner tout ce type' },
  '{n} house(s) selected, {e} editable.': { en: '{n} house(s) selected, {e} editable.', fr: '{n} maison(s) sélectionnée(s), {e} modifiable(s).' },
  'Roof of the group': { en: 'Roof of the group', fr: 'Toit du groupe' },
  'Mixed values': { en: 'Mixed values', fr: 'Valeurs mixtes' },
  Unknown: { en: 'Unknown', fr: 'Inconnu' },
  'Apply roof to the group': { en: 'Apply roof to the group', fr: 'Appliquer le toit au groupe' },
  'Protect the group': { en: 'Protect the group', fr: 'Protéger le groupe' },
  'Remove protection from the group': { en: 'Remove protection from the group', fr: 'Retirer la protection du groupe' },
  'Left out:': { en: 'Left out:', fr: 'Exclues :' },
  'Other type than the filter': { en: 'Other type than the filter', fr: 'Autre type que le filtre' },
  'Copy: edit its original house': { en: 'Copy: edit its original house', fr: 'Copie : modifiez sa maison d’origine' },
  'Generated source not found: regenerate the town first': { en: 'Generated source not found: regenerate the town first', fr: 'Source générée introuvable : régénérez d’abord la ville' },
  'Protected: remove its protection to edit it': { en: 'Protected: remove its protection to edit it', fr: 'Protégée : retirez sa protection pour la modifier' },
  'Only the roof changes; other properties of each house are kept.': { en: 'Only the roof changes; other properties of each house are kept.', fr: 'Seul le toit change ; les autres propriétés de chaque maison sont conservées.' },
  'Drag on the map to draw the region. Esc cancels.': { en: 'Drag on the map to draw the region. Esc cancels.', fr: 'Faites glisser sur la carte pour tracer la zone. Échap annule.' },
  'No house of this town in the region.': { en: 'No house of this town in the region.', fr: 'Aucune maison de cette ville dans la zone.' },
  'No editable house in the selection.': { en: 'No editable house in the selection.', fr: 'Aucune maison modifiable dans la sélection.' },
  'The roof is already set on every editable house.': { en: 'The roof is already set on every editable house.', fr: 'Le toit est déjà réglé sur toutes les maisons modifiables.' },
  'Roof changed on {n} house(s).': { en: 'Roof changed on {n} house(s).', fr: 'Toit modifié sur {n} maison(s).' },
  '{n} house(s) left out.': { en: '{n} house(s) left out.', fr: '{n} maison(s) exclue(s).' },
  '{n} house(s) protected.': { en: '{n} house(s) protected.', fr: '{n} maison(s) protégée(s).' },
  'Protection removed from {n} house(s).': { en: 'Protection removed from {n} house(s).', fr: 'Protection retirée de {n} maison(s).' },
  'Nothing to change.': { en: 'Nothing to change.', fr: 'Rien à changer.' },
  'The buildings were not regenerated; the previous state is kept.': { en: 'The buildings were not regenerated; the previous state is kept.', fr: 'Les bâtiments n’ont pas été régénérés ; l’état précédent est conservé.' },
  'The group edit could not be applied; the previous state is kept.': { en: 'The group edit could not be applied; the previous state is kept.', fr: 'L’édition groupée n’a pas pu être appliquée ; l’état précédent est conservé.' },
});
const t = (text: string, values: Record<string, number | string> = {}) => Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), translate(text));

type Hit = { settlement: string; index: number; building: UrbanBuilding };
type Native = UrbanBuilding & { nativeId?: string };

/** A displayed house's identity that survives an edit redrawing the map: copy, engine id, or source footprint. */
export function groupHouseKey(b: UrbanBuilding): string {
  const origin = buildingOrigin(b);
  if (origin?.copyId) return `c:${origin.copyId}`;
  const nativeId = (b as Native).nativeId;
  return nativeId ? `n:${nativeId}` : `s:${origin?.signature ?? buildingSignature(b)}`;
}

/** The kept selection: one town at a time, by house identity. */
let selection: { settlement: string; keys: Set<string>; kind: string } | undefined;
/** Outlines drawn at most for this many houses; the count stays exact. */
const OUTLINE_LIMIT = 1500;

export function mountHouseGroupTools(host: HTMLElement, state: PageState, actions: PageActions, hit: Hit): void {
  if (!state.world || !state.pristine) return;
  const settlement = hit.settlement;
  if (selection?.settlement !== settlement) selection = { settlement, keys: new Set(), kind: '' };
  const group = selection;
  const buildings = (): readonly UrbanBuilding[] => (state.world && townUrban(state.world, settlement)?.buildings) || [];
  const hitKey = groupHouseKey(hit.building);

  const section = document.createElement('details');
  section.className = 'section house-group-tools';
  section.open = group.keys.size > 0;
  host.append(section);

  /** The selected houses of the shown map, with their source identities. */
  function selected(): GroupHouse[] {
    if (!group.keys.size) return [];
    const out: GroupHouse[] = [];
    buildings().forEach((building, index) => {
      if (group.keys.has(groupHouseKey(building))) out.push({ index, building, target: houseEditTarget(state, { settlement, index, building }) });
    });
    return out;
  }
  /** The group's outlines; an emptied group gives the single-house outline back (the first render leaves the
   * inspector's own outline, name caption included, untouched). */
  let outlined = false;
  function outline(houses: readonly GroupHouse[]): void {
    const rings = houses.slice(0, OUTLINE_LIMIT).flatMap(h => [h.building.poly, ...(h.building.courtyards ?? [])]);
    if (rings.length) state.selectionOutline.set(rings);
    else if (outlined) state.selectionOutline.set([hit.building.poly, ...(hit.building.courtyards ?? [])], undefined, buildingVolumeId(hit.building));
    outlined = rings.length > 0;
  }
  const roofLabel = (shape: GroupRoofShape | 'unknown') => (shape === 'unknown' ? translate('Unknown') : GROUP_ROOF_SHAPES[shape].label[getLanguage() === 'fr' ? 1 : 0]);

  function render(): void {
    const houses = selected();
    // Houses gone from the map (deleted, rebuilt) leave the selection.
    if (houses.length !== group.keys.size) group.keys = new Set(houses.map(h => groupHouseKey(h.building)));
    const kinds = houseKinds(buildings());
    if (group.kind && !kinds.some(k => k.kind === group.kind)) group.kind = '';
    const roofCheck = groupEligibility(houses, state.mods, { kind: group.kind || undefined });
    const roof = groupRoofValue(state.settings, state.mods, settlement, roofCheck.eligible);
    const counts = exclusionCounts(roofCheck.excluded);
    const inSelection = group.keys.has(hitKey);
    const roofText = roof.value === 'mixed' ? `${translate('Mixed values')}: ${[...roof.counts].map(([shape, n]) => `${roofLabel(shape)} (${n})`).join(', ')}` : roof.value ? roofLabel(roof.value) : roofCheck.eligible.length ? translate('Unknown') : '—';
    setHTML(
      section,
      `<summary>${esc(translate('Group edit'))}${houses.length ? ` (${houses.length})` : ''}</summary>` +
        `<div class="v2-edit-actions"><button type="button" class="small" data-group-pick="rectangle" title="${esc(translate('Select houses in a rectangle'))}">${esc(translate('Rectangle'))}</button><button type="button" class="small" data-group-pick="lasso" title="${esc(translate('Select houses with a lasso'))}">${esc(translate('Lasso'))}</button><button type="button" class="small quiet" data-group-op="toggle">${esc(translate(inSelection ? 'Remove this house' : 'Add this house'))}</button>${houses.length ? `<button type="button" class="small quiet" data-group-op="clear">${esc(translate('Clear selection'))}</button>` : ''}</div>` +
        `<label class="label">${esc(translate('Type filter'))}</label><select data-group-kind><option value="">${esc(translate('All types'))}</option>${kinds.map(k => `<option value="${esc(k.kind)}" data-l10n-keep>${esc(k.kind)} (${k.count})</option>`).join('')}</select><button type="button" class="small quiet" data-group-op="all-of-kind"${group.kind ? '' : ' hidden'}>${esc(translate('Select all of this type'))}</button>` +
        `<p class="hint" role="status" data-group-status>${esc(t('{n} house(s) selected, {e} editable.', { n: houses.length, e: roofCheck.eligible.length }))}</p>` +
        (counts.length ? `<p class="hint warning" data-group-excluded>${esc(translate('Left out:'))} ${counts.map(c => `${esc(translate(GROUP_EXCLUSION_TEXT[c.reason]))} (${c.count})`).join(' · ')}</p>` : '') +
        `<label class="label">${esc(translate('Roof of the group'))}</label><p class="hint" data-group-roof data-l10n-keep>${esc(roofText)}</p><select data-group-roof-choice>${(Object.keys(GROUP_ROOF_SHAPES) as GroupRoofShape[]).map(shape => `<option value="${shape}" data-l10n-keep>${esc(roofLabel(shape))}</option>`).join('')}</select>` +
        `<p class="hint">${esc(translate('Only the roof changes; other properties of each house are kept.'))}</p>` +
        `<div class="v2-edit-actions"><button type="button" class="small" data-group-op="roof"${roofCheck.eligible.length ? '' : ' disabled'}>${esc(translate('Apply roof to the group'))}</button><button type="button" class="small quiet" data-group-op="protect"${houses.length ? '' : ' disabled'}>${esc(translate('Protect the group'))}</button><button type="button" class="small quiet" data-group-op="unprotect"${houses.length ? '' : ' disabled'}>${esc(translate('Remove protection from the group'))}</button></div>`,
    );
    const kindSelect = section.querySelector<HTMLSelectElement>('[data-group-kind]')!;
    kindSelect.value = group.kind;
    kindSelect.onchange = () => {
      group.kind = kindSelect.value;
      render();
    };
    const roofSelect = section.querySelector<HTMLSelectElement>('[data-group-roof-choice]')!;
    if (roof.value && roof.value !== 'mixed') roofSelect.value = roof.value;
    section.querySelectorAll<HTMLButtonElement>('[data-group-pick]').forEach(button => (button.onclick = () => void pick(button.dataset.groupPick as 'rectangle' | 'lasso')));
    const op = (name: string) => section.querySelector<HTMLButtonElement>(`[data-group-op="${name}"]`);
    op('toggle')!.onclick = () => {
      if (group.keys.has(hitKey)) group.keys.delete(hitKey);
      else group.keys.add(hitKey);
      render();
    };
    const clear = op('clear');
    if (clear)
      clear.onclick = () => {
        group.keys.clear();
        render();
      };
    op('all-of-kind')!.onclick = () => {
      for (const b of buildings()) if ((b.kind || 'house') === group.kind) group.keys.add(groupHouseKey(b));
      render();
    };
    op('roof')!.onclick = () => void applyRoof(roofSelect.value as GroupRoofShape);
    op('protect')!.onclick = () => void applyProtection(true);
    op('unprotect')!.onclick = () => void applyProtection(false);
    outline(houses);
  }

  /** Rectangle or lasso: the houses of this town inside the region (of the filtered type) join the selection. */
  async function pick(mode: 'rectangle' | 'lasso'): Promise<void> {
    if (state.busy) {
      actions.toast('Wait for the current generation to finish.', true);
      return;
    }
    const map = $('#map'),
      world = state.world;
    actions.toast(translate('Drag on the map to draw the region. Esc cancels.'));
    const ring = await pickMapRegion(
      map,
      (x, y) => {
        const r = map.getBoundingClientRect(),
          [wx, wy] = screenToWorld(state.client.viewer.getView(), r.width, r.height, x - r.left, y - r.top);
        return { x: wx, y: wy };
      },
      mode,
    );
    // Another map since the region started: its houses no longer hold.
    if (!ring || state.world !== world || !section.isConnected) return;
    const all = buildings();
    const found = housesInRegion(all, ring).filter(i => !group.kind || (all[i].kind || 'house') === group.kind);
    if (!found.length) {
      actions.toast(translate('No house of this town in the region.'), true);
      return;
    }
    for (const i of found) group.keys.add(groupHouseKey(all[i]));
    section.open = true;
    render();
  }

  /** Runs one group edit as one transaction; a failure gives back the previous state. */
  async function transaction(run: () => Promise<World | undefined>, done: string): Promise<void> {
    if (state.busy) {
      actions.toast('Wait for the current generation to finish.', true);
      return;
    }
    const history = editHistoryOf(state);
    try {
      const world = await (history ? history.edit('Building edit', run) : run());
      if (!world) return;
      actions.toast(done);
      reopen(world);
    } catch (error) {
      actions.toast(`${translate('The group edit could not be applied; the previous state is kept.')} ${error instanceof Error ? error.message : String(error)}`, true);
    }
  }
  /** Back to the house the panel was opened from (found by identity), or to the town. */
  function reopen(world: World): void {
    const shown = townUrban(world, settlement)?.buildings ?? [];
    const index = shown.findIndex(b => groupHouseKey(b) === hitKey);
    if (index >= 0) actions.showBuilding({ settlement, index, building: shown[index] });
    else actions.showInspector(settlement);
  }

  async function applyRoof(shape: GroupRoofShape): Promise<void> {
    const check = groupEligibility(selected(), state.mods, { kind: group.kind || undefined, roof: shape });
    if (!check.eligible.length && check.excluded.some(x => x.reason === 'courtyard')) {
      actions.toast(getLanguage() === 'fr' ? 'Ce toit couvrirait la cour. Choisissez un toit plat, à deux ou à quatre pans.' : 'This roof would cover the courtyard. Choose a flat, gable or hip roof.', true);
      return;
    }
    if (!check.eligible.length) {
      actions.toast(translate('No editable house in the selection.'), true);
      return;
    }
    const preview = planGroupRoof(state.settings, state.mods, settlement, check.eligible, shape);
    if (!preview.native && !preview.legacy) {
      actions.toast(translate('The roof is already set on every editable house.'));
      return;
    }
    const left = check.excluded.length ? ` ${t('{n} house(s) left out.', { n: check.excluded.length })}` : '';
    await transaction(
      async () => {
        // Planned again inside the transaction, from the committed state it starts from.
        const plan = planGroupRoof(state.settings, state.mods, settlement, check.eligible, shape);
        let world = state.world;
        if (plan.legacy) world = await commitHouseEdit(state, actions, plan.mods);
        if (plan.native) {
          // The per-house overrides, then one regeneration of the town's buildings (nested: the outer edit commits).
          state.settings = plan.settings;
          actions.touchRecipe();
          const ok = await actions.generate('town', settlement, 'buildings', undefined, undefined, undefined, false, true);
          if (!ok) throw new Error(translate('The buildings were not regenerated; the previous state is kept.'));
          world = state.world;
        }
        return world;
      },
      `${t('Roof changed on {n} house(s).', { n: preview.native + preview.legacy })}${left}`,
    );
  }

  async function applyProtection(protect: boolean): Promise<void> {
    const check = groupEligibility(selected(), state.mods, { kind: group.kind || undefined, forProtection: true });
    const plan = planGroupProtection(state.mods, check.eligible, protect);
    if (!plan.changed) {
      actions.toast(translate('Nothing to change.'));
      return;
    }
    const left = check.excluded.length ? ` ${t('{n} house(s) left out.', { n: check.excluded.length })}` : '';
    await transaction(() => commitHouseEdit(state, actions, plan.mods), `${t(protect ? '{n} house(s) protected.' : 'Protection removed from {n} house(s).', { n: plan.changed })}${left}`);
  }

  render();
}
