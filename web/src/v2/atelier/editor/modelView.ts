/** The 3D view: picking rooms and volumes, and the handle that raises a volume. */
import { insideRing } from '../../interiors/walls';
import { t } from '../catalogue';
import { el } from '../controls';
import { createScene } from '../scene';
import type { Level, Point } from '../types';
import { volumeLift } from '../volumes';
import { pickRoom, roofMembers } from './edits';
import { panel, safely, viewBox, volume } from './page';
import { update } from './planning';
import { refresh } from './refresh';
import { below, current, doc, floor } from './session';
import { state } from './state';
import { roofModeForView } from './toolbar';

let raising: { frame?: number; previewed?: boolean; start: number; height: number; current: number; px: number; level: Level; part?: string } | undefined;
let liftBody: string | undefined;
let pixelsPerMetre = 30;
export const lift = el('button', 'lift');
lift.type = 'button';
lift.hidden = true;
viewBox.append(lift);
volume.addEventListener('pointerdown', e => {
  state.pickStart = ((state.tool === 'pickRoom' && state.cut) || (state.tool === 'select' && !state.cut)) && e.isPrimary && e.button === 0 ? e : undefined;
});
volume.addEventListener('pointermove', e => {
  if (state.pickStart && Math.hypot(e.clientX - state.pickStart.clientX, e.clientY - state.pickStart.clientY) > 4) state.pickStart = undefined;
});
volume.addEventListener('pointerup', e => {
  const project = state.projectRoom;
  if (!project || !state.plan || !state.pickStart || state.pickStart.pointerId !== e.pointerId || state.busy) return;
  state.pickStart = undefined;
  const rect = volume.getBoundingClientRect();
  const at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  if (state.tool === 'select' && !state.cut) {
    const hit = state.scene?.pick(at, state.roofMode);
    if (!hit) return;
    const additive = e.shiftKey && hit.level === current().level;
    current().level = hit.level;
    current().selected = hit.id;
    if (state.roofMode) {
      const ids = roofMembers([hit.id]);
      state.roofSelection = additive ? (state.roofSelection.includes(hit.id) ? state.roofSelection.filter(x => !ids.includes(x)) : [...state.roofSelection, ...ids]) : ids;
      current().selected = state.roofSelection[0];
    }
    panel.scrollTop = 0;
    refresh();
    return;
  }
  if (state.tool !== 'pickRoom' || !state.cut) return;
  const height = doc()
    .levels.slice(0, current().level)
    .reduce((sum, l) => sum + l.height, 0.15);
  pickRoom(
    state.plan.storeys[current().level].rooms.findIndex(({ outline }) =>
      insideRing(
        outline.map(p => {
          const [x, y] = project(p, height);
          return { x, y };
        }),
        at,
      ),
    ),
  );
});
safely(() => {
  state.scene = createScene(volume, placeLift, ready => {
    lift.hidden = true;
    lost.hidden = ready;
  });
});
const lost = el('p', 'no3d', t('Aperçu 3D interrompu par la carte graphique. Il revient dès qu’elle répond.', '3D preview interrupted by the graphics card. It returns as soon as the card responds.'));
lost.hidden = true;
viewBox.append(lost);
export function placeLift(project: (p: Point, height: number) => [number, number]) {
  state.projectRoom = project;
  if (below() || state.layout || state.roofMode || state.cut || state.busy || state.plan?.storeys[current().level]?.wall === 0) {
    lift.hidden = true;
    return;
  }
  const l = floor();
  const target = volumeLift(doc(), current().level, current().selected);
  if (!target) {
    lift.hidden = true;
    return;
  }
  liftBody = target.part;
  const body = l.parts.find(p => p.id === liftBody);
  const height = raising?.current ?? (body ? (body.extra ?? 0) : l.height);
  const eave = doc()
    .levels.slice(0, current().level)
    .reduce((sum, level) => sum + level.height, 0.15);
  const top = eave + (body ? l.height + height : height + (l.parts[0].extra ?? 0));
  const corners = target.points.map(p => ({ p, at: project(p, top) })).filter(a => a.at.every(Number.isFinite));
  const anchor = corners.sort((a, b) => b.at[0] - a.at[0])[0];
  if (!anchor) {
    lift.hidden = true;
    return;
  }
  const [x, y] = anchor.at;
  pixelsPerMetre = Math.max(15, Math.abs(y - project(anchor.p, top - 1)[1]));
  lift.style.left = Math.max(4, Math.min(volume.clientWidth - 80, x + 6)) + 'px';
  lift.style.top = Math.max(50, Math.min(volume.clientHeight - 44, y - 16)) + 'px';
  lift.title = body ? t('Glissez verticalement pour surélever ce corps', 'Drag vertically to extend these walls') : t('Glissez verticalement pour régler la hauteur du niveau', 'Drag vertically to set the floor height');
  lift.textContent = (body ? '↕ +' : '↕ ') + height.toFixed(1) + ' m';
  lift.hidden = false;
}
function liftHeight(l: Level, id?: string): number {
  return id ? (l.parts.find(p => p.id === id)?.extra ?? 0) : l.height;
}
function setLiftHeight(l: Level, height: number, id?: string): void {
  if (!id) {
    l.height = height;
    return;
  }
  const body = l.parts.find(p => p.id === id);
  if (!body) return;
  if (height) body.extra = height;
  else delete body.extra;
}
function clampLiftHeight(height: number, id?: string): number {
  return Math.min(id ? 60 : 15, Math.max(id ? 0 : 2.2, Math.round(height * 10) / 10));
}
lift.onpointerdown = e => {
  if (!state.plan || state.busy || e.button !== 0) return;
  lift.setPointerCapture(e.pointerId);
  const height = liftHeight(floor(), liftBody);
  raising = { start: e.clientY, height, current: height, level: floor(), part: liftBody, px: pixelsPerMetre };
};
lift.onpointermove = e => {
  const drag = raising;
  if (!drag || !state.scene || !state.plan || drag.level !== floor()) return;
  const h = clampLiftHeight(drag.height + (drag.start - e.clientY) / drag.px, drag.part);
  if (h === drag.current) return;
  drag.current = h;
  if (drag.frame !== undefined) return;
  drag.frame = requestAnimationFrame(() => {
    drag.frame = undefined;
    if (raising !== drag || !state.scene || !state.plan || drag.level !== floor()) return;
    const preview = { ...doc(), levels: [...doc().levels] };
    drag.previewed = true;
    const raised = structuredClone(drag.level);
    setLiftHeight(raised, drag.current, drag.part);
    preview.levels[current().level] = raised;
    state.scene.update(preview, state.plan, state.cut ? current().level : -1, undefined, state.detail !== 'editing', state.detail === 'ultra', roofModeForView());
  });
};
lift.onpointerup = () => {
  const drag = raising;
  if (drag?.frame !== undefined) cancelAnimationFrame(drag.frame);
  raising = undefined;
  if (drag?.level === floor() && drag.current !== drag.height) update((_, l) => setLiftHeight(l, drag.current, drag.part));
  else if (drag?.previewed) refresh();
};
lift.onlostpointercapture = () => {
  if (raising) {
    if (raising.frame !== undefined) cancelAnimationFrame(raising.frame);
    raising = undefined;
    refresh();
  }
};
lift.onkeydown = e => {
  if (state.busy || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  const id = liftBody;
  const h = clampLiftHeight(liftHeight(floor(), id) + (e.key === 'ArrowUp' ? 0.1 : -0.1), id);
  update((_, l) => setLiftHeight(l, h, id));
};
if (!state.scene) viewBox.append(el('p', 'no3d', t('Aperçu 3D indisponible. Le plan reste modifiable.', '3D unavailable. You can still edit the plan.')));
