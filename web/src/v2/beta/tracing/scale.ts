/** Two ways to put the picture to scale: a ruler laid on its scale bar, or two of its places pinned on the map. */
import type { Vec2 } from '../../../gen/types';
import { formatDistance, getDistanceUnit } from '../../units';
import { button, make, setText, square, words } from '../dom';
import { changeSheet, dragged, groundOf, handle, pixelOf, screenOf, type Board } from './board';
import { parseDistance } from './distance';
import { holds, measured, onMap, onPicture, pinned, type Pin, type TracingSheet } from './model';
import { pictureUrl } from './picture';

const STILL_PX = 5,
  LOUPE = 128,
  LOUPE_ZOOM = 3;
export type Measuring = 'ruler' | 'pins' | undefined;
export interface Scale {
  /** On the map, over the sheet. */
  layer: HTMLElement;
  /** What the tool asks, among the panes. */
  pane: HTMLElement;
  busy(): Measuring;
  /** The map must be read under the sheet: a pin is to be set on it. */
  onMap(): boolean;
  start(way: 'ruler' | 'pins'): void;
  stop(): void;
  follow(): void;
}

export function createScale(board: Board, room: () => { left: number; top: number; right: number; bottom: number }, changed: () => void, done: () => void): Scale {
  const layer = make('div', 'bt-t-layer'),
    bar = make('i', 'bt-t-bar'),
    ends = [handle('bt-t-end', 'Drag to one end of the scale bar'), handle('bt-t-end', 'Drag to the other end of the scale bar')],
    loupe = make('div', 'bt-t-loupe'),
    glass = make('i'),
    flags = [0, 1].flatMap(index => [make('i', `bt-t-flag is-picture`), make('i', `bt-t-flag is-map`)].map(flag => ((flag.dataset.pin = String(index + 1)), flag))),
    pane = make('div', 'bt-pane bt-t-ask'),
    says = make('p'),
    field = make('input'),
    result = make('small'),
    set = button('Set the scale', () => apply(), 'bt-main-button'),
    form = make('form', 'bt-line-up');
  layer.dataset.illustrationExclude = '';
  loupe.append(glass);
  layer.append(bar, ...ends, ...flags, loupe);
  field.type = 'text';
  field.autocomplete = 'off';
  form.append(field, set);
  pane.append(
    square('close', 'Cancel', () => stop()),
    says,
    form,
    result,
  );
  pane.setAttribute('role', 'group');
  says.setAttribute('role', 'status');
  layer.hidden = pane.hidden = loupe.hidden = true;

  let way: Measuring,
    a: Vec2 = { x: 0, y: 0 },
    b: Vec2 = { x: 0, y: 0 },
    pins: { picture?: Vec2; map?: Vec2 }[] = [];
  const metres = (): number | undefined => parseDistance(field.value);
  const clamp = (sheet: TracingSheet, { x, y }: Vec2): Vec2 => ({ x: Math.max(0, Math.min(sheet.width, x)), y: Math.max(0, Math.min(sheet.height, y)) });
  const place = (element: HTMLElement, { x, y }: Vec2, more = ''): void => {
    element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)${more}`;
  };

  // ---- the ruler
  ends.forEach((end, index) => {
    const read = (): Vec2 => (index ? b : a),
      write = (at: Vec2): void => {
        if (index) b = at;
        else a = at;
        follow();
      };
    dragged(end, event => {
      const sheet = board.sheet();
      if (!sheet) return undefined;
      const from = pixelOf(board, event),
        held = screenOf(board, onMap(sheet, read()));
      const show = (): void => magnify(sheet, read());
      show();
      return {
        move(next) {
          const at = pixelOf(board, next);
          write(clamp(sheet, onPicture(sheet, groundOf(board, { x: held.x + at.x - from.x, y: held.y + at.y - from.y }))));
          show();
        },
        end() {
          loupe.hidden = true;
          if (!field.value) field.focus();
        },
      };
    });
    end.addEventListener('keydown', event => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key],
        sheet = board.sheet();
      if (!step || !sheet) return;
      event.preventDefault();
      event.stopPropagation();
      const at = screenOf(board, onMap(sheet, read()));
      write(clamp(sheet, onPicture(sheet, groundOf(board, { x: at.x + step[0], y: at.y + step[1] }))));
    });
  });
  /** The picture larger, around the end in hand. */
  function magnify(sheet: TracingSheet, at: Vec2): void {
    const spot = screenOf(board, onMap(sheet, at)),
      zoom = Math.max(1, sheet.metresPerPixel * board.view().scale) * LOUPE_ZOOM;
    if (loupe.dataset.picture !== sheet.id) {
      const { id } = sheet;
      loupe.dataset.picture = id;
      glass.style.backgroundImage = '';
      void pictureUrl(id).then(url => url && loupe.dataset.picture === id && (glass.style.backgroundImage = `url("${url}")`));
    }
    glass.style.width = `${sheet.width}px`;
    glass.style.height = `${sheet.height}px`;
    glass.style.transform = `translate(${LOUPE / 2}px, ${LOUPE / 2}px) rotate(${sheet.turn}rad) scale(${zoom}) translate(${-at.x}px, ${-at.y}px)`;
    // Over the hand, or under it at the top of the page.
    place(loupe, { x: spot.x - LOUPE / 2, y: spot.y - LOUPE - 34 > 80 ? spot.y - LOUPE - 34 : spot.y + 34 });
    loupe.hidden = false;
  }
  function startRuler(sheet: TracingSheet): void {
    const free = room(),
      corners = [
        { x: free.left, y: free.top },
        { x: free.right, y: free.bottom },
      ].map(corner => clamp(sheet, onPicture(sheet, groundOf(board, corner)))),
      middle = { x: (corners[0].x + corners[1].x) / 2, y: (corners[0].y + corners[1].y) / 2 },
      half = Math.min(sheet.width * 0.3, Math.abs(corners[1].x - corners[0].x) * 0.25 || sheet.width * 0.2);
    a = clamp(sheet, { x: middle.x - half, y: middle.y });
    b = clamp(sheet, { x: middle.x + half, y: middle.y });
  }
  function apply(): void {
    const sheet = board.sheet(),
      long = metres(),
      next = sheet && long && measured(sheet, a, b, long);
    if (sheet && next) finish({ ...sheet, ...next });
    else field.focus();
  }
  form.onsubmit = event => {
    event.preventDefault();
    apply();
  };
  function readField(): void {
    const long = metres(),
      sheet = board.sheet(),
      next = sheet && long && measured(sheet, a, b, long);
    set.disabled = !next;
    if (next) setText(result, 'The picture covers {width} × {height}', { width: formatDistance(sheet.width * next.metresPerPixel, getDistanceUnit()), height: formatDistance(sheet.height * next.metresPerPixel, getDistanceUnit()) });
    else setText(result, field.value.trim() ? 'A number and its unit: km, miles, leagues, toises, feet…' : '');
  }
  field.oninput = readField;

  // ---- the pins
  const next = (): 'picture' | 'map' => (pins.length && !pins.at(-1)!.map ? 'map' : 'picture');
  let pressed: Vec2 | undefined;
  board.map.addEventListener(
    'pointerdown',
    event => {
      pressed = way === 'pins' && !event.button ? { x: event.clientX, y: event.clientY } : undefined;
    },
    true,
  );
  board.map.addEventListener(
    'click',
    event => {
      const sheet = board.sheet();
      if (way !== 'pins' || !sheet) return;
      event.stopPropagation();
      if (!pressed || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > STILL_PX) return;
      const ground = groundOf(board, pixelOf(board, event));
      if (next() === 'picture') {
        const picture = onPicture(sheet, ground);
        if (!holds(sheet, picture)) return;
        pins.push({ picture });
      } else pins.at(-1)!.map = ground;
      const [first, second] = pins;
      if (first?.map && second?.map) {
        const placed = pinned(sheet, [first as Pin, second as Pin]);
        if (placed) return finish({ ...sheet, ...placed });
        pins.pop();
      }
      ask();
    },
    true,
  );

  function ask(): void {
    if (way === 'ruler') setText(says, 'Drag both ends onto the scale bar of the picture, then write its length.');
    else if (next() === 'picture') setText(says, pins.length ? 'Now a second place of the picture, far from the first.' : 'Click a place you know on the picture.');
    else setText(says, 'Now click the same place on the map.');
    form.hidden = result.hidden = way !== 'ruler';
    changed();
    follow();
  }
  function finish(sheet: TracingSheet): void {
    stop();
    changeSheet(board, 'Sheet to scale', { ...sheet, scaled: true, ...(board.state.world ? { locked: true } : {}) });
    done();
  }
  function stop(): void {
    if (!way) return;
    way = undefined;
    pins = [];
    layer.hidden = pane.hidden = loupe.hidden = true;
    changed();
  }
  function start(wanted: 'ruler' | 'pins'): void {
    const sheet = board.sheet();
    if (!sheet) return;
    way = wanted;
    pins = [];
    layer.hidden = pane.hidden = false;
    layer.dataset.way = way;
    if (way === 'ruler') startRuler(sheet);
    readField();
    field.placeholder = words('20 miles');
    field.setAttribute('aria-label', words('Length of the scale bar'));
    ask();
  }
  function follow(): void {
    const sheet = board.sheet();
    if (!way || !sheet) return;
    if (way === 'ruler') {
      const [from, to] = [a, b].map(point => screenOf(board, onMap(sheet, point)));
      place(ends[0], from);
      place(ends[1], to);
      bar.style.width = `${Math.hypot(to.x - from.x, to.y - from.y)}px`;
      place(bar, from, ` rotate(${Math.atan2(to.y - from.y, to.x - from.x)}rad)`);
      return;
    }
    flags.forEach((flag, index) => {
      const pin = pins[index >> 1],
        at = index % 2 ? pin?.map : pin?.picture && onMap(sheet, pin.picture);
      flag.hidden = !at;
      if (at) place(flag, screenOf(board, at));
    });
  }
  // Escape puts the ruler away before the interface closes anything.
  window.addEventListener(
    'keydown',
    event => {
      if (!way || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      stop();
    },
    true,
  );
  return { layer, pane, busy: () => way, onMap: () => way === 'pins' && next() === 'map', start, stop, follow };
}
