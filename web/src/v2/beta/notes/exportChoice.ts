/**
 * The export window when the map has notes: whether they are drawn on the picture, with or without the private ones,
 * and what a file keeps out. A picture with marks is a new one, painted over.
 */
import type { PageState } from '../../page/contract';
import { hasPrivatePart, sharedPin } from '../../gameNotes';
import { canvasPng } from '../../../ui/canvasExport';
import { make, setText } from '../dom';
import { paintSeal, sealOf } from './seal';
import './exportChoice.css';

/** A picture of the map seen from above: its size, the metres at its middle and its pixels per metre. */
interface Frame {
  view: { cx: number; cy: number; scale: number };
  width: number;
  height: number;
}
const PICTURES = new Set(['png', 'capture', 'svg']),
  /** These carry the whole recipe: the project file alone keeps the private notes. */
  RECIPES = new Set(['project', 'recipe']);

export interface ExportChoice {
  /** Shows what fits the format chosen in the window. */
  sync(format: string): void;
  /** Ends the name of a picture's file. */
  suffix(format: string): string;
  picture(blob: Blob, frame: Frame): Promise<Blob>;
  view(blob: Blob): Promise<Blob>;
}

const choices = new WeakMap<PageState, ExportChoice>();
/** The page's one choice, put in its export window the first time it is asked for. */
export function exportChoice(state: PageState, before: () => Element): ExportChoice {
  let choice = choices.get(state);
  if (!choice) choices.set(state, (choice = mountExportChoice(state, before())));
  return choice;
}
function mountExportChoice(state: PageState, before: Element): ExportChoice {
  const box = make('fieldset', 'export-notes'),
    legend = make('legend', '', 'Notes'),
    says = make('p', 'hint'),
    lines = make('div');
  says.setAttribute('role', 'status');
  const check = (label: string, checked: boolean): HTMLInputElement => {
    const line = make('label'),
      input = make('input');
    Object.assign(input, { type: 'checkbox', checked });
    input.onchange = () => sync(format);
    line.append(input, make('span', '', label));
    lines.append(line);
    return input;
  };
  const drawn = check('Draw the notes on the picture', true),
    own = check('With the private notes', false);
  box.append(legend, lines, says);
  box.hidden = true;
  before.before(box);
  let format = '';

  const fits = (kind: string): boolean => !!state.settings.pins?.length && PICTURES.has(kind);
  /** The private notes go in this picture. */
  const withOwn = (): boolean => drawn.checked && own.checked && hasPrivatePart(state.settings);
  function sync(next: string): void {
    format = next;
    const picture = fits(next),
      file = (RECIPES.has(next) || next === 'binary') && hasPrivatePart(state.settings);
    box.hidden = !picture && !file;
    if (box.hidden) return;
    // Notes are drawn on pixels only.
    const drawing = picture && next !== 'svg';
    lines.hidden = legend.hidden = !drawing;
    own.parentElement!.hidden = !drawn.checked || !hasPrivatePart(state.settings);
    if (next === 'binary') setText(says, 'Your private notes are in this file: keep it for yourself.');
    else if (file) setText(says, 'Private notes stay out of this file. Save map keeps them.');
    else if (!drawing || !drawn.checked) setText(says, 'No note goes in this file.');
    else if (withOwn()) setText(says, 'The whole map, with the numbers of all the notes. Their secrets are not written on it.');
    else setText(says, 'Left out: the secrets and the hidden notes.');
  }

  /** `width`: of the frame `at` works in; `size`: a seal, in its pixels. */
  async function finish(blob: Blob, width: number, at: (x: number, y: number, out: [number, number]) => boolean, size: number): Promise<Blob> {
    if (!drawn.checked || !state.settings.pins?.length) return blob;
    const source = await createImageBitmap(blob),
      picture = make('canvas'),
      k = source.width / width;
    Object.assign(picture, { width: source.width, height: source.height });
    const ctx = picture.getContext('2d')!;
    ctx.drawImage(source, 0, 0);
    source.close();
    try {
      const spot: [number, number] = [0, 0],
        all = withOwn();
      (state.settings.pins ?? []).forEach((pin, i) => {
        const shown = all ? pin : sharedPin(pin);
        if (!shown || !at(pin.x, pin.y, spot)) return;
        paintSeal(ctx, k * spot[0], k * spot[1], k * size, all ? sealOf(pin) : { wax: false, hidden: false }, String(i + 1), shown.showText ? shown.text : '');
      });
      return await canvasPng(picture);
    } finally {
      picture.width = picture.height = 0;
    }
  }
  return {
    sync,
    suffix: kind => (fits(kind) && kind !== 'svg' && withOwn() ? '.private' : ''),
    picture(blob, { view: { cx, cy, scale }, width, height }) {
      return finish(
        blob,
        width,
        (x, y, out) => {
          out[0] = (x - cx) * scale + width / 2;
          out[1] = (y - cy) * scale + height / 2;
          return true;
        },
        Math.max(32, Math.max(width, height) / 46),
      );
    },
    view(blob) {
      const projection = state.client.viewer.projection();
      return finish(blob, document.querySelector('#map')!.clientWidth, (x, y, out) => projection.project(x, y, out), 34);
    },
  };
}
