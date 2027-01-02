import type { World, Settlement, Vec2 } from '../gen/types';
import { chooseAction } from './actionDialog';
import type { View } from '../render/view';
import type { ScreenProjection } from '../render/world/camera';
import { PALETTES } from '../render/styles';
import { applyRenderColors } from '../render/customColors';
import { applyComposition } from '../render/style/resolve';
import { kindStyles } from '../render/labelStyles';
import { DEFAULT_TEXT, textStyle } from '../render/textLayer';
import { pointInRing } from '../gen/geo/poly';
import { clampTownPosition, type TownMoveRoadChoice } from './townMove';
import type { V2Settings } from './contracts';
import { mountTownMoveSelection } from './townMoveSelection';
import { registerMessages, setText, translate } from './i18n';
import { pickRadius } from './pickRadius';
import { handheldDevice } from '../../../rust/bridge/deviceClass';

/** Travel (CSS pixels) under which a touch on the map is a tap, not a pan. */
const TAP_SLOP_PX = 8;

registerMessages({
  'Move towns': { en: 'Edit positions', fr: 'Modifier les positions' },
  'Put it here': { en: 'Put it here', fr: 'Poser ici' },
  'Put it back': { en: 'Put it back', fr: 'Remettre à sa place' },
  'Apply positions': { en: 'Apply positions', fr: 'Valider les positions' },
  Cancel: { en: 'Cancel', fr: 'Annuler' },
  'Redraw the roads and fields?': { en: 'Redraw the roads and fields?', fr: 'Redessiner les routes et les champs ?' },
  'The roads, fields and woods still follow the place you left.': { en: 'The roads, fields and woods still follow the place you left.', fr: 'Les routes, les champs et les bois suivent encore l’ancien emplacement.' },
  'Leave them': { en: 'Leave them', fr: 'Les laisser' },
  'Redraw them': { en: 'Redraw them', fr: 'Les redessiner' },
  'Select a place on the map or in Places, then drag it or click its new position. Enter puts it there, Esc leaves it where it was.': {
    en: 'Select a place on the map or in Places, then drag it or click its new position. Enter puts it there, Esc leaves it where it was.',
    fr: 'Sélectionnez une localité sur la carte ou dans Lieux, puis glissez-la ou cliquez sur sa nouvelle position. Entrée l’y pose, Échap la laisse où elle était.',
  },
  'Select a place on the map or in Places, then drag it or tap its new position.': {
    en: 'Select a place on the map or in Places, then drag it or tap its new position.',
    fr: 'Sélectionnez une localité sur la carte ou dans Lieux, puis glissez-la ou touchez sa nouvelle position.',
  },
});

export async function askTownMoveRoads(): Promise<TownMoveRoadChoice> {
  const label = document.createElement('label'),
    checkbox = document.createElement('input'),
    caption = document.createElement('span');
  label.className = 'checkline';
  checkbox.type = 'checkbox';
  setText(caption, "Don't ask again");
  label.append(checkbox, caption);
  const { value } = await chooseAction({
    id: 'town-move-roads-dialog',
    title: 'Redraw the roads and fields?',
    message: 'The roads, fields and woods still follow the place you left.',
    content: label,
    choices: [
      { value: 'no', label: 'Leave them' },
      { value: 'yes', label: 'Redraw them', primary: true },
    ],
  });
  return { value, remember: checkbox.checked };
}

export function mountTownMoveEditor(api: {
  map: HTMLElement;
  toolbar: HTMLElement;
  places: HTMLElement;
  getWorld(): World | undefined;
  getView(): View;
  setView(view: View): void;
  groundAt(sx: number, sy: number, width: number, height: number): Vec2 | undefined;
  projection(): ScreenProjection;
  getSettings?(): V2Settings;
  getName?(key: string): string | undefined;
  /** The town whose panel is open: the one to move. */
  current?(): string | undefined;
  busy(): boolean;
  commit(positions: ReadonlyMap<string, Vec2>): Promise<void>;
  error(error: unknown): void;
}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'move-towns';
  button.disabled = api.busy() || !api.getWorld()?.settlements?.length;
  setText(button, 'Move towns');
  api.toolbar.prepend(button);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('v2-edit-overlay');
  svg.toggleAttribute('hidden', true);
  api.map.append(svg);
  const hint = document.createElement('div');
  hint.className = 'glass v2-town-move-hint';
  // No keyboard on a phone: the tool ends with its own button (or Cancel).
  setText(hint, handheldDevice() ? 'Select a place on the map or in Places, then drag it or tap its new position.' : 'Select a place on the map or in Places, then drag it or click its new position. Enter puts it there, Esc leaves it where it was.');
  hint.hidden = true;
  api.map.parentElement!.append(hint);
  const pending = new Map<string, Vec2>();
  const validate = document.createElement('button'),
    cancel = document.createElement('button');
  validate.type = cancel.type = 'button';
  validate.id = 'town-positions-apply';
  cancel.id = 'town-positions-cancel';
  setText(validate, 'Apply positions');
  setText(cancel, 'Cancel');
  api.toolbar.append(validate, cancel);
  validate.hidden = cancel.hidden = true;
  // The answer beside the place just moved: here, or back where it was.
  const answer = document.createElement('div'),
    here = document.createElement('button'),
    back = document.createElement('button');
  answer.className = 'glass v2-town-move-answer';
  answer.hidden = true;
  here.type = back.type = 'button';
  here.className = 'primary';
  setText(here, 'Put it here');
  setText(back, 'Put it back');
  here.onclick = () => validate.click();
  back.onclick = () => {
    if (lastMoved) pending.delete(lastMoved);
    lastMoved = [...pending.keys()].at(-1);
    draw();
  };
  answer.append(here, back);
  // The map takes every press while places are moved.
  for (const type of ['pointerdown', 'pointerup', 'click']) answer.addEventListener(type, event => event.stopPropagation());
  api.map.parentElement!.append(answer);
  let lastMoved: string | undefined;
  let enabled = false,
    working = false,
    frame = 0;
  const selection = mountTownMoveSelection({
    panel: api.places,
    busy: () => working || api.busy(),
    exists: key => !!api.getWorld()?.settlements?.some(town => town.key === key),
    changed: draw,
    focus: key => {
      const town = api.getWorld()?.settlements?.find(town => town.key === key);
      if (!town) return;
      const center = pending.get(key) ?? town.center,
        v = api.getView(),
        width = api.map.clientWidth,
        height = api.map.clientHeight,
        screen: [number, number] = [0, 0];
      if (!api.projection().project(center.x, center.y, screen) || screen[0] < 24 || screen[1] < 24 || screen[0] > width - 24 || screen[1] > height - 24) api.setView({ ...v, cx: center.x, cy: center.y });
    },
  });
  validate.onclick = async () => {
    if (!pending.size || working || api.busy()) return;
    working = true;
    validate.disabled = true;
    try {
      await api.commit(new Map(pending));
      stop();
    } catch (error) {
      api.error(error);
    } finally {
      working = false;
      validate.disabled = false;
    }
  };
  cancel.onclick = () => stop();
  let drag: { town: Settlement; x: number; y: number; dx: number; dy: number; id: number } | undefined;
  const at = (x: number, y: number) => {
    const r = api.map.getBoundingClientRect();
    return api.groundAt(x - r.left, y - r.top, r.width, r.height);
  };
  function draw() {
    validate.disabled = working || !pending.size || api.busy();
    svg.replaceChildren();
    const w = api.getWorld();
    if (!enabled || !w) return;
    const projection = api.projection(),
      screen: [number, number] = [0, 0];
    svg.setAttribute('viewBox', `0 0 ${api.map.clientWidth} ${api.map.clientHeight}`);
    const settings = api.getSettings?.(),
      configured = settings?.appearance,
      appearance = configured?.composition ? applyComposition(configured, configured.composition, w.options.biome === 'underdark') : configured;
    const style = appearance?.style ?? w.options.style,
      pal = applyRenderColors(PALETTES[style], appearance?.colors),
      styles = kindStyles(style, pal);
    const labels = document.createElementNS(svg.namespaceURI, 'g');
    for (const town of w.settlements ?? []) {
      const selected = selection.key() === town.key,
        dragging = drag?.town.key === town.key,
        saved = pending.get(town.key),
        dx = dragging ? drag!.dx : saved ? saved.x - town.center.x : 0,
        dy = dragging ? drag!.dy : saved ? saved.y - town.center.y : 0;
      const urban = town.main ? w.urban : town.urban;
      const rings = urban?.footprint?.length ? urban.footprint : [town.extent];
      const p = document.createElementNS(svg.namespaceURI, 'path');
      let path = '';
      for (const ring of rings) {
        let open = false,
          complete = true;
        for (const point of ring) {
          if (!projection.project(point.x + dx, point.y + dy, screen)) {
            open = complete = false;
            continue;
          }
          path += `${open ? 'L' : 'M'}${screen[0]},${screen[1]}`;
          open = true;
        }
        if (open && complete) path += 'Z';
      }
      p.setAttribute('d', path);
      p.setAttribute('fill', selected ? '#dcb86f33' : '#dcb86f0d');
      p.setAttribute('stroke', '#c48a25');
      p.setAttribute('stroke-width', '2');
      p.setAttribute('vector-effect', 'non-scaling-stroke');
      p.setAttribute('stroke-dasharray', '6 4');
      svg.append(p);
      if (!projection.project(town.center.x + dx, town.center.y + dy, screen)) continue;
      const [x, y] = screen;
      const c = document.createElementNS(svg.namespaceURI, 'circle');
      c.setAttribute('cx', String(x));
      c.setAttribute('cy', String(y));
      c.setAttribute('r', selected ? '10' : '7');
      c.setAttribute('fill', selected ? '#fff7e4' : '#dcb86f');
      c.setAttribute('stroke', selected ? '#9b3f1d' : '#29281f');
      c.setAttribute('stroke-width', selected ? '3' : '2');
      c.setAttribute('data-town-handle', town.key);
      c.setAttribute('data-selected', String(selected));
      svg.append(c);
      // Screen-sized labels bypass map visibility, zoom cutoffs and collision filtering in this mode.
      const entry = w.names?.entries.find(entry => entry.id === `settlement:${town.key}`),
        st = textStyle(styles[entry?.kind ?? (town.main ? 'town' : 'village')], configured?.composition?.text ?? DEFAULT_TEXT, pal);
      const label = document.createElementNS(svg.namespaceURI, 'text');
      label.setAttribute('data-town-label', town.key);
      label.setAttribute('data-l10n-keep', '');
      label.setAttribute('transform', `translate(${x} ${y})`);
      label.setAttribute('x', '14');
      label.setAttribute('y', '-12');
      label.setAttribute('font-family', st.family ?? pal.fontFamily);
      label.setAttribute('font-size', String(Math.max(13, Math.min(18, entry?.labelStyle?.size ?? st.minPx))));
      label.setAttribute('font-weight', (entry?.labelStyle?.bold ?? st.bold) ? '600' : '400');
      label.setAttribute('font-style', (entry?.labelStyle?.italic ?? st.italic) ? 'italic' : 'normal');
      label.setAttribute('fill', entry?.labelStyle?.color ?? st.color);
      label.setAttribute('stroke', st.halo ?? pal.lab.halo);
      label.setAttribute('stroke-width', '3');
      label.setAttribute('stroke-linejoin', 'round');
      label.setAttribute('paint-order', 'stroke');
      label.textContent = api.getName?.(town.key) ?? entry?.text ?? town.name ?? (town.main ? translate('Main settlement') : town.key);
      labels.append(label);
    }
    svg.append(labels);
    placeAnswer(w);
  }
  function placeAnswer(w: World): void {
    const town = !drag && !working && lastMoved && pending.has(lastMoved) ? w.settlements?.find(place => place.key === lastMoved) : undefined,
      at: [number, number] = [0, 0];
    answer.hidden = !town || !api.projection().project(pending.get(town.key)!.x, pending.get(town.key)!.y, at);
    if (answer.hidden) return;
    const box = api.map.getBoundingClientRect(),
      frame = api.map.parentElement!.getBoundingClientRect(),
      clamp = (value: number, size: number): number => Math.max(100, Math.min(size - 100, value));
    answer.setAttribute('style', `left:${box.left - frame.left + clamp(at[0], box.width)}px;top:${box.top - frame.top + clamp(at[1] + 22, box.height)}px`);
  }
  /** What the drawing reads from the page: the tool's own changes draw at once. */
  const page = (): unknown[] => [api.projection(), api.getWorld(), api.getSettings?.().appearance, api.getSettings?.().appearance?.composition, api.busy(), working];
  let drawn: unknown[] = [];
  function follow() {
    const now = page();
    if (now.some((value, i) => value !== drawn[i])) {
      drawn = now;
      draw();
    }
    if (enabled) frame = requestAnimationFrame(follow);
  }
  function stop() {
    pending.clear();
    lastMoved = undefined;
    answer.hidden = true;
    validate.hidden = cancel.hidden = true;
    enabled = false;
    if (drag)
      try {
        api.map.releasePointerCapture(drag.id);
      } catch {}
    drag = undefined;
    selection.setActive(false);
    cancelAnimationFrame(frame);
    svg.toggleAttribute('hidden', true);
    hint.hidden = true;
    button.setAttribute('aria-pressed', 'false');
    api.map.classList.remove('v2-moving-towns');
  }
  function start() {
    if (working || api.busy() || !api.getWorld()?.settlements?.length) return;
    validate.hidden = cancel.hidden = false;
    window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'town-move' }));
    enabled = true;
    selection.setActive(true);
    const shown = api.current?.();
    if (shown) selection.select(shown);
    svg.toggleAttribute('hidden', false);
    hint.hidden = false;
    button.setAttribute('aria-pressed', 'true');
    api.map.classList.add('v2-moving-towns');
    drawn = [];
    follow();
  }
  button.onclick = () => {
    if (enabled) stop();
    else start();
  };
  /** The town under a press (its outline, or near its centre), and the ground point pressed. */
  const pick = (w: World, event: PointerEvent) => {
    const rect = api.map.getBoundingClientRect(),
      sx = event.clientX - rect.left,
      sy = event.clientY - rect.top,
      p = api.groundAt(sx, sy, rect.width, rect.height);
    if (!p) return;
    const projection = api.projection(),
      screen: [number, number] = [0, 0],
      tolerance = pickRadius(event.pointerType, 12),
      flatTolerance = projection.tilted ? 0 : tolerance / api.getView().scale;
    const distance = (s: Settlement) => {
      const center = pending.get(s.key) ?? s.center;
      return Math.hypot(center.x - p.x, center.y - p.y);
    };
    const picked = w.settlements
      ?.filter(s => {
        const center = pending.get(s.key) ?? s.center;
        const handle = projection.project(center.x, center.y, screen) && Math.hypot(sx - screen[0], sy - screen[1]) <= tolerance;
        return handle || pointInRing(s.extent, { x: p.x - center.x + s.center.x, y: p.y - center.y + s.center.y }) || distance(s) < Math.max(15, s.radius) + flatTolerance;
      })
      .sort((a, b) => distance(a) - distance(b))[0];
    return { p, picked };
  };
  /** Where a town pressed off its own place jumps: the pressed point, kept on the map. */
  const jump = (w: World, town: Settlement, p: Vec2) => {
    const target = clampTownPosition(p, w);
    return { dx: target.x - town.center.x, dy: target.y - town.center.y };
  };
  /** Touch: fingers down on the map, and a press that may end as a tap. One finger on the selected town drags it; any
   * other touch pans and pinches the map, and a tap selects the town under it or brings the selected town there. */
  const touches = new Set<number>();
  let tap: { id: number; x: number; y: number } | undefined;
  api.map.addEventListener(
    'pointerdown',
    event => {
      if (!enabled || working || api.busy() || event.button !== 0) return;
      const w = api.getWorld();
      if (!w) return;
      const hit = pick(w, event);
      if (!hit) {
        if (event.pointerType === 'touch') {
          touches.add(event.pointerId);
          tap = undefined;
        }
        return;
      }
      const { p, picked } = hit;
      if (event.pointerType === 'touch') {
        touches.add(event.pointerId);
        tap = touches.size === 1 ? { id: event.pointerId, x: event.clientX, y: event.clientY } : undefined;
        if (touches.size > 1 || !picked || picked.key !== selection.key()) return;
        tap = undefined;
      }
      const town = picked ?? w.settlements?.find(s => s.key === selection.key());
      if (!town) return;
      selection.select(town.key);
      const saved = pending.get(town.key),
        { dx, dy } = picked ? { dx: saved ? saved.x - town.center.x : 0, dy: saved ? saved.y - town.center.y : 0 } : jump(w, town, p);
      drag = { town, x: p.x - dx, y: p.y - dy, dx, dy, id: event.pointerId };
      event.preventDefault();
      event.stopImmediatePropagation();
      api.map.setPointerCapture(event.pointerId);
      draw();
    },
    true,
  );
  api.map.addEventListener(
    'pointermove',
    event => {
      if (!drag || event.pointerId !== drag.id) return;
      event.stopImmediatePropagation();
      const p = at(event.clientX, event.clientY),
        world = api.getWorld();
      if (!p || !world) return;
      Object.assign(drag, jump(world, drag.town, { x: drag.town.center.x + p.x - drag.x, y: drag.town.center.y + p.y - drag.y }));
      draw();
    },
    true,
  );
  function finish(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id) return;
    const done = drag;
    drag = undefined;
    event.stopImmediatePropagation();
    try {
      api.map.releasePointerCapture(event.pointerId);
    } catch {}
    if (event.type === 'pointercancel' || !at(event.clientX, event.clientY)) {
      draw();
      return;
    }
    place(done);
  }
  /** A touch lifted: a tap (no second finger, little travel) selects the town under it, or brings the selected town
   * there. The viewer keeps the event: it panned with that finger. */
  function lift(event: PointerEvent) {
    touches.delete(event.pointerId);
    const press = tap;
    if (!press || press.id !== event.pointerId) return;
    tap = undefined;
    const w = api.getWorld();
    if (event.type !== 'pointerup' || Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP_PX || !enabled || working || api.busy() || !w) return;
    const hit = pick(w, event);
    if (!hit) return;
    const { p, picked } = hit,
      town = picked ?? w.settlements?.find(s => s.key === selection.key());
    if (!town) return;
    if (picked) {
      selection.select(town.key);
      draw();
    } else place({ town, ...jump(w, town, p) });
  }
  function place(done: { town: Settlement; dx: number; dy: number }) {
    if (Math.hypot(done.dx, done.dy) < 0.1) pending.delete(done.town.key);
    else {
      pending.set(done.town.key, { x: done.town.center.x + done.dx, y: done.town.center.y + done.dy });
      lastMoved = done.town.key;
    }
    draw();
  }
  for (const type of ['pointerup', 'pointercancel'] as const)
    api.map.addEventListener(
      type,
      event => {
        lift(event);
        finish(event);
      },
      true,
    );
  api.map.addEventListener(
    'click',
    event => {
      if (enabled) event.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener('v2-edit-mode', event => {
    if ((event as CustomEvent).detail !== 'town-move') stop();
  });
  window.addEventListener('keydown', event => {
    if (!enabled || document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape') stop();
    else if (event.key === 'Enter' && pending.size && !(event.target as Element | null)?.closest?.('button, input, select, textarea')) validate.click();
  });
  return {
    sync() {
      button.disabled = api.busy() || !api.getWorld()?.settlements?.length;
      draw();
    },
    stop,
  };
}
