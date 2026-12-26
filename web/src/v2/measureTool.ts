import type { ScreenProjection } from '../render/world/camera';
import { sampleGrid, type Grid } from '../gen/core/grid';
import { registerMessages, setText, numberLocale, onLanguageChange, writeText } from './i18n';
import { formatDistance, getDistanceUnit, onUnitsChange } from './units';
import './measureTool.css';

registerMessages({
  Measure: { en: 'Measure', fr: 'Mesurer' },
  'Measure distances: click to add points, drag a point to move it, click a point to remove it. Backspace removes the last point, Escape clears.': {
    en: 'Measure distances: click to add points, drag a point to move it, click a point to remove it. Backspace removes the last point, Escape clears.',
    fr: 'Mesurer des distances : cliquez pour ajouter des points, faites glisser un point pour le déplacer, cliquez sur un point pour le retirer. Retour arrière retire le dernier point, Échap efface.',
  },
  'Click on the map to start measuring': { en: 'Click on the map to start measuring', fr: 'Cliquez sur la carte pour commencer à mesurer' },
  Clear: { en: 'Clear', fr: 'Effacer' },
  'Total distance': { en: 'Total distance', fr: 'Distance totale' },
});

interface Point {
  x: number;
  y: number;
}
type ClientPoint = Pick<PointerEvent, 'clientX' | 'clientY'>;
export interface MeasureToolApi {
  /** The interactive map container (same element the viewer listens on). */
  map: HTMLElement;
  canvas: HTMLCanvasElement;
  /** Where the toolbar button goes. */
  slot: HTMLElement;
  /** Element that receives the X / Y / Z readout under the cursor. */
  readout: HTMLElement;
  /** Where the ground is on screen, in the top view or tilted. */
  projection(): ScreenProjection;
  /** The ground point under a pixel of the map, in the top view or tilted; undefined off the map or in the sky. */
  groundAt(sx: number, sy: number): Point | undefined;
  getHeight(): Grid | undefined;
  getMapSize(): number | undefined;
}

const RULER_ICON =
  '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" d="M3 16.5 16.5 3 21 7.5 7.5 21z"/><path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" d="m7 12.5 2 2M9.5 10l1.5 1.5M12 7.5l2 2M14.5 5l1.5 1.5"/></svg>';
const CLICK_SLOP_PX = 5;

/** Google-Maps-like multi-point ruler on the map, top view or tilted (distances along the ground plan), plus the X / Y / Z
 * cursor readout. */
export function mountMeasureTool(api: MeasureToolApi): { deactivate(): void } {
  const { map, canvas } = api;
  const ns = 'http://www.w3.org/2000/svg';
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'measure-tool';
  button.className = 'measure-tool-button';
  button.setAttribute('aria-pressed', 'false');
  // Icon only: the label stays for screen readers (and is localized), visually hidden.
  button.innerHTML = `${RULER_ICON}<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap"></span>`;
  setText(button.querySelector('span')!, 'Measure');
  button.title = 'Measure distances: click to add points, drag a point to move it, click a point to remove it. Backspace removes the last point, Escape clears.';
  api.slot.append(button);

  const svg = document.createElementNS(ns, 'svg');
  svg.classList.add('measure-overlay');
  svg.setAttribute('aria-hidden', 'true');
  const halo = document.createElementNS(ns, 'polyline'),
    line = document.createElementNS(ns, 'polyline');
  const previewHalo = document.createElementNS(ns, 'line'),
    preview = document.createElementNS(ns, 'line');
  halo.classList.add('measure-halo');
  line.classList.add('measure-line');
  previewHalo.classList.add('measure-halo');
  preview.classList.add('measure-line', 'measure-preview');
  const vertices = document.createElementNS(ns, 'g');
  svg.append(halo, previewHalo, line, preview, vertices);
  const label = document.createElement('div');
  label.className = 'measure-label';
  label.dataset.l10nKeep = '';
  const panel = document.createElement('div');
  panel.className = 'measure-panel glass';
  panel.innerHTML = '<span class="measure-panel-title"></span><strong class="measure-panel-total" data-l10n-keep></strong><button type="button" class="quiet small measure-clear"></button>';
  setText(panel.querySelector('.measure-panel-title')!, 'Total distance');
  setText(panel.querySelector('.measure-clear')!, 'Clear');
  map.append(svg, label, panel);

  const points: Point[] = [];
  let active = false,
    cursor: ClientPoint | undefined,
    pointer: ClientPoint | undefined,
    frame = 0;
  let press: { id: number; x: number; y: number } | undefined;
  let drag: { index: number; moved: boolean; x: number; y: number } | undefined;

  /** The place of the map in the page, read again only once it changed: reading it in every frame of a gesture made the page lay itself out each time. */
  let place: DOMRect | undefined;
  const rectOfMap = (): DOMRect => (place ??= map.getBoundingClientRect());
  const local = (point: ClientPoint, rect = rectOfMap()): Point => ({ x: point.clientX - rect.left, y: point.clientY - rect.top });
  const toWorld = (p: Point): Point | undefined => api.groundAt(p.x, p.y);
  /** The screen pixel of a ground point; undefined behind the eye of a tilted view. */
  const toScreen = (projection: ScreenProjection, p: Point): [number, number] | undefined => {
    const out: [number, number] = [0, 0];
    return projection.project(p.x, p.y, out) ? out : undefined;
  };
  const inside = (p: Point): boolean => {
    const size = api.getMapSize();
    return size !== undefined && p.x >= 0 && p.y >= 0 && p.x <= size && p.y <= size;
  };
  const length = (list: readonly Point[]): number => list.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - list[i - 1].x, p.y - list[i - 1].y) : 0), 0);
  const fmt = (metres: number): string => formatDistance(metres, getDistanceUnit(), numberLocale());

  function draw(): void {
    frame = 0;
    const rect = pointer || cursor ? rectOfMap() : undefined;
    const ground = pointer && local(pointer, rect);
    showReadout(ground && api.groundAt(ground.x, ground.y));
    if (!active) return;
    const projection = api.projection();
    // A tilted view draws the ruler where the camera sees the ground; a point behind the eye leaves the line.
    const screen = points.map(p => toScreen(projection, p));
    const attr = screen.flatMap(at => (at ? [`${at[0]},${at[1]}`] : [])).join(' ');
    halo.setAttribute('points', attr);
    line.setAttribute('points', attr);
    while (vertices.childElementCount > screen.length) vertices.lastElementChild!.remove();
    while (vertices.childElementCount < screen.length) {
      const dot = document.createElementNS(ns, 'circle');
      dot.classList.add('measure-vertex');
      dot.setAttribute('r', '5');
      vertices.append(dot);
    }
    screen.forEach((at, i) => {
      const dot = vertices.children[i] as SVGCircleElement;
      dot.style.display = at ? '' : 'none';
      if (!at) return;
      dot.setAttribute('cx', String(at[0]));
      dot.setAttribute('cy', String(at[1]));
      dot.dataset.index = String(i);
      dot.classList.toggle('measure-vertex-first', i === 0);
    });
    const tail = points.at(-1),
      hover = !drag && cursor && tail ? toWorld(local(cursor, rect)) : undefined;
    const a = hover && tail && toScreen(projection, tail),
      b = hover && toScreen(projection, hover);
    for (const el of [preview, previewHalo]) el.style.display = a && b ? '' : 'none';
    if (a && b)
      for (const el of [preview, previewHalo]) {
        el.setAttribute('x1', String(a[0]));
        el.setAttribute('y1', String(a[1]));
        el.setAttribute('x2', String(b[0]));
        el.setAttribute('y2', String(b[1]));
      }
    const total = length(points);
    const anchor = hover ?? tail,
      at = anchor && toScreen(projection, anchor);
    label.hidden = !at;
    if (anchor && at) {
      label.style.left = `${at[0]}px`;
      label.style.top = `${at[1]}px`;
      label.textContent = hover && tail ? fmt(total + Math.hypot(hover.x - tail.x, hover.y - tail.y)) : fmt(total);
      if (!hover && points.length < 2) label.hidden = true;
    }
    const totalEl = panel.querySelector('.measure-panel-total')!;
    if (points.length) totalEl.textContent = fmt(total);
    else setText(totalEl, 'Click on the map to start measuring');
  }
  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  function setActive(next: boolean): void {
    if (active === next) return;
    active = next;
    button.setAttribute('aria-pressed', String(active));
    map.classList.toggle('measuring', active);
    if (!active) {
      points.length = 0;
      cursor = undefined;
      drag = undefined;
      press = undefined;
    }
    svg.style.display = active ? '' : 'none';
    panel.hidden = !active;
    label.hidden = !active;
    if (active) {
      window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' }));
      schedule();
    }
  }
  setActive(false);
  svg.style.display = 'none';
  panel.hidden = true;
  label.hidden = true;

  button.onclick = () => setActive(!active);
  panel.querySelector<HTMLButtonElement>('.measure-clear')!.onclick = () => {
    points.length = 0;
    schedule();
  };
  // Any other editing tool ends the measurement; tilting the map keeps it.
  window.addEventListener('v2-edit-mode', event => {
    const mode = (event as CustomEvent<string>).detail;
    if (mode !== 'navigate' && mode !== '3d') setActive(false);
  });
  window.addEventListener('keydown', event => {
    if (!active || document.querySelector('dialog[open]')) return;
    const t = event.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (event.key === 'Escape') {
      if (points.length) {
        points.length = 0;
        schedule();
      } else setActive(false);
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      points.pop();
      event.preventDefault();
      schedule();
    }
  });

  // Plain click on the map adds a point; a drag still pans.
  canvas.addEventListener('pointerdown', e => {
    if (active && e.button === 0 && e.isPrimary) {
      const p = local(e);
      press = { id: e.pointerId, ...p };
      // A finger has no hover: the preview starts under it and follows it while it moves (pointermove below).
      if (e.pointerType === 'touch') {
        cursor = { clientX: e.clientX, clientY: e.clientY };
        schedule();
      }
    }
  });
  canvas.addEventListener('pointerup', e => {
    const start = press;
    press = undefined;
    if (!active || !start || start.id !== e.pointerId) return;
    const p = local(e);
    if (Math.hypot(p.x - start.x, p.y - start.y) > CLICK_SLOP_PX) return;
    const world = toWorld(p);
    if (!world || !inside(world)) return;
    const tail = points.at(-1),
      at = tail && toScreen(api.projection(), tail);
    if (at && Math.hypot(at[0] - p.x, at[1] - p.y) < 3) return;
    points.push(world);
    schedule();
  });
  canvas.addEventListener('pointercancel', () => {
    press = undefined;
  });
  // Double-click zoom would fight the second click of a fast pair of points.
  map.addEventListener(
    'dblclick',
    e => {
      if (active) e.stopPropagation();
    },
    true,
  );

  // Vertices: drag to move, click to remove.
  vertices.addEventListener('pointerdown', e => {
    const dot = (e.target as Element).closest<SVGCircleElement>('.measure-vertex');
    if (!dot || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    dot.setPointerCapture(e.pointerId);
    const p = local(e);
    drag = { index: Number(dot.dataset.index), moved: false, ...p };
    schedule();
  });
  vertices.addEventListener('pointermove', e => {
    if (!drag) return;
    const p = local(e);
    if (!drag.moved && Math.hypot(p.x - drag.x, p.y - drag.y) <= CLICK_SLOP_PX) return;
    drag.moved = true;
    const world = toWorld(p);
    if (world && inside(world)) points[drag.index] = world;
    schedule();
  });
  const release = (e: PointerEvent): void => {
    if (!drag) return;
    if (!drag.moved && e.type === 'pointerup') points.splice(drag.index, 1);
    drag = undefined;
    schedule();
  };
  vertices.addEventListener('pointerup', release);
  vertices.addEventListener('pointercancel', release);

  // Coordinates stay in metres: XY to the metre, altitude to a tenth.
  api.readout.classList.add('cursor-readout');
  api.readout.dataset.l10nKeep = '';
  api.readout.innerHTML = '<span>X <b data-axis="x">—</b></span><span>Y <b data-axis="y">—</b></span><span>Z <b data-axis="z">—</b></span>';
  const cells = { x: api.readout.querySelector('[data-axis="x"]')!, y: api.readout.querySelector('[data-axis="y"]')!, z: api.readout.querySelector('[data-axis="z"]')! };
  // The cells change at every frame of a pan: their formatters are made once per locale, and their text is written
  // in place (writeText), which restyles nothing.
  let formats: { locale: string; whole: Intl.NumberFormat; tenth: Intl.NumberFormat } | undefined;
  const n = (metres: number, decimals = 0): string => {
    const locale = numberLocale();
    if (formats?.locale !== locale) formats = { locale, whole: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }), tenth: new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) };
    return `${(decimals ? formats.tenth : formats.whole).format(metres)} m`;
  };
  function showReadout(p?: Point): void {
    const height = api.getHeight();
    const ok = !!p && inside(p);
    writeText(cells.x, ok ? n(p!.x) : '—');
    writeText(cells.y, ok ? n(p!.y) : '—');
    writeText(cells.z, ok && height ? n(sampleGrid(height, p!.x, p!.y), 1) : '—');
  }
  map.addEventListener('pointermove', e => {
    pointer = { clientX: e.clientX, clientY: e.clientY };
    // A second finger (a pinch) does not move the preview.
    if (active && e.isPrimary) cursor = (e.target as Element).closest('.measure-panel') ? undefined : pointer;
    schedule();
  });
  const forget = (): void => {
    place = undefined;
  };
  new ResizeObserver(forget).observe(map);
  window.addEventListener('resize', forget);
  window.addEventListener('scroll', forget, true);
  map.addEventListener('pointerenter', forget);
  map.addEventListener('pointerleave', () => {
    pointer = cursor = undefined;
    schedule();
  });
  map.addEventListener('v2-map-view', () => {
    if (pointer || (active && points.length)) schedule();
  });
  onUnitsChange(schedule);
  onLanguageChange(schedule);
  return { deactivate: () => setActive(false) };
}
