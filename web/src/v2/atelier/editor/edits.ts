/** Commands on floors, volumes and roofs, and the modes that go with them. */
import { detached } from '../annex';
import { addBasement } from '../basement';
import { t } from '../catalogue';
import { area } from '../geometry';
import { footprint } from '../planFootprint';
import { members } from '../roofLayer';
import { exposedIds, roofLevel, setProfile } from '../roofTarget';
import { drawSurface } from '../surfaces';
import type { Tool } from '../tools';
import type { Part, Shape } from '../types';
import { duplicateFloor, inheritRoof, raiseVolume, upperFloor } from '../volumes';
import { board } from './boardView';
import { panel, tell } from './page';
import { cancelPreview, update } from './planning';
import { refresh } from './refresh';
import { below, chosen, current, doc, floor, ground, title } from './session';
import { state } from './state';

export function pickRoom(id: number, item?: number) {
  state.selectedItem = item;
  state.selectedRoom = id < 0 ? undefined : id;
  panel.scrollTop = 0;
  refresh();
}
export function setTool(next: Tool) {
  state.annexTool = false;
  board.cancel();
  if (next !== 'pickRoom') state.selectedRoom = undefined;
  state.tool = next;
  refresh();
}
export function addShape(shape: Shape, moving?: Part) {
  update((_, l, s) => {
    const op = moving ? 'add' : state.operation;
    const result = drawSurface(l.parts, shape, op, s.selected, moving);
    if (!result) {
      throw Error(op === 'add' ? t('La surface est entièrement occupée par les autres corps.', 'The other bodies already cover the entire surface.') : t('Vérifiez le recouvrement et la surface restante.', 'Check the overlap and remaining area.'));
    }
    if (!moving && s.level > (s.design.basements ?? 0) && (op === 'add' || op === 'overlay' || !l.parts.length)) {
      for (const body of result.parts) {
        if (op === 'add' ? !l.parts.includes(body) : body.id === result.selected) inheritRoof(body, s.design.levels[s.level - 1]);
      }
    }
    l.parts = result.parts;
    s.selected = result.selected;
    if (state.annexTool && !moving && s.level === (s.design.basements ?? 0)) {
      const p = l.parts.find(p => p.id === result.selected);
      if (!p || !detached(p, footprint(l).land) || Math.abs(area(p) - area(shape)) > 1e-6) throw Error(t('Laissez un espace libre autour de la dépendance. Utilisez Ajouter pour une aile attenante.', 'Leave open space around the outbuilding. Use Add for an attached wing.'));
      p.annexUse = state.annexUse;
    }
  });
}
export function changeShape(id: string, shape: Shape) {
  const moving = floor().parts.find(p => p.id === id);
  if (moving) addShape(shape, moving);
}
export function remove() {
  if (state.layout || state.roofMode || !chosen()) return;
  update((_, l, s) => {
    l.parts = l.parts.filter(p => p.id !== s.selected);
    s.selected = undefined;
  });
}
export function go(i: number) {
  if (state.joining && i !== current().level) cancelPreview();
  if (state.pendingJoin && state.pendingJoin.report.level !== i) state.pendingJoin = undefined;
  board.cancel();
  current().level = i;
  state.selectedItem = undefined;
  state.annexTool = false;
  if (state.tool === 'entrance' && i !== ground()) state.tool = 'select';
  current().selected = doc().levels[i].parts[0]?.id;
  if (below()) {
    state.roofMode = false;
    if (state.tool === 'entrance') state.tool = 'select';
    if (state.tool === 'window') state.tool = 'pickRoom';
    state.cut = true;
  } else state.cut = state.layout;
  state.selectedRoom = undefined;
  if (state.roofMode) selectExposed();
  panel.scrollTop = 0;
  refresh();
}
export function excavate(id?: string) {
  if (
    !update((d, _, s) => {
      addBasement(d, id);
      s.level = 0;
      s.selected = d.levels[0].parts[0]?.id;
    })
  )
    return;
  changeMode(true);
  board.fit();
}
export function ascend(copy: 'empty' | 'selected' | 'all', count = 1) {
  if (below()) return;
  if (
    !update((d, l, s) => {
      if (copy === 'selected') {
        for (let i = 0; i < count; i++) {
          s.selected = raiseVolume(d, s.level, s.selected).id;
          s.level++;
        }
        return;
      }
      const upper = copy === 'all' ? duplicateFloor(l) : upperFloor(l);
      if (copy === 'all') {
        delete upper.layout;
        delete upper.looseWalls;
        delete upper.extend;
      }
      d.levels.splice(++s.level, 0, upper);
      s.selected = upper.parts[0]?.id;
    })
  )
    return;
  if (copy !== 'empty') {
    changeMode(true);
    board.fit();
  } else resetVolumeTools();
}
export function resetVolumeTools() {
  state.layout = state.roofMode = false;
  state.roofSelection = [];
  state.selectedRoom = undefined;
  state.tool = 'select';
  state.annexTool = false;
  state.operation = 'add';
  state.cut = false;
  refresh();
}
export function deleteLevel() {
  if (ground() && current().level === ground()) return tell(t('Conservez le RDC tant que le bâtiment comporte des caves.', 'Keep the ground floor while the building has cellars.'));
  if (doc().levels.length < 2 || !confirm(t('Supprimer ce niveau et son plan ?', 'Delete this floor and its layout?'))) return;
  update((d, _, s) => {
    if (s.level < (d.basements ?? 0)) d.basements = (d.basements ?? 0) - 1;
    d.levels.splice(s.level, 1);
    s.level = Math.min(s.level, d.levels.length - 1);
    s.selected = d.levels[s.level].parts[0]?.id;
  });
}
export function roofMembers(ids: string[]) {
  return members(floor(), ids).map(p => p.id);
}
function selectExposed() {
  const ids = exposedIds(doc(), current().level);
  const id = ids.find(k => k === current().selected) ?? ids[0];
  state.roofSelection = id ? roofMembers([id]) : [];
  current().selected = id;
}
export function changeRoof(patch: Partial<Part>) {
  const ids = state.roofMode ? state.roofSelection : current().selected ? roofMembers([current().selected!]) : [];
  if (state.roofMode && !ids.length) return;
  if (state.roofMode) state.cut = false;
  update((_, l) => {
    for (const p of l.parts)
      if (!ids.length || ids.includes(p.id)) {
        if (patch.roof) setProfile(p, patch.roof);
        else Object.assign(p, patch);
      }
  });
  refresh();
}
export function changeMode(inside: boolean, roofs = false, next: Tool = inside ? 'pickRoom' : 'select') {
  state.selectedRoom = undefined;
  state.selectedItem = undefined;
  state.roofMode = roofs;
  panel.scrollTop = 0;
  state.roofSelection = [];
  if (roofs) {
    const target = roofLevel(doc(), current().level);
    if (target >= 0 && target !== current().level) {
      current().level = target;
      current().selected = undefined;
      tell(t('Toiture visible · ', 'Exposed roof · ') + title(target));
    }
    selectExposed();
  }
  state.layout = inside;
  state.cut = inside || below();
  setTool(next);
}
