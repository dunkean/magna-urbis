/** Brings the page in line with the building and the current tool. */
import { cultures, t, uses, workshopLabels } from '../catalogue';
import { button, commands } from '../controls';
import { LEVEL_LIMIT, area } from '../geometry';
import { holdRebuild, keepFocus } from '../holdRebuild';
import { cells } from '../plotLimit';
import { chosenJourney, refreshBoard } from './boardView';
import { generator } from './drawBar';
import { go } from './edits';
import { mapLink, redo, transfer, undo } from './header';
import { floorActions, renderPanel } from './inspector';
import { placeLift } from './modelView';
import { floors, help, info, meta, name, panel, progress, safely, tell, volume } from './page';
import { below, boundary, chosen, current, doc, floor, ground, journal, title } from './session';
import { state } from './state';
import { accessButton, annex, booleanTools, cutButton, detailControl, detailMenu, exterior, interior, interiorTools, repeat, roofModeForView, roofTab, roofTool, stateControl, stateMenu, upperButton, volumeTools } from './toolbar';

export function refresh() {
  if (document.activeElement !== name) name.value = doc().name;
  generator.refresh(state.proposing || state.busy);
  transfer.disabled = !!mapLink?.applying || state.proposing || state.busy || !state.plan || !doc().levels[ground()].parts.length;
  meta.textContent = [workshopLabels[doc().role] ?? uses[doc().role] ?? doc().role, cultures[doc().culture] ?? doc().culture, doc().levels.length + t(' niv.', ' levels'), Math.round(doc().levels.reduce((sum, l) => sum + l.parts.reduce((n, p) => n + area(p), 0), 0)) + ' m²'].join(
    '   ·   ',
  );
  if (doc().lot) meta.textContent += t(' · Richesse ', ' · Wealth ') + Math.round(doc().lot!.wealth * 100) + ' %';
  meta.textContent += (doc().massingSeed !== undefined ? t(' · Bâtiment ', ' · Building ') + doc().massingSeed : '') + t(' · Plan ', ' · Layout ') + doc().seed;
  if (state.plan && (/caravanserai|funduq|dharamshala|castle|kasbah/.test(doc().role) || state.plan.storeys.some(s => s.rooms.some(r => ['chamber', 'privy', 'dormitory'].includes(r.kind))))) {
    const toilets = state.plan.storeys.flatMap((s, i) => (s.rooms.some(r => r.kind === 'privy') ? [title(i)] : []));
    meta.textContent += toilets.length ? ' · WC ' + toilets.join(', ') : t(' · Latrines manquantes', ' · Missing privy');
  }
  if (boundary) {
    const label = boundary.neighbours ? t(' · Sous-parcelle disponible ', ' · Available sublot ') : t(' · Parcelle MU ', ' · Map plot ');
    meta.textContent += label + Math.round(cells(boundary).reduce((sum, cell) => sum + area(cell), 0)) + ' m²';
  }
  meta.title = meta.textContent;
  undo.disabled = !journal.undoable && !state.pendingJoin && !state.joining && !state.proposing;
  redo.disabled = !journal.redoable;
  exterior.setAttribute('aria-pressed', String(!state.layout && !state.roofMode));
  interior.setAttribute('aria-pressed', String(state.layout));
  roofTab.setAttribute('aria-pressed', String(state.roofMode));
  upperButton.hidden = !doc().levels[current().level + 1];
  for (const b of volumeTools) {
    b.disabled = b.dataset.action === 'entrance' && current().level !== ground();
    b.setAttribute('aria-pressed', String(!state.layout && !state.roofMode && b.dataset.action === state.tool));
  }
  for (const b of interiorTools) {
    b.disabled = b.dataset.action === 'window' && below();
    b.setAttribute('aria-pressed', String(state.layout && b.dataset.action === state.tool));
  }
  volumeTools[0].setAttribute('aria-label', state.layout ? t('Sélection de volume', 'Select volume') : commands.select[0]);
  interiorTools[0].setAttribute('aria-label', state.layout ? commands.pickRoom[0] : t('Sélection de pièce', 'Select room'));
  annex.setAttribute('aria-pressed', String(state.annexTool));
  for (const b of booleanTools) b.setAttribute('aria-pressed', String(!state.annexTool && !state.layout && !state.roofMode && b.dataset.operation === state.operation));
  repeat.disabled = below() || doc().levels.length >= LEVEL_LIMIT || state.busy || state.proposing;
  roofTool.setAttribute('aria-pressed', String(state.roofMode));
  help.textContent = state.roofMode ? t('Sélectionnez les surfaces à couvrir sur le plan.', 'Select surfaces to cover on the plan.') : commands[state.tool][1];
  state.inspectedJourney = chosenJourney();
  rebuild();
  accessButton.setAttribute('aria-pressed', String(state.showAccess));
  cutButton.textContent = state.cut ? t('Voir le toit', 'Show roof') : t('Coupe', 'Cutaway');
  cutButton.setAttribute('aria-pressed', String(state.cut));
  const focusedRoom = state.layout && state.selectedRoom !== undefined ? state.plan?.storeys[current().level]?.rooms[state.selectedRoom] : undefined;
  const selectedVolume = state.layout ? undefined : chosen();
  info.textContent = (focusedRoom?.area ?? (selectedVolume ? area(selectedVolume) : floor().parts.reduce((s, p) => s + area(p), 0))).toFixed(1) + ' m²';
  progress.textContent = state.proposing ? t('Création du bâtiment…', 'Generating building…') : state.busy ? t('Calcul du plan…', 'Planning…') : '';
  refreshBoard();
  const empty = !doc().levels.some(l => l.parts.length);
  volume.style.visibility = empty || !state.plan ? 'hidden' : '';
  if (empty && !state.proposing) progress.textContent = t('Tracez votre première forme sur le plan.', 'Draw your first shape on the plan.');
  detailControl.hidden = empty;
  detailMenu.value = state.detail;
  const showMU = !detailControl.hidden && !state.cut && state.detail !== 'editing';
  stateControl.hidden = detailControl.hidden;
  stateMenu.disabled = state.busy || state.proposing || !!state.pendingJoin;
  stateMenu.value = doc().condition ?? 'maintained';
  const highDetail = state.detail === 'ultra' && !detailControl.hidden;
  if (state.plan && !empty)
    safely(() => {
      try {
        state.scene?.update(doc(), state.plan!, state.cut ? current().level : -1, state.selectedRoom, showMU, highDetail, roofModeForView());
      } catch (error) {
        if (!showMU) throw error;
        state.detail = 'editing';
        detailMenu.value = state.detail;
        state.scene?.update(doc(), state.plan!, -1, state.selectedRoom, false);
        tell(t('Vue MU indisponible. Volumes éditables affichés. ', 'MU view unavailable. Showing editable volumes. ') + String(error));
      }
      // The view keeps its mesh when only the selection changed.
      if (state.projectRoom) placeLift(state.projectRoom);
    });
}
/** Floors and inspector, rebuilt once their controls are released. */
export const rebuild = holdRebuild(document, () => {
  keepFocus(floors, () => floors.replaceChildren(...doc().levels.map((l, i) => button(title(i) + (l.fixed ? ' ◆' : ''), () => go(i), i === current().level)), ...floorActions()));
  const active = floors.querySelector<HTMLButtonElement>('[aria-pressed=true]');
  if (active && (active.offsetLeft < floors.scrollLeft || active.offsetLeft + active.offsetWidth > floors.scrollLeft + floors.clientWidth)) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  keepFocus(panel, renderPanel);
});
