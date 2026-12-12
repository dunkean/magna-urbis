import type { WallOverride } from '../../../../rust/bridge/urbanConfig';
import { nativeCityRecords } from '../nativeProducts';
import { chooseAction } from '../actionDialog';
import { registerMessages, setHTML, translate } from '../i18n';
import { validateSettings } from '../project';
import { settingsWithWallOverride, wallOverride, withoutWallShape, wallShapeOverride, type WallShape, type WallShapeTarget } from '../wallShape';
import type { PageState, PageActions } from './contract';
import { options, tri, wallStyles } from './dom';

registerMessages({
  'Land gate target': { en: 'Land gate target', fr: 'Nombre de portes terrestres souhaité' },
  'Land gates need a street approach. Water gates are counted separately.': { en: 'Land gates need a street approach. Water gates are counted separately.', fr: 'Une porte terrestre nécessite une rue d’accès. Les portes d’eau sont comptées séparément.' },
  'Edit shape and gates': { en: 'Edit shape and gates', fr: 'Modifier le tracé et les portes' },
  'Reset shape and gates': { en: 'Reset shape and gates', fr: 'Rétablir le tracé et les portes' },
  'This circuit has a drawn curtain or gate set. The gate target applies only without a drawn gate set.': {
    en: 'This circuit has a drawn curtain or gate set. The gate target applies only without a drawn gate set.',
    fr: 'Cette enceinte a un tracé ou des portes dessinés. Le nombre de portes souhaité ne s’applique qu’en l’absence de portes dessinées.',
  },
});

/** Writes one circuit's override and rebuilds its town, as every wall edit does. */
export async function applyWallOverride(state: PageState, actions: PageActions, town: string, key: string, edit: WallOverride): Promise<void> {
  if (state.busy) return;
  const next = settingsWithWallOverride(state.settings, town, key, edit);
  validateSettings(next);
  state.settings = next;
  actions.touchRecipe();
  await actions.generate('town', town, undefined, undefined, undefined, undefined, false, true);
}

/** Validation of a wall shape session: `path` and `gates` written only when they changed. False when nothing changed. */
export async function commitWallShape(state: PageState, actions: PageActions, target: WallShapeTarget, draft: WallShape): Promise<boolean> {
  const next = wallShapeOverride(wallOverride(state.settings, target.town, target.key), target.source, draft);
  if (!next) return false;
  await applyWallOverride(state, actions, target.town, target.key, next);
  return true;
}

async function wallDialog(state: PageState, actions: PageActions, town: string, key: string): Promise<void> {
  const current = wallOverride(state.settings, town, key),
    shaped = current.path !== undefined || current.gates !== undefined;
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
  // The shape tool needs the circuit on the map, in the 2D view.
  const drawn = !!nativeCityRecords(state.world)?.[town]?.layouts[0]?.enclosures?.some(wall => wall.edit_key === key);
  const result = await chooseAction<'cancel' | 'apply' | 'shape' | 'reset'>({
    id: 'wall-editor',
    title: 'Fortifications',
    message: 'Land gates need a street approach. Water gates are counted separately.',
    details: [state.world?.settlements?.find(s => s.key === town)?.name ?? town, key],
    content: form,
    choices: [...(shaped ? [{ value: 'reset' as const, label: 'Reset shape and gates' }] : []), ...(drawn ? [{ value: 'shape' as const, label: 'Edit shape and gates' }] : []), { value: 'cancel', label: 'Cancel' }, { value: 'apply', label: 'Apply', primary: true }],
    cancelValue: 'cancel',
    accept: value => value !== 'apply' || form.reportValidity(),
  });
  if (state.busy) return;
  if (result.value === 'shape') {
    state.wallShapeEditor.start(town, key);
    return;
  }
  if (result.value === 'reset') {
    await applyWallOverride(state, actions, town, key, withoutWallShape(current));
    return;
  }
  if (result.value !== 'apply') return;
  const edit: WallOverride = { ...(current.path ? { path: current.path } : {}), ...(current.gates ? { gates: current.gates } : {}) };
  if (select('present').value !== 'auto') edit.present = select('present').value === 'yes';
  if (select('style').value !== 'auto') edit.style = select('style').value as WallOverride['style'];
  if (select('moat').value !== 'auto') edit.moat = select('moat').value as WallOverride['moat'];
  if (gateCount.value !== '') edit.gateCount = gateCount.valueAsNumber;
  if ((['present', 'style', 'moat', 'gateCount'] as const).every(field => edit[field] === current[field])) return;
  await applyWallOverride(state, actions, town, key, edit);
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
