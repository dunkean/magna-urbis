/** Inspector tabs, drawing tools and the controls laid over both views. */
import type { RoofMode } from '../../../render/roofMode';
import { t } from '../catalogue';
import { button, commands, el, icon, select } from '../controls';
import { annexButton, drawingButtons, repeatLevelsButton } from '../toolstrip';
import type { Tool } from '../tools';
import type { Design } from '../types';
import { board, refreshBoard } from './boardView';
import { changeMode, go, setTool } from './edits';
import { showView } from './header';
import { inspectorTabs, modelTools, panel, paperTools, root, screenSize, tools } from './page';
import { cancelPreview } from './planning';
import { refresh } from './refresh';
import { openRepeatFloors } from './repeatFloors';
import { current, ground, journal, persistDraft } from './session';
import { state, type WorkshopDetail } from './state';

export const cutButton = button('', () => {
  state.cut = !state.cut;
  refresh();
});

const volumeToolKeys: Tool[] = ['select', 'rectangle', 'circle', 'polygon', 'entrance'];
const interiorToolKeys: Tool[] = ['pickRoom', 'drawWall', 'room', 'split', 'merge', 'wall', 'door', 'window', 'furniture', 'stairs', 'move', 'erase'];

export const exterior = button(t('Volumes', 'Volumes'), () => {
  if (state.layout || state.roofMode) changeMode(false);
});
export const interior = button(t('Intérieur', 'Interior'), () => {
  if (!state.layout) changeMode(true);
});
export const roofTab = button(t('Toits', 'Roofs'), () => {
  if (!state.roofMode) changeMode(false, true);
});
for (const tab of [exterior, interior, roofTab]) tab.setAttribute('aria-controls', panel.id);
inspectorTabs.append(exterior, interior, roofTab);

function toolsFor(keys: Tool[], inside: boolean) {
  return keys.map(key => {
    const [label, hint] = commands[key];
    const b = icon(key, label, () => {
      if (root.dataset.view === 'model' && key !== 'select' && key !== 'pickRoom') showView(screenSize.matches ? 'plan' : 'both');
      if (state.layout !== inside || state.roofMode) changeMode(inside, false, key);
      else setTool(key);
    });
    b.title = label + ' · ' + hint;
    b.append(el('span', '', label));
    return b;
  });
}
function toolGroup(label: string, ...buttons: HTMLButtonElement[]) {
  const group = el('div', 'tool-group');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  group.append(...buttons);
  tools.append(group);
}
export const volumeTools = toolsFor(volumeToolKeys, false);
export const interiorTools = toolsFor(interiorToolKeys, true);
export const booleanTools = drawingButtons(state.operation, key => {
  state.operation = key;
  if (root.dataset.view === 'model') showView(screenSize.matches ? 'plan' : 'both');
  if (state.layout || state.roofMode) changeMode(false, false, 'rectangle');
  else setTool(state.tool === 'select' || state.tool === 'entrance' ? 'rectangle' : state.tool);
});
export const annex = annexButton(() => {
  if (root.dataset.view === 'model') showView(screenSize.matches ? 'plan' : 'both');
  if (current().level !== ground()) go(ground());
  state.operation = 'add';
  changeMode(false, false, 'rectangle');
  state.annexTool = true;
  panel.scrollTop = 0;
  refresh();
});
export const repeat = repeatLevelsButton(() => openRepeatFloors(), false);
const roofToolLabel = t('Toitures', 'Roofing');
export const roofTool = button(
  '',
  () => {
    if (!state.roofMode) changeMode(false, true);
  },
  false,
  t('Sélectionner un toit', 'Select a roof'),
);
roofTool.className = 'icon';
roofTool.setAttribute('aria-label', roofToolLabel);
roofTool.setAttribute('aria-controls', panel.id);
roofTool.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 14l10-9 10 9M5 12v7h14v-7M10 19v-5h4v5"/></svg>';
roofTool.append(el('span', '', roofToolLabel));
toolGroup(t('Volumes', 'Volumes'), ...volumeTools);
toolGroup(t('Opérations sur les contours', 'Outline operations'), ...booleanTools, annex, repeat);
toolGroup(t('Intérieur', 'Interior'), ...interiorTools);
toolGroup(t('Toits', 'Roofs'), roofTool);
export const grid = select(t('Grille', 'Grid'), { '0': t('Libre', 'Free'), '0.1': '10 cm', '0.5': '50 cm', '1': '1 m' }, String(state.snap), v => {
  state.snap = +v;
  refreshBoard();
});
const home = icon('fit', t('Cadrer', 'Fit'), () => board.fit());
export const labelButton = button(t('Noms', 'Names'), () => {
  state.labels = !state.labels;
  refreshBoard();
});
export const upperButton = button(t('Étage supérieur', 'Floor above'), () => {
  state.ghostAbove = !state.ghostAbove;
  refreshBoard();
});
export const accessButton = button(
  t('Accès', 'Access'),
  () => {
    state.showAccess = !state.showAccess;
    if (state.showAccess && (!state.layout || state.tool !== 'pickRoom')) changeMode(true);
    refresh();
  },
  false,
  t('En vert, les circulations reliées à l’entrée. En rouge, celles qui obligent à traverser une pièce ou restent isolées.', 'Green routes lead to the front entrance. Red routes require crossing a room or are disconnected.'),
);
paperTools.append(home, labelButton, accessButton, upperButton);
export function roofModeForView(): RoofMode {
  return state.detail === 'ultra' || state.detail === 'editing' ? 'crafted' : state.detail;
}
export const detailControl = select<WorkshopDetail>(
  t('Détail', 'Detail'),
  { minimal: t('Faible', 'Low'), flat: t('Moyen', 'Medium'), v2: t('Élevé', 'High'), crafted: t('Extra MU', 'MU Extra'), ultra: 'Ultra', editing: t('Volumes éditables', 'Editable volumes') },
  state.detail,
  value => {
    state.detail = value;
    refresh();
  },
);
detailControl.className = 'exterior-detail';
export const detailMenu = detailControl.querySelector('select')!;
detailMenu.setAttribute('aria-label', t('Détail', 'Detail'));
export const stateControl = select<NonNullable<Design['condition']>>(
  t('État', 'Condition'),
  { new: t('Neuf', 'New'), maintained: t('Entretenu', 'Maintained'), weathered: t('Patiné', 'Weathered'), neglected: t('Dégradé', 'Neglected'), ruin: t('En ruine', 'Ruined') },
  'maintained',
  condition => {
    if (state.busy || state.proposing || state.pendingJoin) return;
    const next = structuredClone(current());
    next.design.condition = condition;
    cancelPreview();
    journal.commit(next);
    state.cut = false;
    if (state.detail === 'editing') state.detail = 'crafted';
    persistDraft();
    refresh();
  },
);
stateControl.className = 'exterior-state';
export const stateMenu = stateControl.querySelector('select')!;
stateMenu.title = t('État du bâtiment', 'Building condition');
modelTools.append(
  detailControl,
  stateControl,
  cutButton,
  icon('fit', t('Recentrer la vue 3D', 'Reset 3D view'), () => state.scene?.reset()),
);
