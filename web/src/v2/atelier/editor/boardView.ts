/** The 2D plan: what a gesture on it changes, and what it shows. */
import { distToSeg } from '../../../gen/geo/poly';
import { PARTITION } from '../../interiors/contract';
import { insideRing } from '../../interiors/walls';
import { displayRoutes } from '../accessGraph';
import { createBoard } from '../board';
import { fr, t } from '../catalogue';
import { commands } from '../controls';
import { roomAt } from '../editGeometry';
import { editPlan } from '../edit';
import { setFacade } from '../facade';
import { drawWall } from '../looseWalls';
import { repairPartitions } from '../joinAccess';
import { journey } from '../joinReview';
import { connect, incoming } from '../planOpenings';
import { refurnish } from '../roomEdit';
import { addShape, changeShape, pickRoom, roofMembers, setTool } from './edits';
import { help, planCanvas, safely, tell } from './page';
import { undecorate, update } from './planning';
import { refresh } from './refresh';
import { current, doc, floor, ground, plotOf } from './session';
import { state } from './state';
import { labelButton, upperButton } from './toolbar';

export const board = createBoard(planCanvas, {
  select(id, additive) {
    if (state.roofMode) {
      const ids = id ? roofMembers([id]) : [];
      state.roofSelection = additive && id ? (state.roofSelection.includes(id) ? state.roofSelection.filter(x => !ids.includes(x)) : [...state.roofSelection, ...ids]) : ids;
      current().selected = state.roofSelection[0];
    } else current().selected = id;
    refresh();
  },
  draw(shape) {
    safely(() => addShape(shape));
  },
  change(id, shape) {
    safely(() => changeShape(id, shape));
  },
  entrance(at) {
    if (current().level !== ground() || floor().fixed) return tell(t('Sélectionnez un rez-de-chaussée déverrouillé.', 'Select an unlocked ground floor.'));
    update(d => (d.entrance = at));
    setTool('select');
  },
  edit(kind, from, to) {
    if (!state.plan || state.busy) return false;
    const i = current().level,
      previous = state.plan,
      storey = previous.storeys[i];
    if (kind === 'pickRoom') {
      const index = roomAt(storey.rooms, from);
      const item = storey.furniture?.reduce((picked, f, i) => (insideRing(f.outline, from) ? i : picked), -1);
      pickRoom(index, item !== undefined && item >= 0 ? item : undefined);
      return true;
    }
    try {
      const loose = floor().looseWalls ?? [];
      if (kind === 'erase') {
        const hit = loose.findIndex(w => distToSeg(from, w.a, w.b) <= Math.max(0.13, (storey.partition ?? PARTITION) / 2));
        if (hit >= 0)
          return update((_, l) => {
            l.looseWalls!.splice(hit, 1);
          });
      }
      const wall = kind === 'drawWall' ? drawWall(previous, i, loose, from, to, fr) : undefined;
      const revised = wall?.plan ?? (kind === 'window' && state.wholeFacade ? setFacade(previous, i, from, state.facadeCount, state.options.width, fr) : editPlan(previous, i, kind, from, to, state.options));
      const notes: string[] = [];
      if (revised.storeys[i].rooms.length > storey.rooms.length) {
        // Reuse MU's access repair without creating a new exterior door or deleting any fitting.
        const split = (revised.storeys[i] = structuredClone(revised.storeys[i]));
        const landings = incoming(revised.storeys, i, ground());
        if (split.checkedAccess) {
          if (wall) split.looseWalls = wall.walls;
          const repair = repairPartitions(split, i - ground(), landings);
          revised.storeys[i] = repair.storey;
          if (repair.missed) state.showAccess = true;
        } else if (!connect(split, i === ground(), true, true, landings)) notes.push(t('Vérifiez les accès après la division. Ajoutez une porte ou un escalier.', 'Check access after splitting. Add a door or stairs.'));
        state.selectedItem = undefined;
      }
      if (kind === 'room') {
        revised.storeys[i] = structuredClone(revised.storeys[i]);
        notes.push(...refurnish(revised.storeys[i], roomAt(storey.rooms, from), doc().seed + i));
      }
      if (revised.storeys[i].rooms.length > storey.rooms.length) {
        state.selectedRoom = revised.storeys[i].rooms.length - 1;
        state.tool = 'pickRoom';
      } else state.selectedRoom = undefined;
      return update((d, l) => {
        if (wall) l.looseWalls = wall.walls;
        revised.storeys.forEach((s, j) => {
          if ((wall && i === j) || JSON.stringify(s) !== JSON.stringify(previous.storeys[j])) d.levels[j].fixed = undecorate(d.levels[j], s);
        });
      }, notes);
    } catch (e) {
      tell(e);
      return false;
    }
  },
  hint(text) {
    help.textContent = text || commands[state.tool][1];
  },
});

/** The route drawn on the plan for the chosen room. */
export function chosenJourney() {
  const index = current().level;
  if (state.pendingJoin || !state.plan?.storeys[index]?.checkedAccess || !state.showAccess || !state.layout || state.tool !== 'pickRoom') return;
  const { nodes, floors } = displayRoutes(state.plan, ground());
  const target = floors[index][state.selectedRoom ?? -1];
  return (
    target &&
    journey(
      state.plan,
      target,
      nodes.find(n => n.level + '/' + n.index === state.routeStart),
    )
  );
}
// Changes confined to the plan must not rebuild the exterior or invalidate its shadow map.
export function refreshBoard() {
  upperButton.setAttribute('aria-pressed', String(state.ghostAbove));
  labelButton.setAttribute('aria-pressed', String(state.labels));
  board.update({
    design: doc(),
    plot: plotOf(current()),
    level: current().level,
    selected: state.layout ? undefined : current().selected,
    selectedRoom: state.selectedRoom,
    selectedItem: state.selectedItem,
    ghostAbove: state.ghostAbove,
    roofMode: state.roofMode,
    roofSelection: state.roofSelection,
    plan: state.plan,
    tool: state.tool,
    snap: state.snap,
    labels: state.labels,
    access: state.showAccess,
    french: fr,
    journey: state.inspectedJourney,
    blockedAddition: state.pendingJoin?.report.added,
    freeThreshold: state.pendingJoin?.advice.hint,
    doorWidth: state.options.width,
    changedDoors: state.lastJoin?.level === current().level && !state.showAccess && !state.roofMode ? state.lastJoin.doors : undefined,
  });
}
