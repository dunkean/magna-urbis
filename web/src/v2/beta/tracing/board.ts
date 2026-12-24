/** What the parts of the tracing paper share: the sheet of the project, the camera over it and how it changes. */
import type { Vec2 } from '../../../gen/types';
import type { PageActions, PageState } from '../../page/contract';
import { screenToWorld, worldToScreen, type View } from '../../../render/view';
import { editHistoryOf } from '../../page/editHistory';
import { scheduleAutosave } from '../../autosave';
import { button, make, setTitle, words } from '../dom';
import type { TracingSheet } from './model';

export interface Board {
  state: PageState;
  actions: PageActions;
  map: HTMLElement;
  /** The map, in pixels. */
  readonly size: { width: number; height: number };
  /** The sheet as shown: the project's, or the one a gesture is moving. */
  sheet(): TracingSheet | undefined;
  /** Shows a placement before it is kept. */
  preview(next: TracingSheet | undefined): void;
  /** The camera of the map, or this one's own while there is no map. */
  view(): View;
  setView(view: View): void;
  /** Places the parts again under the camera. */
  follow(): void;
}

/** One change of the sheet, with its undo. */
export function changeSheet({ state, actions }: Board, label: string, next: TracingSheet | undefined): void {
  const apply = (): void => {
      if (next) state.settings.tracing = next;
      else delete state.settings.tracing;
    },
    history = editHistoryOf(state);
  if (history) history.note(words(label), apply);
  else {
    apply();
    actions.touchRecipe();
  }
}
/** How the sheet is shown: kept with the map, but no step of its history. */
export function showSheet({ state, follow }: Board, how: Pick<Partial<TracingSheet>, 'opacity' | 'locked'>): void {
  if (!state.settings.tracing) return;
  state.settings.tracing = { ...state.settings.tracing, ...how };
  scheduleAutosave();
  follow();
}
export function pixelOf({ map }: Board, event: MouseEvent): Vec2 {
  const box = map.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
}
export function groundOf(board: Board, { x, y }: Vec2): Vec2 {
  const [wx, wy] = screenToWorld(board.view(), board.size.width, board.size.height, x, y);
  return { x: wx, y: wy };
}
export function screenOf(board: Board, point: Vec2): Vec2 {
  const [x, y] = worldToScreen(board.view(), board.size.width, board.size.height, point.x, point.y);
  return { x, y };
}

const NS = 'http://www.w3.org/2000/svg';
const MARKS = {
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3M12 14.500v2.500',
  unlock: 'M6 11h12v9H6zM8.500 11V7a3.500 3.500 0 0 1 6.700-1.400M12 14.500v2.500',
  ruler: 'M2.500 15.500L15.500 2.500l6 6-13 13zM6.500 11.500l2 2M9.500 8.500l3 3M12.500 5.500l2 2',
  pins: 'M7 3a4 4 0 0 1 4 4c0 3-4 7-4 7s-4-4-4-7a4 4 0 0 1 4-4zM17 9a4 4 0 0 1 4 4c0 3-4 7-4 7s-4-4-4-7a4 4 0 0 1 4-4zM7 7h.01M17 13h.01',
  eye: 'M2 12c5-8 15-8 20 0-5 8-15 8-20 0zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  hidden: 'M2 12c5-8 15-8 20 0-5 8-15 8-20 0zM4 20L20 4',
  remove: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  turn: 'M20 11a8 8 0 1 0-2.500 6.500M20 5v6h-6',
  sheet: 'M5 3h10l4 4v14H5zM15 3v4h4M8 17c2-6 4 1 8-6',
  blank: 'M4 5h16v14H4zM7 8h10v8H7z',
} as const;
export type Mark = keyof typeof MARKS;
export function drawMark(mark: Mark): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg'),
    path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'bt-line');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', MARKS[mark]);
  svg.append(path);
  return svg;
}
export function markButton(mark: Mark, title: string, run: () => void): HTMLButtonElement {
  const element = button('', run, 'bt-sq', drawMark(mark));
  setTitle(element, title);
  return element;
}
export const handle = (className: string, title: string): HTMLButtonElement => {
  const element = make('button', `bt-t-handle ${className}`);
  setTitle(element, title);
  return element;
};

/** Follows one pointer from `element`; `start` gives what the drag does, or nothing. */
export function dragged(element: HTMLElement, start: (event: PointerEvent) => { move(event: PointerEvent): void; end(kept: boolean): void } | undefined): void {
  let drag: ReturnType<typeof start>,
    id = -1;
  element.addEventListener('pointerdown', event => {
    if (event.button || drag) return;
    drag = start(event);
    if (!drag) return;
    id = event.pointerId;
    element.setPointerCapture(id);
    event.stopPropagation();
  });
  element.addEventListener('pointermove', event => {
    if (event.pointerId === id) drag?.move(event);
  });
  for (const type of ['pointerup', 'pointercancel'] as const)
    element.addEventListener(type, event => {
      if (event.pointerId !== id) return;
      const over = drag;
      drag = undefined;
      id = -1;
      over?.end(type === 'pointerup');
    });
}
