/** The small tab on the edge of the sheet: how much it covers, whether it is set down, its scale. */
import { isTilted } from '../../../render/world/camera';
import { make, setTitle } from '../dom';
import { changeSheet, markButton, drawMark, screenOf, showSheet, type Board } from './board';
import { onMap } from './model';

export interface EarHost {
  room(): { left: number; top: number; right: number; bottom: number };
  hidden(): boolean;
  hide(on: boolean): void;
  measure(): void;
  pin(): void;
}
export function createEar(board: Board, host: EarHost) {
  const element = make('div', 'bt-pane bt-t-ear'),
    opacity = make('input'),
    tools = make('div', 'bt-t-ear-tools'),
    eye = markButton('eye', 'Hide the sheet (or hold Space)', () => host.hide(!host.hidden())),
    lock = markButton('unlock', 'Set it down: the tools draw through it', () => showSheet(board, { locked: !board.sheet()?.locked })),
    pins = markButton('pins', 'Two pins: a place of the picture, then the same place on the map', () => host.pin());
  Object.assign(opacity, { type: 'range', min: '5', max: '100', step: '1' });
  setTitle(opacity, 'Pull: more or less transparent');
  opacity.oninput = () => showSheet(board, { opacity: opacity.valueAsNumber / 100 });
  tools.append(
    markButton('ruler', 'To scale: lay a ruler on the scale bar of the picture', () => host.measure()),
    pins,
    markButton('remove', 'Take the sheet away', () => changeSheet(board, 'Sheet taken away', undefined)),
  );
  element.append(opacity, eye, lock, tools);

  let room = { left: 0, top: 0, right: 0, bottom: 0 },
    own = { width: 0, height: 0 };
  return {
    element,
    /** Reads the page: at rest only. */
    sync(): void {
      const sheet = board.sheet();
      if (!sheet) return;
      if (!opacity.matches(':active')) opacity.value = String(Math.round(sheet.opacity * 100));
      const locked = !!sheet.locked,
        off = host.hidden();
      if (lock.dataset.state !== String(locked)) {
        lock.dataset.state = String(locked);
        lock.replaceChildren(drawMark(locked ? 'lock' : 'unlock'));
        setTitle(lock, locked ? 'Take it up: move, turn and resize it' : 'Set it down: the tools draw through it');
      }
      if (eye.dataset.state !== String(off)) {
        eye.dataset.state = String(off);
        eye.replaceChildren(drawMark(off ? 'hidden' : 'eye'));
      }
      lock.setAttribute('aria-pressed', String(locked));
      eye.setAttribute('aria-pressed', String(off));
      tools.hidden = locked || isTilted(board.view());
      pins.hidden = !board.state.world;
      room = host.room();
      own = { width: element.offsetWidth, height: element.offsetHeight };
    },
    follow(): void {
      const sheet = board.sheet();
      if (!sheet) return;
      const view = board.view(),
        edge = [0, 0.5, 1].map(share => screenOf(board, onMap(sheet, { x: sheet.width, y: sheet.height * share }))),
        limit = (value: number, low: number, high: number): number => Math.max(low, Math.min(Math.max(low, high), value));
      // From above, on the right edge of the sheet as long as it is in sight; over a tilted map, at the side.
      const x = isTilted(view) ? room.right : Math.max(...edge.map(point => point.x)),
        y = isTilted(view) ? board.size.height / 2 : edge[1].y;
      element.style.transform = `translate(${limit(x + 4, room.left, room.right - own.width).toFixed(1)}px, ${limit(y - own.height / 2, room.top, room.bottom - own.height).toFixed(1)}px)`;
    },
  };
}
