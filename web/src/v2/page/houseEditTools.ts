/**
 * Isolated building edits in the house inspector (backlog E19, E28): move, rotate, duplicate, delete, restore and
 * protect one house. Every edit is a project modification (`state.mods`, see edits.ts); committing replaces the map
 * and touches the recipe, so the common edit history records it as one undo step. A placement that collides with
 * another building or leaves its lot is refused, the old house stays in place and a nearby valid placement is offered.
 */
import type { PageActions, PageState } from './contract';
import type { UrbanBuilding, World } from '../../gen/types';
import { registerMessages, setHTML, translate } from '../i18n';
import { getDistanceUnit, unitFactor } from '../units';
import { applyBuildingEdits, buildingOrigin, generatedTownUrban, houseBodies, isBuildingEdit, previewBuildingPlacement, sameSourceBuilding, sourceBuildingOf, townUrban, type BuildingEdit } from '../edits';
import { bodyTransform, checkPlacement, composeTransforms, suggestNearby, transformBuilding, type BuildingTransform } from '../buildingPlacement';
import { houseFrame, shownAxis } from '../houseShape';
import { buildingVolumeId } from './worldPicking';
import { esc } from './dom';
import { editHistoryOf } from './editHistory';
import { registerTexts } from '../editTexts';

registerTexts(['Duplicate a house']);
registerMessages({
  'Place and protect': { en: 'Place and protect', fr: 'Placer et protéger' },
  'Move east': { en: 'Move east', fr: 'Déplacer vers l’est' },
  'Move north': { en: 'Move north', fr: 'Déplacer vers le nord' },
  'Rotate (°)': { en: 'Rotate (°)', fr: 'Pivoter (°)' },
  'Move / rotate': { en: 'Move / rotate', fr: 'Déplacer / pivoter' },
  Duplicate: { en: 'Duplicate', fr: 'Dupliquer' },
  'Delete house': { en: 'Delete house', fr: 'Supprimer la maison' },
  'Restore original': { en: 'Restore original', fr: 'Rétablir l’original' },
  Restore: { en: 'Restore', fr: 'Rétablir' },
  'Use suggestion': { en: 'Use suggestion', fr: 'Utiliser la suggestion' },
  'Protect from parent regeneration': { en: 'Protect from parent regeneration', fr: 'Protéger des régénérations parentes' },
  'Placement is free and inside the lot.': { en: 'Placement is free and inside the lot.', fr: 'L’emplacement est libre et dans la parcelle.' },
  'Placement is free. This town has no lot for this house.': { en: 'Placement is free. This town has no lot for this house.', fr: 'L’emplacement est libre. Cette ville n’a pas de parcelle pour cette maison.' },
  'The house would leave its lot.': { en: 'The house would leave its lot.', fr: 'La maison sortirait de sa parcelle.' },
  'Overlaps {n} building(s).': { en: 'Overlaps {n} building(s).', fr: 'Chevauche {n} bâtiment(s).' },
  'Refused: the old house stays in place.': { en: 'Refused: the old house stays in place.', fr: 'Refusé : l’ancienne maison reste en place.' },
  'No free placement nearby.': { en: 'No free placement nearby.', fr: 'Aucun emplacement libre à proximité.' },
  'Deleted houses in this town': { en: 'Deleted houses in this town', fr: 'Maisons supprimées dans cette ville' },
  'House moved.': { en: 'House moved.', fr: 'Maison déplacée.' },
  'House duplicated.': { en: 'House duplicated.', fr: 'Maison dupliquée.' },
  'House deleted.': { en: 'House deleted.', fr: 'Maison supprimée.' },
  'House restored.': { en: 'House restored.', fr: 'Maison rétablie.' },
  'House protected.': { en: 'House protected.', fr: 'Maison protégée.' },
  'Protection removed.': { en: 'Protection removed.', fr: 'Protection retirée.' },
  'Copy removed.': { en: 'Copy removed.', fr: 'Copie supprimée.' },
  'Engine houses: the map footprint moves; the detailed 3D model is rebuilt by the engine on the next building regeneration and may not follow a move.': {
    en: 'Engine houses: the map footprint moves; the detailed 3D model is rebuilt by the engine on the next building regeneration and may not follow a move.',
    fr: 'Maisons du moteur : l’emprise se déplace sur la carte ; le modèle 3D détaillé est reconstruit par le moteur à la prochaine régénération du bâtiment et peut ne pas suivre le déplacement.',
  },
  'The house edit could not be applied; the previous state is kept.': { en: 'The house edit could not be applied; the previous state is kept.', fr: 'La modification de la maison n’a pas pu être appliquée ; l’état précédent est conservé.' },
  'Wait for the current generation to finish.': { en: 'Wait for the current generation to finish.', fr: 'Attendez la fin de la génération en cours.' },
  'Changing the parcel content regenerates the {n} building(s) of this lot.': { en: 'Changing the parcel content regenerates the {n} building(s) of this lot.', fr: 'Changer le contenu de la parcelle régénère les {n} bâtiment(s) de ce lot.' },
  '{n} customized building(s) on this lot will lose their edits unless protected. Continue?': {
    en: '{n} customized building(s) on this lot will lose their edits unless protected. Continue?',
    fr: '{n} bâtiment(s) personnalisé(s) de ce lot perdront leurs modifications sauf s’ils sont protégés. Continuer ?',
  },
});
const t = (text: string, n?: number) => translate(text).replace('{n}', String(n ?? ''));

type Hit = { settlement: string; index: number; building: UrbanBuilding };
type Native = UrbanBuilding & { nativeId?: string; nativeRequestId?: string; nativeParcelId?: string };

/** The identity of the source building that edits of this displayed house must name. */
export function houseEditTarget(state: PageState, hit: Hit): { edit: Pick<BuildingEdit, 'settlement' | 'index' | 'nativeId' | 'nativeRequestId' | 'signature'>; source: UrbanBuilding; copyId?: string } | undefined {
  if (!state.pristine || !state.world) return;
  const found = sourceBuildingOf(state.pristine, state.world, hit.settlement, hit.index);
  if (!found) return;
  const ids = found.building as Native;
  return { edit: { settlement: hit.settlement, index: found.index, nativeId: ids.nativeId, nativeRequestId: ids.nativeRequestId, signature: found.signature }, source: found.building, copyId: found.copyId };
}

export type HouseEditTarget = NonNullable<ReturnType<typeof houseEditTarget>>;
/** The retained edit that places this house: its copy, or its one transform. */
export function houseTransformEdit(state: PageState, target: HouseEditTarget): BuildingEdit | undefined {
  const edits = state.mods.filter(isBuildingEdit);
  return edits.find(m => (target.copyId ? m.op === 'copy' && m.copyId === target.copyId : m.op === 'transform') && sameSourceBuilding(m, target.edit));
}
/** The modifications with the house (or the copy) moved, turned or resized by `next` from where it stands. Successive
 * moves fold into one edit: undo still restores each step from the history. */
export function withHouseTransform(state: PageState, target: HouseEditTarget, next: BuildingTransform): unknown[] {
  const previous = houseTransformEdit(state, target),
    transform = composeTransforms(previous?.transform, next);
  if (previous) return state.mods.map(m => (m === previous ? { ...previous, transform } : m));
  const edit: BuildingEdit = { type: 'building', op: 'transform', ...target.edit, patch: {}, transform };
  return [...state.mods, edit];
}
/** The same for a house of several bodies: each takes its own part of the move. */
export function withBodyTransforms(state: PageState, parts: readonly { target: HouseEditTarget; next: BuildingTransform }[]): unknown[] {
  return parts.reduce<unknown[]>((mods, { target, next }) => withHouseTransform({ ...state, mods }, target, next), state.mods);
}
/** The bodies of the house of `hit` and what an edit of each must name; `hit` first. */
export function houseParts(state: PageState, hit: Hit): { index: number; building: UrbanBuilding; target: HouseEditTarget }[] {
  const buildings = (state.world && townUrban(state.world, hit.settlement)?.buildings) ?? [];
  return (state.world ? houseBodies(state.world, hit.settlement, hit.index) : []).flatMap(index => {
    const building = buildings[index],
      target = building && houseEditTarget(state, { settlement: hit.settlement, index, building });
    return target ? [{ index, building, target }] : [];
  });
}
/** Where the edited house (or copy) stands in a displayed world. */
export function houseIndexOf(world: World, target: HouseEditTarget): number | undefined {
  const index = (townUrban(world, target.edit.settlement)?.buildings ?? []).findIndex(b => {
    const o = buildingOrigin(b);
    return target.copyId ? o?.copyId === target.copyId && o.signature === target.edit.signature : !o?.copyId && o?.signature === target.edit.signature && (o.sourceIndex === target.edit.index || !!o.reinstated);
  });
  return index >= 0 ? index : undefined;
}

/** Lot scope of a parcel content change: its buildings and those carrying retained edits (protected or not). */
export function parcelEditScope(state: PageState, settlement: string, parcelId: string): { count: number; customized: number; unprotected: number } {
  const buildings = (state.pristine && generatedTownUrban(state.pristine, settlement)?.buildings) || [];
  const ids = new Set(
    buildings
      .filter(b => (b as Native).nativeParcelId === parcelId)
      .map(b => (b as Native).nativeId)
      .filter(Boolean),
  );
  const edited = state.mods.filter(isBuildingEdit).filter(m => m.settlement === settlement && m.nativeId && ids.has(m.nativeId));
  // A move and a change of storeys or roof follow the new house (followRebuiltHouses).
  const keys = new Set(edited.filter(m => m.op === 'delete' || (m.patch as Partial<UrbanBuilding> | undefined)?.poly).map(m => m.nativeId));
  const protectedKeys = new Set(edited.filter(m => m.op === 'protect').map(m => m.nativeId));
  return { count: ids.size, customized: keys.size, unprotected: [...keys].filter(k => !protectedKeys.has(k)).length };
}
/** Asks before a parcel content change drops retained building edits; true to go on. */
export function confirmParcelScope(state: PageState, settlement: string, parcelId: string): boolean {
  const scope = parcelEditScope(state, settlement, parcelId);
  return !scope.unprotected || window.confirm(t('{n} customized building(s) on this lot will lose their edits unless protected. Continue?', scope.unprotected));
}

/**
 * Commits a new list of modifications: applies it to the generated map, draws it, then records it. The common edit
 * history wraps it as one transaction (held out of the autosave, one undo entry); a drawing that fails gives back
 * the previous modifications and map, so a failed edit leaves no half-applied state. Resolves to the shown world,
 * or undefined when there is no map.
 */
export async function commitHouseEdit(state: PageState, actions: Pick<PageActions, 'touchRecipe'>, next: unknown[], label = 'Edit a building'): Promise<World | undefined> {
  const run = async (): Promise<World | undefined> => {
    const pristine = state.pristine;
    if (!pristine) return;
    const previous = { mods: state.mods, world: state.world };
    // Edits always start from the generated map (never from a map that already shows them): no double move or copy.
    const result = applyBuildingEdits(pristine, next);
    state.mods = next;
    state.world = result.world;
    try {
      await state.client.show(result.world, true);
    } catch (error) {
      // Only roll back while nothing newer replaced this map meanwhile.
      if (state.world === result.world) {
        state.mods = previous.mods;
        state.world = previous.world;
        if (previous.world) await state.client.show(previous.world, true).catch(() => undefined);
      }
      throw error;
    }
    actions.touchRecipe();
    return result.world;
  };
  const history = editHistoryOf(state);
  return history ? history.edit(label, run) : run();
}

/** One frame and one placement check for the handles, numerical fields and pointer copy. */
export function housePlacement(state: PageState, hit: Hit) {
  const world = state.world,
    layer = world && townUrban(world, hit.settlement);
  if (!world || !layer || layer.buildings[hit.index] !== hit.building) return;
  const parts = houseParts(state, hit);
  if (!parts.length || parts[0].index !== hit.index) return;
  const target = parts[0].target,
    held = parts.map(part => houseTransformEdit(state, part.target)),
    previous = held[0]?.transform,
    axis = shownAxis(target.source.poly, previous),
    turned = previous?.angle ?? 0,
    frame = houseFrame(
      parts.map(part => part.building),
      axis + turned,
    ),
    bodies = parts.map(part => part.index),
    present = parts.map(part => previewBuildingPlacement(world, hit.settlement, part.index, part.building, undefined, bodies)!);
  const split = (by: BuildingTransform) => parts.map(({ target, building }) => ({ target, next: parts.length > 1 ? bodyTransform(by, previous, frame, building.poly) : by }));
  const preview = (by: BuildingTransform, copy = false) => {
    const moved = split(by).map(({ target, next }, i) => transformBuilding(target.source, composeTransforms(held[i]?.transform, next))),
      collisions = new Set<number>();
    let insideLot: boolean | undefined;
    for (const [i, body] of moved.entries()) {
      // Existing overlaps and overhangs are allowed to stay. A duplicate has no lot of its own.
      const before = present[i],
        lot = copy || target.copyId || before.insideLot === false ? undefined : before.parcel,
        report = checkPlacement(layer, body, copy ? [] : bodies, lot);
      for (const other of report.collisions) if (copy || !before.collisions.includes(other)) collisions.add(other);
      if (report.insideLot !== undefined && insideLot !== false) insideLot = report.insideLot;
    }
    return { moved, collisions: [...collisions], insideLot, ok: !collisions.size && insideLot !== false };
  };
  const duplicate = (by: BuildingTransform): BuildingEdit[] => {
    const copyId = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      volume = target.copyId && buildingVolumeId(hit.building),
      paletteSource = volume && state.settings?.palettes?.towns[hit.settlement]?.buildings?.[volume] ? volume : held[0]?.paletteSource;
    return split(by).map(({ target, next }, i) => {
      const { settlement, index, nativeId, signature } = target.edit;
      return { type: 'building', op: 'copy', settlement, index, nativeId, signature, patch: { ...(target.copyId && held[i]?.patch) }, transform: composeTransforms(held[i]?.transform, next), copyId, ...(paletteSource && { paletteSource }), keep: { ...target.source } };
    });
  };
  return { parts, target, previous, axis, turned, frame, split, preview, duplicate };
}
const copyIndexOf = (world: World, { settlement, copyId }: BuildingEdit): number => (townUrban(world, settlement)?.buildings ?? []).findIndex(b => buildingOrigin(b)?.copyId === copyId);
/** Adds a copy of the house, moved by `by`, and opens it. Any free ground does: the lot of the original does not hold it. */
export async function duplicateHouse(state: PageState, actions: PageActions, hit: Hit, by: BuildingTransform): Promise<void> {
  const placement = housePlacement(state, hit);
  if (!placement || !placement.preview(by, true).ok) return;
  const edits = placement.duplicate(by);
  try {
    const world = await commitHouseEdit(state, actions, [...state.mods, ...edits], 'Duplicate a house'),
      index = world ? copyIndexOf(world, edits[0]) : -1;
    if (index >= 0) actions.showBuilding({ settlement: hit.settlement, index, building: townUrban(world!, hit.settlement)!.buildings[index] });
  } catch (error) {
    actions.toast(`${t('The house edit could not be applied; the previous state is kept.')} ${String(error)}`, true);
  }
}

export function mountHouseEditTools(host: HTMLElement, state: PageState, actions: PageActions, hit: Hit): void {
  const placement = housePlacement(state, hit);
  if (!placement) return;
  const { parts, target } = placement;
  const unit = getDistanceUnit(),
    factor = unitFactor(unit);
  const own = (m: unknown): m is BuildingEdit => isBuildingEdit(m) && sameSourceBuilding(m, target.edit);
  const isProtected = state.mods.some(m => own(m) && m.op === 'protect');
  const deleted = state.mods.filter(isBuildingEdit).filter(m => m.settlement === hit.settlement && m.op === 'delete');
  const native = !!(hit.building as Native).nativeRequestId || !!(target.source as Native).nativeRequestId;
  const section = document.createElement('details');
  section.className = 'section house-edit-tools';
  section.open = true;
  setHTML(
    section,
    `<summary>${esc(t('Place and protect'))}</summary><div class="control-grid"><div><label class="label">${esc(t('Move east'))} (${esc(unit)})</label><input data-house-move="dx" type="number" step="any" value="0"></div><div><label class="label">${esc(t('Move north'))} (${esc(unit)})</label><input data-house-move="dy" type="number" step="any" value="0"></div><div><label class="label">${esc(t('Rotate (°)'))}</label><input data-house-move="angle" type="number" step="any" min="-360" max="360" value="0"></div></div><p class="hint" data-house-placement></p><div class="v2-edit-actions"><button class="small" data-house-op="move">${esc(t('Move / rotate'))}</button><button class="small" data-house-op="copy">${esc(t('Duplicate'))}</button><button class="small quiet" data-house-op="suggest" hidden>${esc(t('Use suggestion'))}</button><button class="small quiet" data-house-op="delete">${esc(t('Delete house'))}</button>${target.copyId ? '' : `<button class="small quiet" data-house-op="restore">${esc(t('Restore original'))}</button>`}</div>${target.copyId ? '' : `<label class="label"><input type="checkbox" data-house-protect${isProtected ? ' checked' : ''}> ${esc(t('Protect from parent regeneration'))}</label>`}${native ? `<p class="hint">${esc(t('Engine houses: the map footprint moves; the detailed 3D model is rebuilt by the engine on the next building regeneration and may not follow a move.'))}</p>` : ''}${deleted.length ? `<p class="label">${esc(t('Deleted houses in this town'))}</p><ul class="house-deleted">${deleted.map((m, i) => `<li>${esc(m.keep?.kind ?? generatedTownUrban(state.pristine!, m.settlement)?.buildings[m.index]?.kind ?? 'house')} ${m.index + 1} <button class="small quiet" data-house-undelete="${i}">${esc(t('Restore'))}</button></li>`).join('')}</ul>` : ''}`,
  );
  host.append(section);
  const field = (name: string) => section.querySelector<HTMLInputElement>(`[data-house-move="${name}"]`)!;
  const status = section.querySelector<HTMLElement>('[data-house-placement]')!;
  const suggestButton = section.querySelector<HTMLButtonElement>('[data-house-op="suggest"]')!;
  const wanted = (): BuildingTransform => ({ dx: Number(field('dx').value || 0) * factor, dy: Number(field('dy').value || 0) * factor, angle: Number(field('angle').value || 0) });
  let suggestion: BuildingTransform | undefined;

  /** The candidate footprint and its check; `copy` keeps the original in place (a new building). */
  const preview = (copy: boolean) => {
    const report = placement.preview(wanted(), copy);
    state.selectionOutline.set(
      report.moved.flatMap(body => [body.poly, ...(body.courtyards ?? [])]),
      undefined,
      buildingVolumeId(hit.building),
    );
    const warnings = [report.collisions.length ? t('Overlaps {n} building(s).', report.collisions.length) : '', report.insideLot === false ? t('The house would leave its lot.') : ''].filter(Boolean);
    status.textContent = report.ok ? t(report.insideLot === undefined ? 'Placement is free. This town has no lot for this house.' : 'Placement is free and inside the lot.') : warnings.join(' ');
    status.classList.toggle('warning', !report.ok);
    return report;
  };
  for (const name of ['dx', 'dy', 'angle']) field(name).oninput = () => preview(false);
  preview(false);

  /** Replace the modifications, redraw and record one history step; reopen the edited house when it still exists.
   * One transaction: the map is drawn before the edit is committed, and a failed drawing gives back the previous
   * modifications and map (see `commitHouseEdit`). */
  function commit(next: unknown[], message: string, follow?: (world: World) => number | undefined, action?: Parameters<PageActions['toast']>[2]): void {
    if (state.busy) {
      actions.toast(t('Wait for the current generation to finish.'), true);
      return;
    }
    void commitHouseEdit(state, actions, next, message).then(
      world => {
        if (!world) return;
        actions.toast(message, false, action);
        const at = follow?.(world);
        const buildings = townUrban(world, hit.settlement)?.buildings ?? [];
        if (at !== undefined && buildings[at]) actions.showBuilding({ settlement: hit.settlement, index: at, building: buildings[at] });
        else actions.showInspector(hit.settlement);
      },
      error => actions.toast(`${t('The house edit could not be applied; the previous state is kept.')} ${String(error)}`, true),
    );
  }
  const findSource = (world: World) => houseIndexOf(world, target);
  const refuse = (copy: boolean) => {
    suggestion = suggestNearby(wanted(), by => placement.preview(by, copy).ok);
    suggestButton.hidden = !suggestion;
    suggestButton.dataset.copy = copy ? '1' : '';
    actions.toast(`${t('Refused: the old house stays in place.')} ${suggestion ? '' : t('No free placement nearby.')}`.trim(), true);
  };

  const move = (copy: boolean): void => {
    const transform = wanted();
    if (!preview(copy).ok) return refuse(copy);
    if (copy) {
      const edits = placement.duplicate(transform);
      commit([...state.mods, ...edits], t('House duplicated.'), world => copyIndexOf(world, edits[0]));
      return;
    }
    commit(withBodyTransforms(state, placement.split(transform)), t('House moved.'), findSource);
  };
  section.querySelector<HTMLButtonElement>('[data-house-op="move"]')!.onclick = () => move(false);
  section.querySelector<HTMLButtonElement>('[data-house-op="copy"]')!.onclick = () => {
    // Without a requested offset, the copy is offered beside the original (its width east), then checked like a move.
    if (!Number(field('dx').value) && !Number(field('dy').value)) {
      const xs = parts.flatMap(part => part.building.poly.map(p => p.x));
      field('dx').value = String((Math.max(...xs) - Math.min(...xs) + 1) / factor);
    }
    move(true);
  };
  suggestButton.onclick = () => {
    if (!suggestion) return;
    field('dx').value = String(suggestion.dx / factor);
    field('dy').value = String(suggestion.dy / factor);
    field('angle').value = String(suggestion.angle);
    move(suggestButton.dataset.copy === '1');
  };
  section.querySelector<HTMLButtonElement>('[data-house-op="delete"]')!.onclick = () => {
    if (target.copyId)
      return commit(
        state.mods.filter(m => !(isBuildingEdit(m) && m.copyId === target.copyId && m.settlement === hit.settlement)),
        t('Copy removed.'),
      );
    const gone = parts.map(({ target }): BuildingEdit => ({ type: 'building', op: 'delete', ...target.edit, patch: {}, keep: { ...target.source } })),
      taken = new Set<unknown>(gone);
    commit([...state.mods.filter(m => !(isBuildingEdit(m) && m.op === 'delete' && gone.some(edit => sameSourceBuilding(m, edit)))), ...gone], t('House deleted.'), undefined, {
      label: t('Restore'),
      run: () =>
        commit(
          state.mods.filter(m => !taken.has(m)),
          t('House restored.'),
          findSource,
        ),
    });
  };
  const restore = section.querySelector<HTMLButtonElement>('[data-house-op="restore"]');
  if (restore)
    restore.onclick = () => {
      // The original: every retained edit of this house goes; its copies stay (they are separate buildings).
      commit(
        state.mods.filter(m => !(isBuildingEdit(m) && m.op !== 'copy' && parts.some(part => sameSourceBuilding(m, part.target.edit)))),
        t('House restored.'),
        findSource,
      );
    };
  section.querySelectorAll<HTMLButtonElement>('[data-house-undelete]').forEach(button => {
    button.onclick = () => {
      const edit = deleted[Number(button.dataset.houseUndelete)];
      commit(
        state.mods.filter(m => m !== edit),
        t('House restored.'),
      );
    };
  });
  const protect = section.querySelector<HTMLInputElement>('[data-house-protect]');
  if (protect)
    protect.onchange = () => {
      const edit: BuildingEdit = { type: 'building', op: 'protect', ...target.edit, patch: {}, keep: structuredClone(target.source) };
      const rest = state.mods.filter(m => !(own(m) && m.op === 'protect'));
      commit(protect.checked ? [edit, ...rest] : rest, t(protect.checked ? 'House protected.' : 'Protection removed.'), findSource);
    };
}
