/**
 * What the notes draw over the map: the numbered seals and the thread of the open sheet. One layer above the page's own,
 * moved with the camera and never rebuilt by it.
 */
import type { Vec2 } from '../../../gen/types';
import type { MapPin } from '../../contracts';
import { styleTypographySample } from '../../labelStyleEditor';
import { make, setPlain, words } from '../dom';
import { pinPlace, type Desk } from './desk';
import { sealOf, sealSvg } from './seal';

const NS = 'http://www.w3.org/2000/svg';
const DRAG_PX = 4;

export interface Layer {
  show(on: boolean): void;
  /** The notes or how they are shown changed. */
  rebuild(): void;
  draw(): void;
}

export function mountLayer(desk: Desk, open: (index: number) => void): Layer {
  const { map, showing, state } = desk,
    { viewer } = state.client,
    host = make('div', 'bt-n-layer'),
    threads = document.createElementNS(NS, 'svg'),
    thread = document.createElementNS(NS, 'path'),
    marks = make('div', 'bt-n-marks');
  host.dataset.illustrationExclude = '';
  threads.setAttribute('class', 'bt-n-thread');
  threads.append(thread);
  host.append(threads, marks);

  let on = false,
    width = 0,
    height = 0,
    /** A seal being dragged, where the pointer holds it. */
    held: { index: number; at: Vec2 } | undefined,
    built = '';
  interface Mark {
    element: HTMLButtonElement;
    pin: MapPin;
  }
  let shown: Mark[] = [];
  const at: [number, number] = [0, 0];
  function buildMark(pin: MapPin, index: number): Mark {
    const element = make('button', 'bt-n-mark');
    element.append(sealSvg(sealOf(pin), String(index + 1)));
    if (pin.text && pin.showText) {
      const title = make('span', 'bt-n-title');
      setPlain(title, pin.text);
      styleTypographySample(title, pin.typography);
      element.append(title);
    }
    element.dataset.l10nKeep = '';
    element.title = `${index + 1}. ${pin.text || words('Note')}`;
    element.setAttribute('aria-label', element.title);
    grab(element, index);
    return { element, pin };
  }
  function grab(element: HTMLElement, index: number): void {
    let from: { x: number; y: number; id: number } | undefined;
    element.addEventListener('pointerdown', event => {
      event.stopPropagation();
      if (event.button) return;
      from = { x: event.clientX, y: event.clientY, id: event.pointerId };
      element.setPointerCapture(event.pointerId);
    });
    element.addEventListener('pointermove', event => {
      if (!from) return;
      if (!held && Math.hypot(event.clientX - from.x, event.clientY - from.y) < DRAG_PX) return;
      const box = map.getBoundingClientRect(),
        ground = state.client.groundAt(event.clientX - box.left, event.clientY - box.top, width, height);
      if (!ground) return;
      held = { index, at: ground };
      draw();
    });
    const drop = (event: PointerEvent): void => {
      if (!from || from.id !== event.pointerId) return;
      from = undefined;
      const moved = held;
      held = undefined;
      if (event.type === 'pointercancel') return draw();
      if (!moved) return open(index);
      // The click that ends a drag is not a click on the map.
      const swallow = (click: Event): void => click.stopPropagation();
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true));
      desk.change(words('Note moved'), settings => (settings.pins = settings.pins!.map((pin, i) => (i === index ? { ...pin, ...pinPlace(desk, moved.at) } : pin))));
    };
    element.addEventListener('pointerup', drop);
    element.addEventListener('pointercancel', drop);
    // A keyboard press has no pointer.
    element.addEventListener('click', event => {
      event.stopPropagation();
      if (!event.detail) open(index);
    });
  }

  function rebuild(): void {
    const key = JSON.stringify(desk.pins());
    if (key !== built) {
      built = key;
      shown = desk.pins().map(buildMark);
      marks.replaceChildren(...shown.map(mark => mark.element));
    }
    draw();
  }

  const place = (element: HTMLElement | SVGElement, x: number, y: number): void => {
    element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  };
  function draw(): void {
    if (!on) return;
    const wanted = shown.length > 0;
    if (host.isConnected !== wanted) {
      if (wanted) map.append(host);
      else host.remove();
    }
    if (!wanted) return;
    if (!width) [width, height] = [map.clientWidth, map.clientHeight];
    const projection = viewer.projection();
    thread.removeAttribute('d');
    shown.forEach((mark, index) => {
      const { element, pin } = mark,
        spot = held?.index === index ? held.at : pin,
        visible = projection.project(spot.x, spot.y, at) && at[0] > -30 && at[1] > -30 && at[0] < width + 30 && at[1] < height + 30;
      element.style.display = visible ? '' : 'none';
      if (!visible) return;
      place(element, at[0], at[1]);
      if (showing.selected === index && showing.sheet) tie(at[0], at[1], showing.sheet);
    });
  }
  /** A slack thread from the seal to the nearest side of the sheet. */
  function tie(x: number, y: number, sheet: NonNullable<Desk['showing']['sheet']>): void {
    const right = x > sheet.left + sheet.width / 2,
      ex = sheet.left + (right ? sheet.width - 6 : 6),
      ey = sheet.top + Math.min(44, sheet.height / 2);
    thread.setAttribute('d', `M${x.toFixed(1)} ${y.toFixed(1)}Q${((x + ex) / 2).toFixed(1)} ${(Math.max(y, ey) + 26).toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`);
  }

  // The wheel zooms the map through whatever lies on it.
  host.addEventListener(
    'wheel',
    event => {
      event.preventDefault();
      state.canvas.dispatchEvent(new WheelEvent('wheel', event));
    },
    { passive: false },
  );
  map.addEventListener('v2-map-view', draw);
  new ResizeObserver(() => {
    [width, height] = [map.clientWidth, map.clientHeight];
    draw();
  }).observe(map);

  return {
    show(next) {
      on = next;
      if (on) rebuild();
      else host.remove();
    },
    rebuild,
    draw,
  };
}
