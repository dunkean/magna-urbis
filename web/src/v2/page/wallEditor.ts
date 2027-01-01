import type { WallOverride } from '../../../../rust/bridge/urbanConfig';
import { nativeCityRecords } from '../nativeProducts';
import { chooseAction } from '../actionDialog';
import { registerMessages, setHTML, translate } from '../i18n';
import { validateSettings } from '../project';
import { canDrawCurtain, enclosureOf, landGates, settingsWithWallOverride, towerVertex, wallOverride, withoutWallShape, wallShapeOverride, wallShapePreview, type WallShape, type WallShapeTarget, type XY } from '../wallShape';
import { wallResultIssues } from '../wallPassages';
import type { PageState, PageActions } from './contract';
import { options, tri, wallStyles } from './dom';
import { showPlanView } from './editingToolbar';

registerMessages({
  'Land gate target': { en: 'Land gate target', fr: 'Nombre de portes terrestres souhaité' },
  'Land gates need a street approach. Water gates are counted separately.': { en: 'Land gates need a street approach. Water gates are counted separately.', fr: 'Une porte terrestre nécessite une rue d’accès. Les portes d’eau sont comptées séparément.' },
  'Edit shape and gates': { en: 'Edit shape and gates', fr: 'Modifier le tracé et les portes' },
  'Reset shape and gates': { en: 'Reset shape and gates', fr: 'Rétablir le tracé et les portes' },
  'Edit gates and passages': { en: 'Edit gates and passages', fr: 'Modifier les portes et les passages' },
  'Edit tower anchor': { en: 'Edit tower anchor', fr: 'Modifier l’ancrage de la tour' },
  'This corner tower follows the curtain. Move its anchor and the engine will place the tower again if there is room.': {
    en: 'This corner tower follows the curtain. Move its anchor and the engine will place the tower again if there is room.',
    fr: 'Cette tour d’angle suit l’enceinte. Déplacez son ancrage et le moteur replacera la tour si l’espace le permet.',
  },
  'Tower position is derived from the curtain and its street clearance.': { en: 'Tower position is derived from the curtain and its street clearance.', fr: 'La position de la tour dépend du tracé et de l’espace laissé par les rues.' },
  'Water gates and water passage ends follow the site.': { en: 'Water gates and water passage ends follow the site.', fr: 'Les portes d’eau et les extrémités des passages sur l’eau dépendent du site.' },
  'Rebuild this settlement with these fortification settings? Gates, street approaches and ditch crossings may change.': {
    en: 'Rebuild this settlement with these fortification settings? Gates, street approaches and ditch crossings may change.',
    fr: 'Reconstruire ce lieu avec ces réglages de fortification ? Les portes, les rues d’accès et les franchissements de la douve peuvent changer.',
  },
  'This fort is part of the settlement plan. Its walls and gates can be inspected here.': {
    en: 'This fort is part of the settlement plan. Its walls and gates can be inspected here.',
    fr: 'Ce fort fait partie du plan du lieu. Vous pouvez examiner ici son enceinte et ses portes.',
  },
  'This circuit is unavailable for editing in the current view.': { en: 'This circuit is unavailable for editing in the current view.', fr: 'Cette enceinte ne peut pas être modifiée dans la vue actuelle.' },
  'The engine could not keep the requested outline on this site.': { en: 'The engine could not keep the requested outline on this site.', fr: 'Le moteur n’a pas pu conserver le tracé demandé sur ce site.' },
  'The engine adjusted the requested gate set.': { en: 'The engine adjusted the requested gate set.', fr: 'Le moteur a adapté l’ensemble des portes demandées.' },
  'Automatic gates were updated along the new wall.': { en: 'Automatic gates were updated along the new wall.', fr: 'Les portes automatiques ont été recalculées le long du nouveau tracé.' },
  'A changed passage lacks a street approach on one or both sides.': { en: 'A changed passage lacks a street approach on one or both sides.', fr: 'Il manque une rue d’accès d’un côté ou des deux côtés d’un passage modifié.' },
  'A changed passage has no recorded crossing over the nearby ditch.': { en: 'A changed passage has no recorded crossing over the nearby ditch.', fr: 'Aucun franchissement de la douve voisine n’est indiqué pour un passage modifié.' },
  'The selected circuit is absent from the rebuilt settlement.': { en: 'The selected circuit is absent from the rebuilt settlement.', fr: 'L’enceinte sélectionnée est absente du lieu reconstruit.' },
  'The engine changed another circuit while rebuilding this settlement.': { en: 'The engine changed another circuit while rebuilding this settlement.', fr: 'Le moteur a modifié une autre enceinte en reconstruisant ce lieu.' },
  'This circuit has a drawn curtain or gate set. The gate target applies only without a drawn gate set.': {
    en: 'This circuit has a drawn curtain or gate set. The gate target applies only without a drawn gate set.',
    fr: 'Cette enceinte a un tracé ou des portes dessinés. Le nombre de portes souhaité ne s’applique qu’en l’absence de portes dessinées.',
  },
});

/** Writes one circuit's override and rebuilds its town, as every wall edit does. */
export async function applyWallOverride(state: PageState, actions: PageActions, town: string, key: string, edit: WallOverride): Promise<boolean> {
  if (state.busy || state.previewBase || !state.world) return false;
  const next = settingsWithWallOverride(state.settings, town, key, edit);
  validateSettings(next);
  state.settings = next;
  actions.touchRecipe();
  return actions.generate('town', town, undefined, undefined, undefined, undefined, false, true);
}

/** Validation of a wall shape session: `path` and `gates` written only when they changed. False when nothing changed. */
export async function commitWallShape(state: PageState, actions: PageActions, target: WallShapeTarget, draft: WallShape): Promise<boolean> {
  const { town, key } = target;
  const before = nativeCityRecords(state.world)?.[town]?.layouts[0]?.enclosures ?? [];
  const current = wallOverride(state.settings, town, key),
    next = wallShapeOverride(current, target.source, draft);
  if (!next) return false;
  if (!(await applyWallOverride(state, actions, town, key, next))) return false;
  const after = nativeCityRecords(state.world)?.[town]?.layouts[0];
  const wall = enclosureOf(state.world, town, key);
  const warnings: string[] = [];
  let automaticGates = false;
  if (!wall) warnings.push('The selected circuit is absent from the rebuilt settlement.');
  else {
    const issues = wallResultIssues(target.source, wallShapePreview(target.source, draft), wall, after?.streets ?? []);
    if (issues.adaptedPath) warnings.push('The engine could not keep the requested outline on this site.');
    if (issues.adaptedGates) {
      // Changing only the curtain carries its gates along and leaves automatic entrances up to the street plan.
      // Report lost gates and changes to a drawn set or an explicit count as warnings.
      const carried = !current.gates && draft.gates.length >= target.source.gates.length && !draft.gates.some(gate => gate.chosen);
      automaticGates = carried && next.gateCount === undefined && landGates(wall).length >= target.source.gates.length;
      if (!automaticGates) warnings.push('The engine adjusted the requested gate set.');
    }
    if (issues.approaches) warnings.push('A changed passage lacks a street approach on one or both sides.');
    if (issues.crossings) warnings.push('A changed passage has no recorded crossing over the nearby ditch.');
  }
  if (before.some(w => w.edit_key && w.edit_key !== key && !after?.enclosures?.some(e => e.edit_key === w.edit_key && JSON.stringify(e.path) === JSON.stringify(w.path)))) warnings.push('The engine changed another circuit while rebuilding this settlement.');
  if (warnings.length) actions.toast(warnings.map(message => translate(message)).join(' '), true);
  else if (automaticGates) actions.toast(translate('Automatic gates were updated along the new wall.'));
  return true;
}

type WallPart = { kind: 'gate'; id?: number } | { kind: 'tower'; index: number } | { kind: 'moat' | 'fort' | 'wall' };

function beginShape(state: PageState, actions: PageActions, town: string, key: string, point?: XY, focus?: Parameters<PageState['wallShapeEditor']['start']>[2]): boolean {
  if (state.chain.family() !== 'map') state.chain.selectFamily('map');
  showPlanView(state, point);
  if (state.wallShapeEditor.start(town, key, focus)) return true;
  actions.toast('This circuit is unavailable for editing in the current view.', true);
  return false;
}

async function wallDialog(state: PageState, actions: PageActions, town: string, key: string, part: WallPart = { kind: 'wall' }, point?: XY): Promise<void> {
  const current = wallOverride(state.settings, town, key),
    shaped = current.path !== undefined || current.gates !== undefined;
  const wall = enclosureOf(state.world, town, key),
    supportsPath = canDrawCurtain(key);
  const tower = part.kind === 'tower' && wall && supportsPath ? towerVertex(wall, part.index) : undefined;
  const fort = part.kind === 'fort' && !supportsPath;
  const form = document.createElement('form');
  setHTML(
    form,
    `<label>Fortifications<select name="present">${options(tri)}</select></label>
    <label>Fortification style<select name="style">${options([['auto', 'Automatic'], ...wallStyles.slice(1)])}</select></label>
    <label>Moat<select name="moat">${options([
      ['auto', 'Automatic'],
      ['none', 'None'],
      ['dry', 'Dry'],
      ['wet', 'Wet (water-filled)'],
    ])}</select></label>
    <label>Land gate target<input type="number" name="gateCount" min="0" max="64" step="1"></label>${shaped ? '<p class="hint">This circuit has a drawn curtain or gate set. The gate target applies only without a drawn gate set.</p>' : ''}`,
  );
  form.onsubmit = e => e.preventDefault();
  const select = (name: string) => form.elements.namedItem(name) as HTMLSelectElement;
  const gateCount = form.elements.namedItem('gateCount') as HTMLInputElement;
  select('present').value = current.present === undefined ? 'auto' : current.present ? 'yes' : 'no';
  select('style').value = current.style ?? 'auto';
  select('moat').value = current.moat ?? 'auto';
  gateCount.value = current.gateCount?.toString() ?? '';
  gateCount.placeholder = translate('Automatic');
  const message =
    part.kind === 'gate'
      ? 'Water gates and water passage ends follow the site.'
      : part.kind === 'tower'
        ? tower === undefined
          ? 'Tower position is derived from the curtain and its street clearance.'
          : 'This corner tower follows the curtain. Move its anchor and the engine will place the tower again if there is room.'
        : fort
          ? 'This fort is part of the settlement plan. Its walls and gates can be inspected here.'
          : 'Land gates need a street approach. Water gates are counted separately.';
  const drawn = !!wall;
  const advanced = part.kind === 'wall' || part.kind === 'moat' || (part.kind === 'fort' && !fort);
  if (part.kind === 'moat') select('moat').autofocus = true;
  const result = await chooseAction<'cancel' | 'apply' | 'shape' | 'reset'>({
    id: 'wall-editor',
    title: 'Fortifications',
    message,
    details: [state.world?.settlements?.find(s => s.key === town)?.name ?? town, key],
    content: advanced ? form : undefined,
    choices: [
      ...(advanced && shaped ? [{ value: 'reset' as const, label: 'Reset shape and gates' }] : []),
      ...(drawn ? [{ value: 'shape' as const, label: tower === undefined ? (supportsPath && part.kind !== 'gate' ? 'Edit shape and gates' : 'Edit gates and passages') : 'Edit tower anchor' }] : []),
      { value: 'cancel', label: 'Cancel' },
      ...(advanced ? [{ value: 'apply' as const, label: 'Apply', primary: true }] : []),
    ],
    cancelValue: 'cancel',
    accept: value => value !== 'apply' || form.reportValidity(),
  });
  if (state.busy) return;
  if (result.value === 'shape') {
    beginShape(state, actions, town, key, point, tower === undefined ? undefined : { kind: 'vertex', index: tower });
    return;
  }
  if (result.value !== 'apply' && result.value !== 'reset') return;
  let edit = withoutWallShape(current);
  if (result.value === 'apply') {
    edit = { ...(current.path ? { path: current.path } : {}), ...(current.gates ? { gates: current.gates } : {}) };
    if (select('present').value !== 'auto') edit.present = select('present').value === 'yes';
    if (select('style').value !== 'auto') edit.style = select('style').value as WallOverride['style'];
    if (select('moat').value !== 'auto') edit.moat = select('moat').value as WallOverride['moat'];
    if (gateCount.value !== '') edit.gateCount = gateCount.valueAsNumber;
    if ((['present', 'style', 'moat', 'gateCount'] as const).every(field => edit[field] === current[field])) return;
  }
  const review = await chooseAction({
    id: 'wall-settings-review',
    title: 'Fortifications',
    message: 'Rebuild this settlement with these fortification settings? Gates, street approaches and ditch crossings may change.',
    cancelValue: 'cancel',
    choices: [
      { value: 'cancel', label: 'Cancel' },
      { value: 'apply', label: 'Apply', primary: true, danger: edit.present === false },
    ],
  });
  if (review.value === 'apply') await applyWallOverride(state, actions, town, key, edit);
}

export function editFortification(state: PageState, actions: PageActions, town: string, key: string, part: WallPart, point: XY): boolean {
  if (state.busy || state.previewBase) return false;
  const wall = enclosureOf(state.world, town, key);
  if (!wall) return false;
  if (part.kind === 'gate') {
    const gate = wall.gate_records?.find(g => g.id === part.id && g.state === 'open');
    if (gate && (gate.kind === 'land' || gate.kind === 'postern')) return beginShape(state, actions, town, key, gate.at, { kind: 'gate', id: gate.id });
  }
  void wallDialog(state, actions, town, key, part, point).catch(actions.reportAppearanceError);
  return true;
}

export function editWall(state: PageState, actions: PageActions, town: string, index: number): boolean {
  const wall = nativeCityRecords(state.world)?.[town]?.layouts[0]?.enclosures?.[index];
  if (state.busy || !wall?.edit_key) return false;
  void wallDialog(state, actions, town, wall.edit_key).catch(actions.reportAppearanceError);
  return true;
}

/** A removed circuit can still be restored or reset from its town. */
export function editRemovedWalls(host: HTMLElement, state: PageState, actions: PageActions, town: string): void {
  for (const [key, edit] of Object.entries(state.settings.urban?.local?.[town]?.layout?.overrides?.walls ?? {})) {
    if (edit.present !== false) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'small';
    button.textContent = `${translate('Edit')} · ${translate('Wall')} · ${key}`;
    button.onclick = () => void wallDialog(state, actions, town, key).catch(actions.reportAppearanceError);
    host.append(button);
  }
}
