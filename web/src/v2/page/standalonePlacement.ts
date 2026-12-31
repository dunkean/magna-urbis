import { getLanguage } from '../i18n';
/**
 * Placement of standalone buildings (backlog E30) on the map: the building window's generated building, intact or in
 * ruins, follows the pointer with its footprint, entrance and orientation; R / Shift+R turn it, a click places it
 * where nothing collides, Esc cancels. Placed buildings can be moved, turned, toggled to ruins and deleted. The recipe
 * keeps them (standaloneBuildings.ts); every map change is a direct map edit (undo, autosave, saved map).
 * `mountStandaloneSync` puts them back on a map that lost them (a land-use rerun, a reopened project).
 */
import type { PageActions, PageState } from './contract';
import type { Vec2, World } from '../../gen/types';
import type { BuildingPlan } from '../buildingPreviewPlan';
import { askBuildingRoad, withBuildingRoad, withoutBuildingRoad } from './buildingRoad';
import { confirmAction } from '../actionDialog';
import { assignPalette } from '../buildingPalettes';
import { registerMessages, translate } from '../i18n';
import { registerTexts } from '../editTexts';
import { handheldDevice } from '../../../../rust/bridge/deviceClass';
import {
  checkStandalonePlacement,
  previewRings,
  putStandaloneBuilding,
  removeStandaloneBuilding,
  standaloneBuildingsOf,
  standaloneOutOfSync,
  STANDALONE_TAG,
  withStandaloneBuildings,
  type StandaloneBuilding,
  type StandaloneCheck,
  type StandaloneConflict,
} from '../standaloneBuildings';

registerMessages(
  Object.fromEntries(
    Object.entries({
      'Place on the map': 'Placer sur la carte',
      'Place this building on the map, outside the towns.': 'Placer ce bâtiment sur la carte, hors des villes.',
      Ruin: 'En ruine',
      'Rotation (°)': 'Rotation (°)',
      'Placed buildings': 'Bâtiments posés',
      'No building placed yet.': 'Aucun bâtiment posé pour l’instant.',
      Move: 'Déplacer',
      'Apply rotation and ruin': 'Appliquer rotation et ruine',
      Delete: 'Supprimer',
      'Delete this building': 'Supprimer ce bâtiment',
      'The building leaves the map and the project.': 'Le bâtiment quitte la carte et le projet.',
      'Click on the map to place the building. R / Shift+R turn it, Esc cancels.': 'Cliquez sur la carte pour poser le bâtiment. R / Maj+R le tournent, Échap annule.',
      'Tap the map to place the building, or tap Cancel.': 'Touchez la carte pour poser le bâtiment, ou touchez Annuler.',
      'Building placement cancelled.': 'Pose du bâtiment annulée.',
      'Building placed.': 'Bâtiment posé.',
      'Building updated.': 'Bâtiment modifié.',
      'Building deleted.': 'Bâtiment supprimé.',
      'Free to place': 'Emplacement libre',
      'Cannot place here: {reasons}': 'Pose impossible ici : {reasons}',
      'Generate a building first.': 'Générez d’abord un bâtiment.',
      'run the land-use stage first': 'lancez d’abord l’étape d’occupation du sol',
      'outside the map': 'hors de la carte',
      'inside a town': 'dans une ville',
      'over a town building': 'sur un bâtiment de ville',
      'over a farm': 'sur une ferme',
      'over another placed building': 'sur un autre bâtiment posé',
      'on a road': 'sur une route',
      'in water': 'dans l’eau',
      '{type} in ruins': '{type} en ruine',
    }).map(([en, fr]) => [en, { en, fr }]),
  ),
);

registerTexts(['Building placed', 'Building changed', 'Building removed']);

const REASONS: Record<StandaloneConflict, string> = {
  'no-land-use': 'run the land-use stage first',
  outside: 'outside the map',
  town: 'inside a town',
  building: 'over a town building',
  farm: 'over a farm',
  standalone: 'over another placed building',
  road: 'on a road',
  water: 'in water',
};
export function checkMessage(check: StandaloneCheck): string {
  return check.ok ? translate('Free to place') : translate('Cannot place here: {reasons}').replace('{reasons}', check.conflicts.map(c => translate(REASONS[c])).join(', '));
}

/** The plan turned by `angle` degrees about `pivot`, as the building will stand on the map. */
export function rotatedPlan(plan: BuildingPlan, angle: number, pivot: Vec2): BuildingPlan {
  if (!(Math.abs(angle % 360) > 1e-9)) return plan;
  const r = (angle * Math.PI) / 180,
    c = Math.cos(r),
    s = Math.sin(r);
  const turn = <T extends Vec2>(p: T): T => ({ ...p, x: pivot.x + (p.x - pivot.x) * c - (p.y - pivot.y) * s, y: pivot.y + (p.x - pivot.x) * s + (p.y - pivot.y) * c });
  const surface = (value: BuildingPlan['footprint'] | undefined) => value?.map(shape => ({ outer: shape.outer.map(turn), holes: shape.holes.map(hole => hole.map(turn)) }));
  return {
    ...plan,
    footprint: surface(plan.footprint)!,
    ...(plan.roof ? { roof: surface(plan.roof) } : {}),
    ...(plan.courtyards ? { courtyards: surface(plan.courtyards) } : {}),
    ...(plan.ridges ? { ridges: plan.ridges.map(([a, b]) => [turn(a), turn(b)] as [typeof a, typeof b]) } : {}),
    ...(plan.parcel ? { parcel: { outer: plan.parcel.outer.map(turn), holes: plan.parcel.holes.map(hole => hole.map(turn)) } } : {}),
    ...(plan.entrance ? { entrance: turn(plan.entrance) } : {}),
  };
}

/** Applies a recipe change to the map as one direct edit; the recipe is restored when the map refuses it. */
async function commit(state: PageState, actions: PageActions, label: string, change: () => void, restore: () => void, roads: (world: World) => World | Promise<World> = world => world): Promise<boolean> {
  const world = state.world;
  if (!world || state.busy) return false;
  try {
    change();
    const next = await roads(withStandaloneBuildings(world, standaloneBuildingsOf(state.settings)));
    if (state.world !== world) throw new Error(translate('The map changed meanwhile. Try again.'));
    await actions.applyDirectMapEdit(next, label);
    return true;
  } catch (error) {
    restore();
    actions.toast(String(error instanceof Error ? error.message : error), true);
    return false;
  }
}
const snapshot = (state: PageState) => {
  const own = state.settings as { standaloneBuildings?: unknown[] },
    before = own.standaloneBuildings ? [...own.standaloneBuildings] : undefined,
    roads = state.settings.roadOverrides;
  return () => {
    if (roads) state.settings.roadOverrides = roads;
    else delete state.settings.roadOverrides;
    if (before) own.standaloneBuildings = before;
    else delete own.standaloneBuildings;
  };
};

/** Saves `building` (new or edited) and shows it. */
export function saveStandalone(state: PageState, actions: PageActions, building: StandaloneBuilding): Promise<boolean> {
  const before = standaloneBuildingsOf(state.settings).find(b => b.id === building.id),
    // A road follows its building; turning it to ruins or changing its look leaves the road alone.
    again =
      before?.road !== building.road || (!!building.road && (before!.center.x !== building.center.x || before!.center.y !== building.center.y || before!.angle !== building.angle || before!.entrance?.x !== building.entrance?.x || before!.entrance?.y !== building.entrance?.y));
  return commit(state, actions, before ? 'Building changed' : 'Building placed', () => putStandaloneBuilding(state.settings, building), snapshot(state), again ? world => withBuildingRoad(state, actions, world, building) : undefined);
}

export async function deleteStandalone(state: PageState, actions: PageActions, id: string): Promise<boolean> {
  if (!(await confirmAction('The building leaves the map and the project.', { id: 'delete-standalone-building-dialog', title: 'Delete this building', confirmLabel: 'Delete', danger: true }))) return false;
  const restore = snapshot(state),
    site = `${STANDALONE_TAG}:${id}`,
    palettes = state.settings.palettes;
  const done = await commit(
    state,
    actions,
    'Building removed',
    () => {
      removeStandaloneBuilding(state.settings, id);
      if (palettes?.sites?.[site]) state.settings.palettes = assignPalette(palettes, { level: 'sites', id: site });
    },
    () => {
      restore();
      if (palettes?.sites?.[site]) state.settings.palettes = palettes;
    },
    world => withoutBuildingRoad(state.settings, world, id),
  );
  if (done) actions.toast('Building deleted.');
  return done;
}

let active: { cancel(silent?: boolean): void } | undefined;
export const placingStandalone = (): boolean => !!active;
export function cancelStandalonePlacement(): void {
  active?.cancel(true);
}

/**
 * Interactive placement of `draft` (a new building, or a placed one being moved: same id). The pointer carries its
 * footprint and entrance arrow, coloured by the collision check; `turned` reports R / Shift+R rotations.
 */
export function startStandalonePlacement(state: PageState, actions: PageActions, draft: StandaloneBuilding, events: { turned?(angle: number): void; done?(placed: StandaloneBuilding | undefined): void } = {}): void {
  active?.cancel(true);
  if (!state.world || state.busy) return;
  const map = document.querySelector<HTMLElement>('#map');
  if (!map) return;
  const moving = standaloneBuildingsOf(state.settings).some(b => b.id === draft.id) ? draft.id : undefined;
  let angle = draft.angle,
    last: Vec2 | undefined,
    finished = false;
  window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'placement' }));
  const candidate = (center: Vec2): StandaloneBuilding => ({ ...draft, center: { ...center }, angle });
  const check = (b: StandaloneBuilding) => checkStandalonePlacement(state.world!, standaloneBuildingsOf(state.settings), b, moving);
  const preview = (): void => {
    if (!last || !state.world) return;
    const b = candidate(last);
    const valid = check(b);
    const hint = getLanguage() === 'fr' ? 'R / Maj + R · tourner' : 'R / Shift + R · rotate';
    state.selectionOutline.set(previewRings(b), valid.ok ? hint + ' · ' + angle + '°' : checkMessage(valid));
  };
  const onMove = (event: PointerEvent): void => {
    if (!state.world) return;
    const rect = map.getBoundingClientRect(),
      point = state.client.groundAt(event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
    if (!point) return;
    last = point;
    preview();
  };
  const onKey = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'Escape') {
      event.stopImmediatePropagation();
      event.preventDefault();
      cancel();
    } else if ((event.key === 'r' || event.key === 'R') && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.stopImmediatePropagation();
      event.preventDefault();
      angle = (((angle + (event.shiftKey ? -15 : 15)) % 360) + 360) % 360;
      events.turned?.(angle);
      preview();
    }
  };
  const onMode = (event: Event): void => {
    if ((event as CustomEvent<string>).detail !== 'placement') cancel(true);
  };
  let pending: ((point: Vec2) => void) | undefined;
  const arm = (): void => {
    pending = (point: Vec2): void => void place(point);
    state.pendingSettlement = pending;
  };
  async function place(point: Vec2): Promise<void> {
    if (finished) return;
    const b = candidate(point),
      result = check(b);
    if (!result.ok) {
      actions.toast(checkMessage(result), true);
      arm();
      return;
    }
    const saved = await saveStandalone(state, actions, b);
    if (!saved) {
      if (!finished) arm();
      return;
    }
    stop();
    actions.toast(moving ? 'Building updated.' : 'Building placed.');
    if (!moving) askBuildingRoad(state, actions, b.id);
    events.done?.(b);
  }
  function stop(): void {
    if (finished) return;
    finished = true;
    map!.removeEventListener('pointermove', onMove);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('v2-edit-mode', onMode);
    // Only our own map click: another tool may have taken it meanwhile.
    if (pending && state.pendingSettlement === pending) state.pendingSettlement = undefined;
    state.selectionOutline.set(undefined);
    if (active === controller) active = undefined;
  }
  function cancel(silent = false): void {
    if (finished) return;
    stop();
    if (!silent) actions.toast('Building placement cancelled.');
    events.done?.(undefined);
  }
  const controller = { cancel };
  active = controller;
  map.addEventListener('pointermove', onMove);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('v2-edit-mode', onMode);
  arm();
  if (moving) {
    last = draft.center;
    preview();
  }
  actions.toast(handheldDevice() ? 'Tap the map to place the building, or tap Cancel.' : 'Click on the map to place the building. R / Shift+R turn it, Esc cancels.');
}

/** Puts the recipe's standalone buildings back on a map that does not show them (a land-use rerun replaced the farms,
 * an older save). Runs after every world update, as one direct edit once the page is idle. */
export function mountStandaloneSync(state: PageState, actions: PageActions): void {
  const updateWorld = actions.updateWorld;
  let timer: ReturnType<typeof setTimeout> | undefined,
    tries = 0;
  const sync = (): void => {
    timer = undefined;
    const world = state.world;
    if (!world || state.previewBase || active) return;
    const list = standaloneBuildingsOf(state.settings);
    if (!standaloneOutOfSync(world, list)) {
      tries = 0;
      return;
    }
    if (state.busy) {
      if (++tries <= 120) timer = setTimeout(sync, 1000);
      return;
    }
    tries = 0;
    actions.applyDirectMapEdit(withStandaloneBuildings(world, list)).catch(error => actions.log(`Standalone buildings not restored: ${String(error instanceof Error ? error.message : error)}`));
  };
  actions.updateWorld = (keepInspector?: boolean) => {
    updateWorld(keepInspector);
    if (timer === undefined) timer = setTimeout(sync, 0);
  };
}
