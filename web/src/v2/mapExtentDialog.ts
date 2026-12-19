/** E34 dialog: crop or extend the current map (mapExtentEdit.ts), with a cut-object preview, a preflight and one undo. */
import type { PageActions, PageState } from './page/contract';
import { getLanguage, insertHTML, registerMessages, setText } from './i18n';
import { $ } from './page/dom';
import {
  CROP_RATIOS,
  EXTEND_RATIOS,
  EXTENT_ANCHORS,
  extentCapabilityIssue,
  extentEditedSettings,
  extentHeights,
  extentRevision,
  extentUndoState,
  planExtentEdit,
  preflightExtentEdit,
  previewExtentEdit,
  worldHeights,
  type ExtentAnchor,
  type ExtentEditRequest,
  type ExtentMode,
  type ExtentUndo,
} from './mapExtentEdit';

const fr = () => getLanguage() === 'fr';
const ANCHOR_NAMES: Record<ExtentAnchor, [string, string]> = {
  center: ['Centre', 'Centre'],
  n: ['North', 'Nord'],
  s: ['South', 'Sud'],
  e: ['East', 'Est'],
  w: ['West', 'Ouest'],
  ne: ['North-east', 'Nord-est'],
  nw: ['North-west', 'Nord-ouest'],
  se: ['South-east', 'Sud-est'],
  sw: ['South-west', 'Sud-ouest'],
};

export function mountMapExtentEditor(state: PageState, actions: PageActions, opener: Element): void {
  let undo: ExtentUndo | undefined;
  insertHTML(opener, 'afterend', '<button type="button" id="extent-open" class="secondary" title="Crop or extend the map">Crop / extend map</button>');
  insertHTML(
    document.body,
    'beforeend',
    `<dialog id="extent-dialog" aria-labelledby="extent-title">
      <header class="dialog-head"><h2 id="extent-title">Crop or extend the map</h2><button type="button" data-extent-close aria-label="Close">×</button></header>
      <label class="label" for="extent-mode">Operation</label>
      <select id="extent-mode"><option value="crop">Crop · keep a square part</option><option value="extend">Extend · outpaint around the map</option></select>
      <label class="label" for="extent-ratio">Size</label><select id="extent-ratio"></select>
      <label class="label" for="extent-anchor">Kept part</label><select id="extent-anchor"></select>
      <div id="extent-seed-row"><label class="label" for="extent-seed">Extension seed</label><input id="extent-seed" type="number" min="1" max="2147483647" step="1" value="1"></div>
      <p class="hint" id="extent-summary"></p>
      <ul class="hint" id="extent-preview"></ul>
      <p class="hint" id="extent-blockers" role="alert"></p>
      <p class="hint">The kept relief is copied exactly. Rivers, lakes, roads, towns and land use are rebuilt from the new relief, so they join the new edges but may shift slightly inside. Building and road edits, caves and the Underdark are not supported.</p>
      <p class="hint"><strong>Warning: the road network and every town are regenerated.</strong> The undo is only available until the map is edited again.</p>
      <div class="dialog-actions"><button type="button" id="extent-undo" class="secondary" hidden>Undo last crop / extension</button><button type="button" id="extent-apply">Apply and rebuild</button></div>
    </dialog>`,
  );
  const dialog = $<HTMLDialogElement>('#extent-dialog'),
    mode = $<HTMLSelectElement>('#extent-mode'),
    ratio = $<HTMLSelectElement>('#extent-ratio'),
    anchor = $<HTMLSelectElement>('#extent-anchor'),
    seed = $<HTMLInputElement>('#extent-seed'),
    apply = $<HTMLButtonElement>('#extent-apply'),
    undoButton = $<HTMLButtonElement>('#extent-undo');

  const fillOptions = () => {
    const crop = mode.value === 'crop',
      previous = Number(ratio.value);
    ratio.replaceChildren(
      ...(crop ? CROP_RATIOS : EXTEND_RATIOS).map(r => {
        const option = new Option(crop ? (fr() ? `${Math.round(r * 100)} % du côté` : `${Math.round(r * 100)} % of the side`) : fr() ? `× ${r} le côté` : `× ${r} side`, String(r));
        option.selected = r === previous;
        return option;
      }),
    );
    anchor.replaceChildren(...EXTENT_ANCHORS.map(a => new Option(ANCHOR_NAMES[a][fr() ? 1 : 0], a, false, a === anchor.value)));
    $('#extent-seed-row').hidden = crop;
  };
  const request = (): ExtentEditRequest => ({ mode: mode.value as ExtentMode, ratio: Number(ratio.value), anchor: anchor.value as ExtentAnchor, seed: Math.max(1, Math.min(2147483647, Math.round(Number(seed.value) || 1))) });

  /** Plan, preview and preflight; returns the reasons the edit cannot run. */
  const refresh = (): string[] => {
    const blockers = preflightExtentEdit(state.world, state.settings, state.mods);
    const heights = state.world && worldHeights(state.world);
    const list = $('#extent-preview');
    list.replaceChildren();
    setText($('#extent-summary'), '');
    if (heights && state.world) {
      try {
        const plan = planExtentEdit(heights, request());
        const capability = extentCapabilityIssue(plan, state.settings);
        if (capability) blockers.push(capability);
        const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`);
        $('#extent-summary').textContent = fr()
          ? `${km(heights.n * heights.cell)} → ${km(plan.width)} · ${plan.targetCells} × ${plan.targetCells} px · ${km(plan.cell)} par pixel`
          : `${km(heights.n * heights.cell)} → ${km(plan.width)} · ${plan.targetCells} × ${plan.targetCells} px · ${km(plan.cell)} per pixel`;
        const p = previewExtentEdit(state.world, state.settings, plan);
        const lines: [number, string, string][] = [
          [p.settlementsLost.length, `Settlements outside the crop: ${p.settlementsLost.join(', ')}`, `Lieux hors du recadrage : ${p.settlementsLost.join(', ')}`],
          [p.placesLost.length, `Placed sites removed: ${p.placesLost.join(', ')}`, `Sites placés supprimés : ${p.placesLost.join(', ')}`],
          [p.roadsCut, `Roads cut at the new edge: ${p.roadsCut}`, `Routes coupées au nouveau bord : ${p.roadsCut}`],
          [p.riversCut, `Rivers cut at the new edge: ${p.riversCut}`, `Rivières coupées au nouveau bord : ${p.riversCut}`],
          [p.pinsLost, `Pins removed: ${p.pinsLost}`, `Épingles supprimées : ${p.pinsLost}`],
          [p.labelsLost, `Edited names removed: ${p.labelsLost}`, `Noms modifiés supprimés : ${p.labelsLost}`],
        ];
        for (const [count, en, french] of lines) if (count) list.append(Object.assign(document.createElement('li'), { textContent: fr() ? french : en }));
        if (!list.childElementCount) list.append(Object.assign(document.createElement('li'), { textContent: fr() ? 'Aucun objet coupé.' : 'No object is cut.' }));
      } catch (e) {
        blockers.push(String(e instanceof Error ? e.message : e));
      }
    }
    const shown = $('#extent-blockers');
    // Fixed blocker texts carry registered French translations.
    shown.replaceChildren(
      ...blockers.map(b => {
        const line = document.createElement('span');
        line.style.display = 'block';
        setText(line, b);
        return line;
      }),
    );
    apply.disabled = state.busy || blockers.length > 0;
    // The undo belongs to the map the edit produced: another map open (project load, new relief) invalidates it.
    if (undo?.after && extentUndoState(undo, state.settings, state.mods) === 'other') undo = undefined;
    undoButton.hidden = !undo;
    undoButton.disabled = state.busy || !undo?.after;
    return blockers;
  };

  mode.onchange = () => {
    fillOptions();
    refresh();
  };
  ratio.onchange = anchor.onchange = seed.oninput = () => refresh();
  dialog.querySelector<HTMLButtonElement>('[data-extent-close]')!.onclick = () => dialog.close();
  $('#extent-open').onclick = () => {
    fillOptions();
    refresh();
    actions.dialog('#extent-dialog');
  };

  /** Reopen the exact project from before the edit. Later edits are reverted only after an explicit confirmation. */
  const restore = async () => {
    if (!undo?.after || state.busy) return;
    const where = extentUndoState(undo, state.settings, state.mods);
    if (where === 'other') {
      // Another map is open (a project load, a new relief): the snapshot no longer belongs to it.
      undo = undefined;
      refresh();
      actions.toast('The undo was cleared: another map is open since the crop or extension.', true);
      return;
    }
    if (
      where === 'changed' &&
      !window.confirm(
        fr() ? 'La carte a été modifiée depuis le recadrage ou l’extension. Revenir à la carte précédente annulera aussi ces modifications. Continuer ?' : 'The map was edited after the crop or extension. Restoring the previous map also discards those edits. Continue?',
      )
    )
      return;
    const previous = undo;
    actions.setBusy(true);
    try {
      await actions.loadProject(previous);
      undo = undefined;
      dialog.close();
      actions.toast('Previous map restored.');
    } catch (e) {
      actions.toast(String(e), true);
    } finally {
      actions.setBusy(false);
      refresh();
    }
  };

  apply.onclick = async () => {
    if (refresh().length || state.busy || !state.world) return;
    const world = state.world,
      heights = worldHeights(world)!,
      plan = planExtentEdit(heights, request());
    const summary = previewExtentEdit(world, state.settings, plan),
      losses = summary.settlementsLost.length + summary.placesLost.length + summary.pinsLost + summary.labelsLost;
    const warning = fr()
      ? `Les rivières, routes, villes et l’occupation du sol seront entièrement régénérées sur le nouveau relief${losses ? `, et ${losses} objet(s) hors du recadrage seront supprimés` : ''}. L’opération peut être annulée tant que la carte n’est pas modifiée. Continuer ?`
      : `Rivers, roads, towns and land use will be fully regenerated on the new relief${losses ? `, and ${losses} object(s) outside the crop will be removed` : ''}. The operation can be undone until the map is edited. Continue?`;
    if (!window.confirm(warning)) return;
    const previous: ExtentUndo = { settings: structuredClone(state.settings), mods: structuredClone(state.mods), world: state.pristine ?? world, label: plan.request.mode };
    let next;
    try {
      const raster = extentHeights(heights, plan);
      next = extentEditedSettings(state.settings, plan, raster, plan.request.mode === 'crop' ? 'Cropped map' : 'Extended map');
    } catch (e) {
      actions.toast(String(e instanceof Error ? e.message : e), true);
      return;
    }
    dialog.close();
    actions.setBusy(true);
    try {
      await actions.loadProject({ settings: next, mods: [] });
    } catch (e) {
      // Nothing is lost: reopen the previous project as it was.
      await actions.loadProject(previous).catch(() => undefined);
      actions.toast(String(e instanceof Error ? e.message : e), true);
      return;
    } finally {
      actions.setBusy(false);
    }
    // The snapshot is kept from here on, so a failed rebuild always has a way back; it is bound to the rebuilt revision.
    undo = previous;
    actions.log(`Map ${plan.request.mode}: ${Math.round(plan.width)} m`);
    actions.toast(plan.request.mode === 'crop' ? 'Map cropped. Rebuilding the region…' : 'Map extended. Rebuilding the region…');
    const errorBefore = state.lastRunError;
    let failure: string | undefined;
    try {
      await actions.runFullGeneration();
      if (state.lastRunError && state.lastRunError !== errorBefore) failure = state.lastRunError;
    } catch (e) {
      failure = String(e instanceof Error ? e.message : e);
    }
    if (undo !== previous) return;
    previous.after = extentRevision(state.settings, state.mods);
    refresh();
    if (failure) {
      actions.log(`Map ${plan.request.mode}: rebuild failed: ${failure}`);
      actions.toast('The rebuild of the edited map failed. You can restore the previous map.', true, { label: fr() ? 'Rétablir' : 'Restore', detail: failure, run: () => void restore() });
    }
  };

  undoButton.onclick = () => void restore();
}

registerMessages({
  'Crop / extend map': { en: 'Crop / extend map', fr: 'Recadrer / étendre la carte' },
  'Crop or extend the map': { en: 'Crop or extend the map', fr: 'Recadrer ou étendre la carte' },
  Operation: { en: 'Operation', fr: 'Opération' },
  'Crop · keep a square part': { en: 'Crop · keep a square part', fr: 'Recadrer · garder une partie carrée' },
  'Extend · outpaint around the map': { en: 'Extend · outpaint around the map', fr: 'Étendre · prolonger autour de la carte' },
  Size: { en: 'Size', fr: 'Taille' },
  'Kept part': { en: 'Kept part', fr: 'Partie conservée' },
  'Extension seed': { en: 'Extension seed', fr: 'Graine de l’extension' },
  'Undo last crop / extension': { en: 'Undo last crop / extension', fr: 'Annuler le dernier recadrage / extension' },
  'Apply and rebuild': { en: 'Apply and rebuild', fr: 'Appliquer et reconstruire' },
  'The kept relief is copied exactly. Rivers, lakes, roads, towns and land use are rebuilt from the new relief, so they join the new edges but may shift slightly inside. Building and road edits, caves and the Underdark are not supported.': {
    en: 'The kept relief is copied exactly. Rivers, lakes, roads, towns and land use are rebuilt from the new relief, so they join the new edges but may shift slightly inside. Building and road edits, caves and the Underdark are not supported.',
    fr: 'Le relief conservé est copié à l’identique. Rivières, lacs, routes, villes et occupation du sol sont reconstruits sur le nouveau relief : ils rejoignent les nouveaux bords mais peuvent bouger un peu à l’intérieur. Les retouches de bâtiments et de routes, les grottes et l’Outreterre ne sont pas pris en charge.',
  },
  'Create the topography first: the edit starts from the current relief.': { en: 'Create the topography first: the edit starts from the current relief.', fr: 'Créez d’abord la topographie : l’opération part du relief actuel.' },
  'The current relief has no square height raster.': { en: 'The current relief has no square height raster.', fr: 'Le relief actuel n’a pas de grille d’altitudes carrée.' },
  'Caves and the Underdark cannot be cropped or extended: a surface heightmap cannot keep them.': {
    en: 'Caves and the Underdark cannot be cropped or extended: a surface heightmap cannot keep them.',
    fr: 'Les grottes et l’Outreterre ne peuvent être ni recadrées ni étendues : une heightmap de surface ne les conserve pas.',
  },
  'Building edits are tied to the current towns: undo or remove them before cropping or extending.': {
    en: 'Building edits are tied to the current towns: undo or remove them before cropping or extending.',
    fr: 'Des retouches de bâtiments dépendent des villes actuelles : annulez-les ou supprimez-les avant de recadrer ou d’étendre.',
  },
  'Road edits are tied to the current road network: reset them before cropping or extending.': {
    en: 'Road edits are tied to the current road network: reset them before cropping or extending.',
    fr: 'Des retouches de routes dépendent du réseau actuel : réinitialisez-les avant de recadrer ou d’étendre.',
  },
  'The new map side is outside the engine range for this number of pixels.': { en: 'The new map side is outside the engine range for this number of pixels.', fr: 'Le côté de la nouvelle carte sort de la plage du moteur pour ce nombre de pixels.' },
  'Warning: the road network and every town are regenerated.': { en: 'Warning: the road network and every town are regenerated.', fr: 'Attention : le réseau routier et toutes les villes sont régénérés.' },
  'The undo is only available until the map is edited again.': { en: 'The undo is only available until the map is edited again.', fr: 'L’annulation n’est disponible que tant que la carte n’est pas modifiée à nouveau.' },
  'Map cropped. Rebuilding the region…': { en: 'Map cropped. Rebuilding the region…', fr: 'Carte recadrée. Reconstruction de la région…' },
  'Map extended. Rebuilding the region…': { en: 'Map extended. Rebuilding the region…', fr: 'Carte étendue. Reconstruction de la région…' },
  'Previous map restored.': { en: 'Previous map restored.', fr: 'Carte précédente rétablie.' },
  'The undo was cleared: another map is open since the crop or extension.': { en: 'The undo was cleared: another map is open since the crop or extension.', fr: 'L’annulation a été effacée : une autre carte est ouverte depuis le recadrage ou l’extension.' },
  'The rebuild of the edited map failed. You can restore the previous map.': { en: 'The rebuild of the edited map failed. You can restore the previous map.', fr: 'La reconstruction de la carte modifiée a échoué. Vous pouvez rétablir la carte précédente.' },
  'The classic engine cannot load an imported surface: choose the Rust engine before cropping or extending.': {
    en: 'The classic engine cannot load an imported surface: choose the Rust engine before cropping or extending.',
    fr: 'Le moteur classique ne charge pas de surface importée : choisissez le moteur Rust avant de recadrer ou d’étendre.',
  },
  'Hand-edited rivers and the water structures linked to them follow the current drainage: reset them before cropping or extending.': {
    en: 'Hand-edited rivers and the water structures linked to them follow the current drainage: reset them before cropping or extending.',
    fr: 'Les rivières retouchées et les ouvrages d’eau qui en dépendent suivent le drainage actuel : réinitialisez-les avant de recadrer ou d’étendre.',
  },
  'Town settings and quarter, block or parcel edits are tied to the current towns: reset them before cropping or extending.': {
    en: 'Town settings and quarter, block or parcel edits are tied to the current towns: reset them before cropping or extending.',
    fr: 'Les réglages de villes et les retouches de quartiers, d’îlots ou de parcelles dépendent des villes actuelles : réinitialisez-les avant de recadrer ou d’étendre.',
  },
  'Standalone buildings are placed on the current ground: remove them before cropping or extending.': {
    en: 'Standalone buildings are placed on the current ground: remove them before cropping or extending.',
    fr: 'Les bâtiments isolés sont posés sur le sol actuel : supprimez-les avant de recadrer ou d’étendre.',
  },
  'Painted relief zones, relief modifications, traced coasts and imported rivers cannot follow the new relief: reset them before cropping or extending.': {
    en: 'Painted relief zones, relief modifications, traced coasts and imported rivers cannot follow the new relief: reset them before cropping or extending.',
    fr: 'Les zones de relief peintes, les modifications du relief, les côtes tracées et les rivières importées ne peuvent pas suivre le nouveau relief : réinitialisez-les avant de recadrer ou d’étendre.',
  },
});
