/**
 * Farms and isolated buildings already on the map: moved or removed from their sheet. A generated farm becomes a land
 * edit of the recipe (landEdits.ts), taken again by the next generation of the land; a building placed by hand keeps its
 * own record and its road.
 */
import type { PageActions, PageState } from './contract';
import type { Farmstead, Polyline, Vec2, World } from '../../gen/types';
import { notePatch } from '../../render/heightPatch';
import { editFeedback } from '../editFeedback';
import { generatedFarm, landEditsMissing, landEditsOf, landEditsOn, movedFarm, nextLandEditId, withLandEdits, type LandEdit } from '../landEdits';
import { registerTexts } from '../editTexts';
import { setText } from '../i18n';
import { byHand } from '../cityCode';
import { checkStandalonePlacement, standaloneBuildingsOf, standaloneIdOf } from '../standaloneBuildings';
import { nearestOnPolyline } from '../networkEdits';
import { farmNameEntry } from '../entityFacts';
import { assignPalette, farmPaletteId } from '../buildingPalettes';
import { mountBuildingRoadChoice, nearestRoad, wayToRoad } from './buildingRoad';
import { editHistoryOf } from './editHistory';
import { checkMessage, deleteStandalone, startStandalonePlacement } from './standalonePlacement';

registerTexts(['Move', 'Remove', 'Farm moved', 'Farm removed', 'Click where the farm should stand. Esc cancels.', 'Farm moved. No road or path can reach it.']);

/** The farm sits free at `to`: dry, off the towns, the roads and the other farms. */
export function farmCheck(world: World, index: number, to: Vec2) {
  const farms = world.landuse!.farmsteads,
    farm = farms[index],
    rings = [farm.lot ?? farm.yard].map(ring => ring.map(p => ({ x: p.x - farm.pos.x, y: p.y - farm.pos.y })));
  return checkStandalonePlacement({ ...world, landuse: { ...world.landuse!, farmsteads: farms.filter((_, i) => i !== index) } }, [], { center: to, angle: 0, rings });
}
/** Where the way of a moved farm starts: its gate, or the side of the lot by the road when the gate looks away from it. */
function farmDoor(world: World, farm: Farmstead, ways: readonly Polyline[]): Vec2 {
  const gate = farm.gate ?? farm.pos,
    lot = farm.lot ?? farm.yard,
    road = nearestRoad(world, farm.pos, ways);
  if (!road) return gate;
  const side = nearestOnPolyline([...lot, lot[0]], road).point,
    far = (p: Vec2): number => Math.hypot(p.x - road.x, p.y - road.y);
  return far(gate) > far(side) + 15 ? { x: side.x, y: side.y } : gate;
}
/** The name follows its farm, and goes with it. */
function withFarmName(before: World, after: World, farm: Farmstead, to: Vec2 | undefined): World {
  const name = farmNameEntry(before, farm);
  if (!name || !after.names) return after;
  return { ...after, names: { ...after.names, entries: after.names.entries.flatMap(entry => (entry !== name ? [entry] : to ? [{ ...entry, anchor: { ...to } }] : [])) } };
}
async function apply(state: PageState, actions: PageActions, label: string, index: number, to?: Vec2): Promise<void> {
  const world = state.world,
    farm = world?.landuse?.farmsteads[index];
  if (!world || !farm || state.busy) return;
  const list = landEditsOf(state.settings, world),
    held = farm.hand ? list.find(edit => edit.id === farm.hand) : undefined,
    at = held?.farm?.at ?? { ...farm.pos };
  const run = async (): Promise<void> => {
    let drive: Vec2[] | undefined;
    if (to) {
      const moved = movedFarm(farm, to),
        ways = world.landuse!.farmsteads.flatMap((other, i) => (i !== index && other.drive.length > 1 ? [other.drive] : []));
      drive = await wayToRoad(state.settings, world, farmDoor(world, moved, ways), 'track', ways);
      if (state.world !== world) return;
    }
    const edit: LandEdit = { id: held?.id ?? nextLandEditId(list), on: landEditsOn(world), ground: [], farm: { at, ...(to ? { to } : {}), ...(drive ? { drive } : {}), ...(to ? { own: held?.farm?.own ?? generatedFarm(world, at) ?? farm } : {}) } },
      next = [...list.filter(other => other !== held), edit],
      before = state.settings.landEdits;
    // Only the old and the new place, and the way between farm and road, are drawn again.
    const edited = withLandEdits(world, next),
      after = withFarmName(world, edited, farm, to),
      own = after.landuse!.farmsteads.find(other => other.hand === edit.id),
      around = [farm, ...(own ? [own] : [])].flatMap(({ lot, yard, drive: way, buildings }) => [...(lot ?? yard), ...way, ...buildings.flat()]),
      xs = around.map(p => p.x),
      ys = around.map(p => p.y);
    if (!landEditsMissing(world, list)) notePatch(world.landuse!, after.landuse!, { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
    state.settings.landEdits = [...(before ?? []).filter(other => other.on !== edit.on), ...next];
    const palettes = state.settings.palettes,
      id = farmPaletteId(farm),
      removed = !to && palettes?.sites?.[id];
    if (removed) state.settings.palettes = assignPalette(palettes, { level: 'sites', id });
    try {
      await actions.applyDirectMapEdit(byHand(after));
    } catch (error) {
      if (removed) state.settings.palettes = palettes;
      if (before) state.settings.landEdits = before;
      else delete state.settings.landEdits;
      throw error;
    }
    actions.toast(to && !drive ? 'Farm moved. No road or path can reach it.' : label);
  };
  const history = editHistoryOf(state);
  await editFeedback.update('land', () => (history ? history.edit(label, run) : run())).catch(error => actions.toast(error instanceof Error ? error.message : String(error), true));
}
function moveFarm(state: PageState, actions: PageActions, index: number): void {
  const map = document.querySelector<HTMLElement>('#map'),
    world = state.world,
    farm = world?.landuse?.farmsteads[index];
  if (!map || !world || !farm || state.busy) return;
  window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'placement' }));
  const lot = farm.lot ?? farm.yard,
    ringsAt = (to: Vec2): Vec2[][] => [lot, ...farm.buildings].map(ring => ring.map(p => ({ x: p.x + to.x - farm.pos.x, y: p.y + to.y - farm.pos.y })));
  const onMove = (event: PointerEvent): void => {
    const r = map.getBoundingClientRect(),
      to = state.client.groundAt(event.clientX - r.left, event.clientY - r.top, r.width, r.height);
    if (to) state.selectionOutline.set(ringsAt(to), checkMessage(farmCheck(world, index, to)));
  };
  const place = (to: Vec2): void => {
    const check = farmCheck(world, index, to);
    if (state.world !== world) return stop();
    if (!check.ok) {
      actions.toast(checkMessage(check), true);
      state.pendingSettlement = place;
      return;
    }
    stop();
    void apply(state, actions, 'Farm moved', index, { x: Math.round(to.x * 10) / 10, y: Math.round(to.y * 10) / 10 });
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();
  };
  const onMode = (event: Event): void => {
    if ((event as CustomEvent<string>).detail !== 'placement') stop();
  };
  function stop(): void {
    map!.removeEventListener('pointermove', onMove);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('v2-edit-mode', onMode);
    if (state.pendingSettlement === place) state.pendingSettlement = undefined;
    state.selectionOutline.set(undefined);
  }
  state.pendingSettlement = place;
  map.addEventListener('pointermove', onMove);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('v2-edit-mode', onMode);
  actions.toast('Click where the farm should stand. Esc cancels.');
}

/** Move and Remove for the farm or isolated building `index`; the road choice for a building placed by hand. */
export function mountFarmEdit(host: HTMLElement, state: PageState, actions: PageActions, index: number): () => void {
  const farm = state.world?.landuse?.farmsteads[index],
    id = farm && standaloneIdOf(farm),
    placed = id ? standaloneBuildingsOf(state.settings).find(b => b.id === id) : undefined,
    row = document.createElement('div');
  row.className = 'entity-sheet-actions';
  const button = (text: string, name: string, run: () => unknown): void => {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'small';
    node.dataset.farmEdit = name;
    setText(node, text);
    node.onclick = () => void run();
    row.append(node);
  };
  button('Move', 'move', () => (placed ? startStandalonePlacement(state, actions, placed) : moveFarm(state, actions, index)));
  button('Remove', 'remove', () => (placed ? deleteStandalone(state, actions, placed.id) : apply(state, actions, 'Farm removed', index)));
  host.append(row);
  const undo = placed && mountBuildingRoadChoice(host, state, actions, placed.id);
  return () => {
    row.remove();
    undo?.();
  };
}
