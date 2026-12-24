/** The sheet on the map and its handles. Children of one element that a single transform moves with the camera. */
import { isTilted } from '../../../render/world/camera';
import { words, make } from '../dom';
import { changeSheet, dragged, groundOf, handle, pixelOf, type Board } from './board';
import { onMap, shownOpacity, stretched, turned, type Placement, type TracingSheet } from './model';
import { pictureUrl } from './picture';
import { sheetTransform } from './view';

const STILL_PX = 3;

export interface Sheet {
  element: HTMLElement;
  /** `through`: the pointer goes to the map below. `faint`: the map must be read under it. */
  show(how: { through: boolean; hidden: boolean; faint: boolean }): void;
  /** Moves with the camera; false where a sheet cannot lie on the ground. */
  follow(): boolean;
}

export function createSheet(board: Board): Sheet {
  const element = make('div', 'bt-t-sheet'),
    picture = make('img'),
    corners = [0, 1, 2, 3].map(index => handle(`bt-t-corner bt-t-corner-${index}`, 'Pull to resize')),
    turner = handle('bt-t-turner', 'Pull to turn');
  picture.alt = '';
  picture.draggable = false;
  element.dataset.illustrationExclude = '';
  element.append(picture, ...corners, turner);

  const keep =
    (label: string, from: TracingSheet) =>
    (kept: boolean): void => {
      const next = board.sheet();
      board.preview(undefined);
      if (kept && next && next !== from) changeSheet(board, label, next);
    };
  /** A drag that turns a placement into another, from the ground grabbed to the ground now under the pointer. */
  function gesture(target: HTMLElement, label: string, place: (from: TracingSheet, grabbed: { x: number; y: number }, now: { x: number; y: number }) => Placement): void {
    dragged(target, event => {
      const from = board.sheet();
      // Without a map there is nothing to place it on: the paper itself moves the view.
      if (!from || isTilted(board.view()) || (target === picture && !board.state.world)) return undefined;
      const first = pixelOf(board, event),
        grabbed = groundOf(board, first);
      let moved = false;
      return {
        move(next) {
          const at = pixelOf(board, next);
          moved ||= Math.hypot(at.x - first.x, at.y - first.y) > STILL_PX;
          if (moved) board.preview({ ...from, ...place(from, grabbed, groundOf(board, at)) });
        },
        end: keep(label, from),
      };
    });
  }
  gesture(picture, 'Sheet moved', (from, grabbed, now) => ({ ...from, x: from.x + now.x - grabbed.x, y: from.y + now.y - grabbed.y }));
  gesture(turner, 'Sheet turned', turned);
  corners.forEach((corner, index) =>
    gesture(corner, 'Sheet resized', (from, _grabbed, now) => {
      const at = (i: number) => onMap(from, { x: i === 1 || i === 2 ? from.width : 0, y: i > 1 ? from.height : 0 });
      return stretched(from, at((index + 2) % 4), at(index), now);
    }),
  );
  // The wheel zooms the map through the paper.
  element.addEventListener(
    'wheel',
    event => {
      if (!board.state.world) return;
      event.preventDefault();
      event.stopPropagation();
      board.state.canvas.dispatchEvent(new WheelEvent('wheel', event));
    },
    { passive: false },
  );

  let shown = '',
    faint = false,
    drawn = '';
  function follow(): boolean {
    const sheet = board.sheet();
    if (!sheet) return true;
    if (sheet.id !== shown) {
      const { id } = sheet;
      shown = id;
      picture.removeAttribute('src');
      void pictureUrl(id).then(url => {
        if (shown !== id) return;
        if (url) picture.src = url;
        else if (board.sheet()?.id === id) {
          // The recipe came without its picture: another browser, or storage emptied.
          delete board.state.settings.tracing;
          shown = '';
          board.follow();
          board.actions.toast(words('The picture of the tracing paper is no longer in this browser.'));
        }
      });
    }
    const view = board.view(),
      transform = sheetTransform(sheet, view, board.size.width, board.size.height);
    element.style.visibility = transform ? '' : 'hidden';
    if (!transform) return false;
    const size = `${sheet.width} ${sheet.height}`;
    if (size !== drawn) {
      drawn = size;
      element.style.width = `${sheet.width}px`;
      element.style.height = `${sheet.height}px`;
    }
    element.style.transform = transform;
    // The handles keep their size on screen.
    element.style.setProperty('--bt-t-unit', String(1 / (sheet.metresPerPixel * view.scale)));
    element.classList.toggle('is-tilted', isTilted(view));
    element.classList.toggle('is-scaled', !!sheet.scaled || !board.state.world);
    picture.style.opacity = String(shownOpacity(faint ? Math.min(0.25, sheet.opacity) : sheet.opacity));
    return true;
  }
  return {
    element,
    show(how) {
      faint = how.faint;
      element.classList.toggle('is-through', how.through);
      element.hidden = how.hidden;
    },
    follow,
  };
}
