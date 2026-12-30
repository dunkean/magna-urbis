/**
 * The "3D trees" switch and the tree distance, in the bar of the tilted map (worldNavigation.ts, mounted before this),
 * shown while the map is tilted (unless "Always 3D trees" is on, the modelled trees stand only in a tilted
 * view) and only for the looks that model their near trees (worldTreesAvailable; a look without them hides the
 * switch and keeps its setting), and "Always 3D trees" beside them. They write the appearance's `city.trees3d`, `city.treesLock` and `city.treeDistance`; the trees
 * layer reads them (v2/display/worldVolumes.ts). Mounted by view3d.ts.
 */
import { applyAppearancePatch, type AppearancePatch } from '../../render/appearanceRecipe';
import { isTilted } from '../../render/world/camera';
import { TREE_DISTANCE_MIN, TREE_DISTANCE_MAX, clampTreeDistance } from '../../render/terrain3dTrees';
import { machineDecision, onMachineDecision } from '../machineTier';
import { machineViewDefaults } from '../machineView';
import { resolveSettingsAppearance } from '../appearance';
import { worldTreesAvailable } from '../display/worldVolumes';
import { insertHTML, registerMessages, setText, translate } from '../i18n';
import { defaultTreeModel, getDisplayQuality, getTreeModelChoice, onDisplayQualityChange, setTreeModelPreference } from '../../render/displayQuality';
import { INTERFACE_EVENT } from '../beta/choice';
import { onPageLeft } from '../pageLeft';
import { treeMaterial } from '../treeLook';
import type { PageActions, PageState } from './contract';
import { $ } from './dom';

registerMessages({
  '3D trees': { en: '3D trees', fr: 'Arbres 3D' },
  'Tree model': { en: 'Tree model', fr: 'Modèle d’arbre' },
  'Blob 3D': { en: 'Blob 3D', fr: 'Blob 3D' },
  'Billboard 3D': { en: 'Billboard 3D', fr: 'Billboard 3D' },
  'Billboard Ultra': { en: 'Billboard Ultra', fr: 'Billboard Ultra' },
  'Auto (Blob 3D)': { en: 'Auto (Blob 3D)', fr: 'Auto (Blob 3D)' },
  'Auto (Billboard 3D)': { en: 'Auto (Billboard 3D)', fr: 'Auto (Billboard 3D)' },
  'Modelled trees near the camera': { en: 'Modelled trees near the camera', fr: 'Arbres modélisés près de la caméra' },
  'Always 3D trees': { en: 'Always 3D trees', fr: 'Toujours les arbres 3D' },
  'Near the camera, trees stay modelled at every angle, straight down included; farther away they are flat crowns. In the painted styles they stand in the tilted view only.': {
    en: 'Near the camera, trees stay modelled at every angle, straight down included; farther away they are flat crowns. In the painted styles they stand in the tilted view only.',
    fr: 'Près de la caméra, les arbres restent modélisés sous tous les angles, vue de dessus comprise ; plus loin, ce sont des couronnes plates. Dans les styles peints, ils ne se dressent qu’en vue inclinée.',
  },
  'Display distance of the modelled trees (m)': { en: 'Display distance of the modelled trees (m)', fr: 'Distance d’affichage des arbres modélisés (m)' },
  'Full quality draws the modelled trees (Quality in the toolbar)': { en: 'Full quality draws the modelled trees (Quality in the toolbar)', fr: 'La qualité complète dessine les arbres modélisés (Qualité dans la barre d’outils)' },
});

/** Whether the look draws its modelled trees near the camera, and the switch for them (also used by the simple interface). */
export const modelledTrees = (state: PageState): boolean => getDisplayQuality() !== 'light' && resolveSettingsAppearance(state.settings, state.world, 'view3d').city.trees3d;
export function showModelledTrees(state: PageState, actions: PageActions, on: boolean): void {
  state.settings.appearance = applyAppearancePatch(state.settings.appearance, state.settings.options.style, { city: { trees3d: on } });
  state.projectRevision++;
  state.syncWorldTrees?.();
  // Selecting a model can enable the trees and change the local preference together.
  actions.scheduleAppearance(true);
}

export function mountWorldTreeControls(state: PageState, actions: PageActions): void {
  const bar = $('#world-bar');
  insertHTML(
    bar,
    'beforeend',
    '<label title="Modelled trees near the camera" hidden><input type="checkbox" data-trees>3D trees</label>' +
      '<label title="Tree model" hidden><select data-tree-model aria-label="Tree model">' +
      '<option value="off" disabled hidden>Tree model</option><option value="auto">Auto (Blob 3D)</option>' +
      '<option value="blob">Blob 3D</option><option value="billboard">Billboard 3D</option><option value="ultra">Billboard Ultra</option></select></label>' +
      '<label title="Near the camera, trees stay modelled at every angle, straight down included; farther away they are flat crowns. In the painted styles they stand in the tilted view only." data-trees-lock-label hidden><input type="checkbox" data-trees-lock>Always 3D trees</label>' +
      // The range follows the switch without its own words, so the tilted row keeps to 1600 px with the PNG button.
      `<label title="Display distance of the modelled trees (m)" data-tree-distance-label hidden><input type="range" aria-label="Display distance of the modelled trees (m)" data-tree-distance min="${TREE_DISTANCE_MIN}" max="${TREE_DISTANCE_MAX}" step="100" aria-label="Display distance of the modelled trees (m)"></label>`,
  );
  const on = bar.querySelector<HTMLInputElement>('[data-trees]')!,
    model = bar.querySelector<HTMLSelectElement>('[data-tree-model]')!,
    modelLabel = model.closest('label')!,
    automatic = model.querySelector<HTMLOptionElement>('option[value="auto"]')!,
    distance = bar.querySelector<HTMLInputElement>('[data-tree-distance]')!,
    lock = bar.querySelector<HTMLInputElement>('[data-trees-lock]')!,
    lockLabel = lock.closest('label')!,
    switchLabel = on.closest('label')!,
    distanceLabel = bar.querySelector<HTMLElement>('[data-tree-distance-label]')!;
  let tilted = false;
  /** The controls follow the settings: a project load or a style change while tilted is shown at the next sync. */
  const sync = (): void => {
    const shown = tilted && worldTreesAvailable(state.world, state.settings);
    switchLabel.hidden = modelLabel.hidden = !shown;
    if (!shown) {
      distanceLabel.hidden = lockLabel.hidden = true;
      return;
    }
    const city = resolveSettingsAppearance(state.settings, state.world, 'view3d').city;
    // Match WorldVolumes' ground recipe. The painted and paper families own their tree artwork.
    const material = treeMaterial(resolveSettingsAppearance(state.settings, state.world, 'view2d'));
    modelLabel.hidden = material?.kind !== 'physical';
    // Light draws no modelled trees: the switch stays in sight, greyed, and says why (it once vanished without a word).
    const light = getDisplayQuality() === 'light';
    on.disabled = model.disabled = light;
    switchLabel.dataset.i18nTitle = light ? 'Full quality draws the modelled trees (Quality in the toolbar)' : 'Modelled trees near the camera';
    switchLabel.title = translate(switchLabel.dataset.i18nTitle);
    modelLabel.dataset.i18nTitle = light ? switchLabel.dataset.i18nTitle : 'Tree model';
    modelLabel.title = translate(modelLabel.dataset.i18nTitle);
    on.checked = city.trees3d;
    setText(automatic, defaultTreeModel() === 'billboard' ? 'Auto (Billboard 3D)' : 'Auto (Blob 3D)');
    // A placeholder lets a user reactivate the same model with a normal change event.
    model.value = on.checked ? getTreeModelChoice() : 'off';
    distance.value = String(clampTreeDistance(city.treeDistance));
    lock.checked = city.treesLock;
    lockLabel.hidden = !city.trees3d || light;
    distanceLabel.hidden = !city.trees3d || light;
  };
  state.syncWorldTrees = sync;
  window.addEventListener(INTERFACE_EVENT, sync);
  const write = (patch: AppearancePatch): void => {
    state.settings.appearance = applyAppearancePatch(state.settings.appearance, state.settings.options.style, patch);
    state.projectRevision++;
    void actions.refreshAppearance();
  };
  let defaultDistance = machineViewDefaults(machineDecision().tier).treeDistance;
  const stopMachine = onMachineDecision(choice => {
    const nextDistance = machineViewDefaults(choice.tier).treeDistance;
    if (nextDistance === defaultDistance) return;
    defaultDistance = nextDistance;
    sync();
    if (state.world && state.settings.appearance?.city?.treeDistance === undefined) void actions.refreshAppearance();
  });
  const stopCamera = state.client.viewer.onCamera(view => {
    if (tilted === isTilted(view)) return;
    tilted = !tilted;
    sync();
  });
  // A look without modelled trees hides the switch at once. The select's own handler, which writes
  // the look, is set later (toolbar.ts) and so runs after this listener: the sync waits for it.
  const style = $('#map-style');
  let pending: ReturnType<typeof setTimeout> | undefined;
  const styleChanged = () => {
    clearTimeout(pending);
    pending = setTimeout(sync);
  };
  style.addEventListener('change', styleChanged);
  const stopQuality = onDisplayQualityChange(sync);
  onPageLeft(() => {
    window.removeEventListener(INTERFACE_EVENT, sync);
    style.removeEventListener('change', styleChanged);
    clearTimeout(pending);
    stopMachine();
    stopCamera();
    stopQuality();
    delete state.syncWorldTrees;
  });
  on.onchange = () => showModelledTrees(state, actions, on.checked);
  model.onchange = () => {
    const choice = model.value;
    if (model.disabled || (choice !== 'auto' && choice !== 'blob' && choice !== 'billboard' && choice !== 'ultra')) return;
    if (!on.checked) showModelledTrees(state, actions, true);
    setTreeModelPreference(choice);
  };
  lock.onchange = () => write({ city: { treesLock: lock.checked } });
  distance.onchange = () => write({ city: { treeDistance: clampTreeDistance(Number(distance.value)) } });
}
