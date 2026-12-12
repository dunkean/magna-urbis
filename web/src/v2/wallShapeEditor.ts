/**
 * The wall shape tool of the 2D map: one circuit's curtain vertices and land gates, edited on the overlay layer of the
 * outline editor (contourEditor.ts: same SVG layer, colours and handles), then validated into the circuit's
 * `WallOverride` (`path`, `gates`) and its town rebuilt. Cancel leaves the recipe and the map unchanged.
 *
 * Curtain: drag a vertex, double-click the curtain to add one, right-click or Delete to remove one (three stay).
 * Gates: drag a marker along the curtain, Shift+click the curtain (or "Add gate" then a click) to add one, right-click
 * or Delete to remove one; the P badge of a marker turns a gate into a postern and back.
 */
import type { World } from '../gen/types';
import type { View } from '../render/view';
import { screenToWorld } from '../render/view';
import { registerMessages, translate, onLanguageChange } from './i18n';
import { pickRadius } from './pickRadius';
import { handheldDevice } from '../../../rust/bridge/deviceClass';
import { addGate, editableWalls, gatesChanged, insertVertex, moveGate, moveVertex, nearestOnRing, removeGate, removeVertex, ringChanged, toggleGateKind, wallShapeTarget, type WallShape, type WallShapeTarget, type XY } from './wallShape';

const copy = (en: string, fr: string) => {
  registerMessages({ [en]: { en, fr } });
  return en;
};
const T = {
  tool: copy('Wall', 'Enceinte'),
  toolTitle: copy('Edit wall shape and gates', 'Modifier le tracé et les portes d’une enceinte'),
  pick: copy('Choose a wall on the map.', 'Choisissez une enceinte sur la carte.'),
  hint: copy(
    'Drag a point or a gate. Double-click the wall to add a point, Shift+click to add a gate. Right-click or Delete removes the selection. P turns a gate into a postern.',
    'Faites glisser un point ou une porte. Double-cliquez l’enceinte pour ajouter un point, Maj+clic pour ajouter une porte. Clic droit ou Suppr retire la sélection. P change une porte en poterne.',
  ),
  touchHint: copy(
    'Drag a point or a gate. Double-tap the wall to add a point; Add gate, then tap the wall, to add a gate. The − button removes the selection. P turns a gate into a postern.',
    'Faites glisser un point ou une porte. Touchez deux fois l’enceinte pour ajouter un point ; Ajouter une porte, puis touchez l’enceinte, pour ajouter une porte. Le bouton − retire la sélection. P change une porte en poterne.',
  ),
  adding: copy('Click the wall where the new gate opens.', 'Cliquez l’enceinte à l’endroit de la nouvelle porte.'),
  validate: copy('Validate wall edits', 'Valider les modifications de l’enceinte'),
  cancel: copy('Cancel', 'Annuler'),
  addGate: copy('Add gate', 'Ajouter une porte'),
  undo: copy('Undo wall edit', 'Annuler la modification de l’enceinte'),
  redo: copy('Redo wall edit', 'Rétablir la modification de l’enceinte'),
  remove: copy('Delete selection', 'Supprimer la sélection'),
  postern: copy('Postern', 'Poterne'),
  posternToggle: copy('Postern: a narrow passage for people on foot', 'Poterne : un passage étroit pour les piétons'),
  minimum: copy('A wall keeps at least three points.', 'Une enceinte garde au moins trois points.'),
  point: copy('Point selected', 'Point sélectionné'),
  gate: copy('Gate selected', 'Porte sélectionnée'),
  unchanged: copy('No change to apply.', 'Aucune modification à appliquer.'),
  gone: copy('The wall is no longer on the map.', 'L’enceinte n’est plus sur la carte.'),
};

export interface WallShapeEditorHost {
  map: HTMLElement;
  toolbar: HTMLElement;
  getView(): View;
  /** The overlay maps the map through the top view: the tool is off while the camera is tilted or turned. */
  topView(): boolean;
  busy(): boolean;
  /** The editable map; undefined under a terrain preview. */
  world(): World | undefined;
  toast(message: string, error?: boolean): void;
  /** Writes the draft into the circuit's override and rebuilds its town; false when it changes nothing. */
  commit(target: WallShapeTarget, draft: WallShape): Promise<boolean>;
}
type Selection = { kind: 'vertex' | 'gate'; index: number } | undefined;
type Drag = { pointer: number; start: XY; kind: 'vertex' | 'gate' | 'curtain'; index: number; base: WallShape; origin: XY; moved: boolean };

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Record<string, string | number>) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};
const closed = (ring: readonly XY[]) => (ring.length ? 'M' + ring.map(p => `${p.x},${p.y}`).join('L') + 'Z' : '');

export function mountWallShapeEditor(host: WallShapeEditorHost) {
  let open = false,
    target: WallShapeTarget | undefined,
    draft: WallShape | undefined,
    selection: Selection,
    adding = false,
    feedback = '',
    drag: Drag | undefined,
    tap: { time: number; point: XY } | undefined,
    frame = 0,
    lastBox = '';
  const past: WallShape[] = [],
    future: WallShape[] = [];
  const touch = handheldDevice();
  // The outline editor's layer class gives the same stacking, pointer and cursor rules.
  const layer = document.createElementNS(NS, 'svg');
  layer.classList.add('v2-contour-overlay', 'v2-wall-overlay');
  layer.setAttribute('preserveAspectRatio', 'none');
  layer.toggleAttribute('hidden', true);
  host.map.append(layer);
  const panel = document.createElement('div');
  panel.className = 'v2-contour-session v2-wall-session glass';
  panel.hidden = true;
  const validate = document.createElement('button'),
    cancel = document.createElement('button'),
    add = document.createElement('button'),
    undo = document.createElement('button'),
    redo = document.createElement('button'),
    hint = document.createElement('p'),
    message = document.createElement('p');
  for (const b of [validate, cancel, add, undo, redo]) b.type = 'button';
  validate.className = 'primary';
  validate.dataset.wallValidate = '';
  cancel.dataset.wallCancel = '';
  add.dataset.wallAddGate = '';
  undo.dataset.wallUndo = '';
  redo.dataset.wallRedo = '';
  message.dataset.wallFeedback = '';
  message.setAttribute('role', 'status');
  message.setAttribute('aria-live', 'polite');
  const row = document.createElement('div');
  row.append(cancel, add, undo, redo);
  panel.append(validate, row, hint, message);
  (host.map.parentElement?.querySelector('.map-bottom') ?? host.map.parentElement)?.append(panel);
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.wallTool = '';
  host.toolbar.append(button);
  const styles = document.createElement('style');
  styles.textContent = `.v2-wall-overlay [data-wall-role]{pointer-events:all;cursor:move}.v2-wall-overlay [data-wall-role=curtain],.v2-wall-overlay [data-wall-role=pick]{pointer-events:stroke;cursor:pointer}.v2-wall-overlay[data-adding=true] [data-wall-role=curtain]{cursor:crosshair}.v2-wall-overlay [role=button]{cursor:pointer}.v2-wall-session>div{flex-wrap:wrap}.v2-wall-session>div button{font-size:11px;padding:5px 7px}[data-wall-tool][aria-pressed=true],[data-wall-add-gate][aria-pressed=true]{border-color:#dcb86f;background:#665435;color:#ffdc93}`;
  document.head.append(styles);

  const point = (x: number, y: number): XY => {
    const r = host.map.getBoundingClientRect(),
      [px, py] = screenToWorld(host.getView(), r.width, r.height, x - r.left, y - r.top);
    return { x: px, y: py };
  };
  const say = (text: string) => {
    feedback = translate(text);
    message.textContent = feedback;
  };
  const changed = () => !!target && !!draft && (ringChanged(target.source.ring, draft.ring) || gatesChanged(target.source.gates, draft.gates));
  function edit(next: WallShape | undefined, nextSelection: Selection = selection) {
    if (!draft || !next) return;
    past.push(draft);
    if (past.length > 100) past.shift();
    future.length = 0;
    draft = next;
    selection = nextSelection;
    draw();
  }
  function history(redoing = false) {
    const from = redoing ? future : past,
      to = redoing ? past : future,
      entry = from.pop();
    if (!entry || !draft) return;
    to.push(draft);
    draft = entry;
    selection = undefined;
    say(redoing ? T.redo : T.undo);
    draw();
  }
  function removeSelection() {
    if (!draft || !selection) return;
    if (selection.kind === 'gate') {
      edit(removeGate(draft, selection.index), undefined);
      return;
    }
    const next = removeVertex(draft, selection.index);
    if (!next) say(T.minimum);
    edit(next, undefined);
    draw();
  }
  function syncUI() {
    const busy = host.busy();
    button.textContent = translate(T.tool);
    button.title = translate(T.toolTitle);
    button.setAttribute('aria-label', translate(T.toolTitle));
    button.disabled = busy || !host.world() || !host.topView();
    button.setAttribute('aria-pressed', String(open));
    panel.hidden = !open;
    validate.textContent = translate(T.validate);
    validate.disabled = busy || !target;
    cancel.textContent = translate(T.cancel);
    add.textContent = '+ ' + translate(T.addGate);
    add.disabled = busy || !target;
    add.setAttribute('aria-pressed', String(adding));
    undo.textContent = '↶';
    undo.title = translate(T.undo);
    undo.setAttribute('aria-label', translate(T.undo));
    undo.disabled = busy || !past.length;
    redo.textContent = '↷';
    redo.title = translate(T.redo);
    redo.setAttribute('aria-label', translate(T.redo));
    redo.disabled = busy || !future.length;
    hint.textContent = translate(!target ? T.pick : adding ? T.adding : touch ? T.touchHint : T.hint);
    message.textContent = feedback;
    message.hidden = !feedback;
    layer.setAttribute('data-adding', String(adding));
  }
  /** A round button beside a handle, in screen pixels (`dx`, `dy`) from the world point `at`. */
  function badge(at: XY, dx: number, dy: number, role: string, label: string, icon: SVGElement, attrs: Record<string, string | number> = {}) {
    const s = host.getView().scale,
      g = svg('g', { transform: `translate(${at.x + dx / s} ${at.y + dy / s}) scale(${1 / s})`, 'data-wall-role': role, role: 'button', tabindex: 0, 'aria-label': translate(label), ...attrs });
    const title = svg('title', {});
    title.textContent = translate(label);
    g.append(svg('circle', { r: 11, fill: '#fff5dd', stroke: '#8a6a2c', 'stroke-width': 1.5 }), icon, title);
    return g;
  }
  function draw() {
    if (!open) return;
    const s = host.getView().scale,
      nodes: SVGElement[] = [];
    if (!target || !draft) {
      // Pick mode: every editable circuit, the one under the pointer chosen on press.
      for (const wall of editableWalls(host.world())) {
        nodes.push(svg('path', { d: closed(wall.source.ring), fill: 'none', stroke: '#e7b950', 'stroke-width': 2, 'stroke-dasharray': '7 5', 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }));
        nodes.push(svg('path', { d: closed(wall.source.ring), fill: 'none', stroke: 'transparent', 'stroke-width': 16, 'vector-effect': 'non-scaling-stroke', 'data-wall-role': 'pick', 'data-town': wall.town, 'data-key': wall.key }));
      }
    } else {
      nodes.push(svg('path', { d: closed(draft.ring), fill: '#e3b65b22', stroke: 'none', 'pointer-events': 'none' }));
      if (ringChanged(target.source.ring, draft.ring)) nodes.push(svg('path', { d: closed(target.source.ring), fill: 'none', stroke: '#fff5dd', 'stroke-width': 1.5, 'stroke-dasharray': '6 4', 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }));
      nodes.push(svg('path', { d: closed(draft.ring), fill: 'none', stroke: '#e7b950', 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke', 'pointer-events': 'none' }));
      nodes.push(svg('path', { d: closed(draft.ring), fill: 'none', stroke: 'transparent', 'stroke-width': 16, 'vector-effect': 'non-scaling-stroke', 'data-wall-role': 'curtain' }));
      draft.ring.forEach((p, i) => {
        const chosen = selection?.kind === 'vertex' && selection.index === i;
        nodes.push(svg('circle', { cx: p.x, cy: p.y, r: (chosen ? 7 : 5) / s, fill: chosen ? '#e7b950' : '#fff5dd', stroke: '#8a6a2c', 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', 'data-wall-role': 'vertex', 'data-index': i, 'data-selected': String(chosen) }));
      });
      draft.gates.forEach((gate, i) => {
        const chosen = selection?.kind === 'gate' && selection.index === i,
          hit = nearestOnRing(draft!.ring, gate.at),
          a = draft!.ring[hit.segment],
          b = draft!.ring[(hit.segment + 1) % draft!.ring.length],
          angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
          postern = gate.kind === 'postern',
          w = (postern ? 9 : 16) / s,
          h = (postern ? 9 : 11) / s;
        nodes.push(
          svg('rect', {
            x: gate.at.x - w / 2,
            y: gate.at.y - h / 2,
            width: w,
            height: h,
            transform: `rotate(${angle} ${gate.at.x} ${gate.at.y})`,
            fill: postern ? '#fff5dd' : '#8a6a2c',
            stroke: chosen ? '#fff2ad' : postern ? '#8a6a2c' : '#fff5dd',
            'stroke-width': chosen ? 3 : 1.5,
            'vector-effect': 'non-scaling-stroke',
            'data-wall-role': 'gate',
            'data-index': i,
            'data-gate-id': gate.id ?? '',
            'data-kind': gate.kind,
            'data-selected': String(chosen),
          }),
        );
        // The postern switch sits on the outer side of the marker's segment normal, clear of the curtain.
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1,
          nx = -(b.y - a.y) / length,
          ny = (b.x - a.x) / length,
          text = svg('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 11, 'font-weight': 700, fill: postern ? '#9c3a2a' : '#8a6a2c', 'pointer-events': 'none' });
        text.textContent = 'P';
        nodes.push(badge(gate.at, nx * 22, ny * 22, 'kind', T.posternToggle, text, { 'data-index': i, 'aria-pressed': String(postern), opacity: postern ? 1 : 0.75 }));
      });
      const chosen = selection && !drag ? (selection.kind === 'vertex' ? draft.ring[selection.index] : draft.gates[selection.index]?.at) : undefined;
      if (chosen) nodes.push(badge(chosen, 0, -28, 'delete', T.remove, svg('path', { d: 'M-5 0H5', stroke: '#333', fill: 'none', 'stroke-width': 1.5, 'pointer-events': 'none' })));
    }
    layer.replaceChildren(...nodes);
    syncUI();
  }
  function follow() {
    if (!open) return;
    const v = host.getView(),
      w = host.map.clientWidth,
      h = host.map.clientHeight,
      box = `${v.cx - w / 2 / v.scale} ${v.cy - h / 2 / v.scale} ${w / v.scale} ${h / v.scale}`;
    if (box !== lastBox) {
      lastBox = box;
      layer.setAttribute('viewBox', box);
      draw();
    }
    frame = requestAnimationFrame(follow);
  }
  function choose(town: string, key: string): boolean {
    const found = wallShapeTarget(host.world(), town, key);
    if (!found) return false;
    target = found;
    draft = structuredClone(found.source);
    selection = undefined;
    adding = false;
    past.length = future.length = 0;
    feedback = '';
    return true;
  }
  /** Opens the tool: on the circuit `key` of `town`, else in pick mode. */
  function start(town?: string, key?: string): boolean {
    if (host.busy() || !host.world() || !host.topView()) return false;
    if (town !== undefined && key !== undefined && !wallShapeTarget(host.world(), town, key)) return false;
    // Open before the mode event, so the editing bar names this session (its Finish validates it).
    open = true;
    target = draft = undefined;
    selection = undefined;
    adding = false;
    past.length = future.length = 0;
    feedback = '';
    if (town !== undefined && key !== undefined) choose(town, key);
    window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'walls' }));
    layer.toggleAttribute('hidden', false);
    lastBox = '';
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(follow);
    draw();
    return true;
  }
  /** Ends the session without writing anything. */
  function stop() {
    cancelAnimationFrame(frame);
    open = false;
    target = draft = undefined;
    selection = undefined;
    drag = undefined;
    adding = false;
    past.length = future.length = 0;
    feedback = '';
    layer.toggleAttribute('hidden', true);
    layer.replaceChildren();
    syncUI();
  }
  async function commit(): Promise<boolean> {
    if (!open || !target || !draft || host.busy()) return false;
    if (!changed()) {
      say(T.unchanged);
      stop();
      window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' }));
      return false;
    }
    const chosen = target,
      result = draft;
    stop();
    window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' }));
    try {
      return await host.commit(chosen, result);
    } catch (e) {
      host.toast(e instanceof Error ? e.message : String(e), true);
      return false;
    }
  }
  function down(e: PointerEvent) {
    if (!open || host.busy() || e.button !== 0) return;
    const element = (e.target as Element).closest('[data-wall-role]'),
      role = element?.getAttribute('data-wall-role'),
      index = Number(element?.getAttribute('data-index') ?? -1);
    if (role === 'delete' || role === 'kind') {
      e.stopPropagation();
      return;
    }
    if (!target || !draft) {
      if (role === 'pick') {
        e.stopPropagation();
        if (choose(element!.getAttribute('data-town')!, element!.getAttribute('data-key')!)) draw();
      }
      return;
    }
    const p = point(e.clientX, e.clientY);
    if (role === 'curtain' && (adding || e.shiftKey)) {
      const added = addGate(draft, p);
      adding = false;
      edit(added.shape, { kind: 'gate', index: added.index });
      say(T.gate);
      e.stopPropagation();
      return;
    }
    if (role !== 'vertex' && role !== 'gate' && role !== 'curtain') {
      // A press off the wall keeps the map's own navigation.
      if (selection) {
        selection = undefined;
        draw();
      }
      return;
    }
    if (role === 'vertex' || role === 'gate') {
      selection = { kind: role, index };
      say(role === 'vertex' ? T.point : T.gate);
    }
    drag = { pointer: e.pointerId, start: { x: e.clientX, y: e.clientY }, kind: role, index, base: draft, origin: p, moved: false };
    try {
      host.map.setPointerCapture(e.pointerId);
    } catch {}
    e.stopPropagation();
    draw();
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    e.stopPropagation();
    if (drag.kind === 'curtain') return;
    if (!drag.moved && Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) <= 3) return;
    drag.moved = true;
    const p = point(e.clientX, e.clientY);
    draft = drag.kind === 'vertex' ? moveVertex(drag.base, drag.index, p) : moveGate(drag.base, drag.index, p);
    draw();
  }
  function up(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const done = drag;
    drag = undefined;
    try {
      host.map.releasePointerCapture(e.pointerId);
    } catch {}
    e.stopPropagation();
    if (e.type === 'pointercancel') {
      if (done.moved) draft = done.base;
      draw();
      return;
    }
    if (done.moved) {
      // The drag is one undo step: from the shape before the press.
      const moved = draft!;
      draft = done.base;
      edit(moved);
      return;
    }
    if (done.kind === 'curtain') {
      const previous = tap;
      tap = { time: e.timeStamp, point: done.start };
      if (previous && e.timeStamp - previous.time < 420 && Math.hypot(previous.point.x - done.start.x, previous.point.y - done.start.y) < pickRadius(e.pointerType, 5)) {
        tap = undefined;
        const inserted = insertVertex(draft!, done.origin);
        edit(inserted.shape, { kind: 'vertex', index: inserted.index });
        say(T.point);
        return;
      }
      selection = undefined;
    }
    draw();
  }
  /** The round buttons of the handles: delete the selection, or switch a gate between gate and postern. */
  function press(element: Element | null | undefined): boolean {
    const role = element?.getAttribute('data-wall-role');
    if (role === 'delete') removeSelection();
    else if (role === 'kind' && draft) {
      const index = Number(element!.getAttribute('data-index'));
      edit(toggleGateKind(draft, index), { kind: 'gate', index });
    } else return false;
    return true;
  }
  function click(e: MouseEvent) {
    if (!open) return;
    const element = (e.target as Element).closest('[data-wall-role]');
    if (!element) return;
    e.stopPropagation();
    press(element);
  }
  function context(e: MouseEvent) {
    if (!open || !draft) return;
    const element = (e.target as Element).closest('[data-wall-role]'),
      role = element?.getAttribute('data-wall-role');
    if (role !== 'vertex' && role !== 'gate') return;
    e.preventDefault();
    e.stopPropagation();
    selection = { kind: role, index: Number(element!.getAttribute('data-index')) };
    removeSelection();
  }
  function double(e: MouseEvent) {
    if (open) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  function wheel(e: WheelEvent) {
    if (!open) return;
    const canvas = host.map.querySelector('canvas');
    if (!canvas) return;
    e.preventDefault();
    canvas.dispatchEvent(new WheelEvent('wheel', { clientX: e.clientX, clientY: e.clientY, deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, cancelable: true }));
  }
  function key(e: KeyboardEvent) {
    if (!open || e.defaultPrevented || document.querySelector('dialog[open]') || (e.target as Element)?.closest?.('input,textarea,select,[contenteditable=true]')) return;
    const consume = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (['Enter', ' '].includes(e.key) && press((e.target as Element)?.closest?.('[data-wall-role]'))) consume();
    else if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
      consume();
      history(e.key.toLowerCase() === 'y' || e.shiftKey);
    } else if (['Delete', 'Backspace'].includes(e.key) && selection) {
      consume();
      removeSelection();
    } else if (e.key === 'Escape' && (drag || selection || adding)) {
      // Escape first drops the drag, the selection or the armed gate; with none of them, the editing bar closes the tool.
      consume();
      if (drag) {
        if (drag.moved) draft = drag.base;
        drag = undefined;
      } else if (adding) adding = false;
      else selection = undefined;
      draw();
    } else if (e.key === 'Enter' && target) {
      consume();
      void commit();
    }
  }
  const mode = (e: Event) => {
    const next = (e as CustomEvent<string>).detail;
    if (next !== 'walls' && next !== 'family') stop();
  };
  host.map.addEventListener('pointerdown', down, true);
  host.map.addEventListener('pointermove', move, true);
  host.map.addEventListener('pointerup', up, true);
  host.map.addEventListener('pointercancel', up, true);
  host.map.addEventListener('click', click, true);
  host.map.addEventListener('dblclick', double, true);
  host.map.addEventListener('contextmenu', context, true);
  layer.addEventListener('wheel', wheel, { passive: false });
  window.addEventListener('keydown', key, true);
  window.addEventListener('v2-edit-mode', mode);
  button.onclick = () => {
    if (open) {
      stop();
      window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' }));
    } else start();
  };
  validate.onclick = () => void commit();
  cancel.onclick = () => {
    stop();
    window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' }));
  };
  add.onclick = () => {
    adding = !adding;
    draw();
  };
  undo.onclick = () => history();
  redo.onclick = () => history(true);
  const off = onLanguageChange(() => draw());
  syncUI();

  return {
    start,
    stop,
    /** The world changed: a session whose circuit is gone ends. */
    sync() {
      if (open && target && !wallShapeTarget(host.world(), target.town, target.key)) {
        stop();
        host.toast(translate(T.gone), true);
      }
      syncUI();
    },
    active: () => open,
    /** The open session with a draft not yet validated. */
    pending: () => open && changed(),
    /** Validates the session: writes `path` and `gates` that changed and rebuilds the town. False when nothing changed. */
    validate: commit,
    /** The session as the test hook reads it: the circuit, its draft and what Validate would write. */
    session() {
      if (!open) return undefined;
      return target && draft
        ? { town: target.town, key: target.key, ring: structuredClone(draft.ring), gates: structuredClone(draft.gates), changed: { path: ringChanged(target.source.ring, draft.ring), gates: gatesChanged(target.source.gates, draft.gates) } }
        : { picking: true };
    },
    /** Moves the gate with the engine id `id` to the curtain point nearest to `p` (one undo step), as a drag does. */
    moveGate(id: number, p: XY): boolean {
      const index = draft?.gates.findIndex(gate => gate.id === id) ?? -1;
      if (!draft || index < 0) return false;
      edit(moveGate(draft, index, p), { kind: 'gate', index });
      return true;
    },
    /** Moves curtain vertex `index` of the draft to `p` (one undo step), as a drag does. */
    moveVertex(index: number, p: XY): boolean {
      if (!draft?.ring[index]) return false;
      edit(moveVertex(draft, index, p), { kind: 'vertex', index });
      return true;
    },
    /** Adds a gate at the curtain point nearest to `p`, as Shift+click does. */
    addGate(p: XY, kind: 'gate' | 'postern' = 'gate'): boolean {
      if (!draft) return false;
      const added = addGate(draft, p, kind);
      edit(added.shape, { kind: 'gate', index: added.index });
      return true;
    },
    /** Removes the gate with the engine id `id`, or turns it into a postern and back (`toggle`). */
    gate(id: number, action: 'remove' | 'toggle'): boolean {
      const index = draft?.gates.findIndex(gate => gate.id === id) ?? -1;
      if (!draft || index < 0) return false;
      edit(action === 'remove' ? removeGate(draft, index) : toggleGateKind(draft, index), action === 'remove' ? undefined : { kind: 'gate', index });
      return true;
    },
    destroy() {
      stop();
      off();
      layer.removeEventListener('wheel', wheel);
      layer.remove();
      panel.remove();
      styles.remove();
      button.remove();
      host.map.removeEventListener('pointerdown', down, true);
      host.map.removeEventListener('pointermove', move, true);
      host.map.removeEventListener('pointerup', up, true);
      host.map.removeEventListener('pointercancel', up, true);
      host.map.removeEventListener('click', click, true);
      host.map.removeEventListener('dblclick', double, true);
      host.map.removeEventListener('contextmenu', context, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('v2-edit-mode', mode);
    },
  };
}
