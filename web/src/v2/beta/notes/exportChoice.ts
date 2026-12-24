/**
 * The export window when the map has notes or fog: the players' picture or the master's, what is left out, and the marks
 * drawn on the picture. The players' picture is a new one, painted over: nothing hidden stays in the file.
 */
import type { PageState } from '../../page/contract';
import { hasGameNotes, hasMastersPart, playersPin } from '../../gameNotes';
import { canvasPng } from '../../../ui/canvasExport';
import { isTilted } from '../../../render/world/camera';
import { make, setText, words } from '../dom';
import { fogShape, paintFog } from './fog';
import { isRevealed, revealsUpTo } from './reveal';
import { paintSeal, sealOf } from './seal';
import './exportChoice.css';

type Version = 'players' | 'master';
/** A picture of the map: its size and, seen from above, the metres at its middle and its pixels per metre. */
interface Frame {
  view?: { cx: number; cy: number; scale: number };
  width: number;
  height: number;
}
const PICTURES = new Set(['png', 'capture', 'svg']),
  /** These carry the whole recipe: the project file alone keeps the master's part. */
  RECIPES = new Set(['project', 'recipe']),
  EMPTY = new Set(['names', 'seed', 'heightmap']);

export interface ExportChoice {
  /** Shows what fits the format chosen in the window. */
  sync(format: string): void;
  /** Ends the name of a picture's file. */
  suffix(format: string): string;
  /** Throws when the players' version cannot be made in this format. */
  check(format: string): void;
  picture(blob: Blob, frame: Required<Frame>): Promise<Blob>;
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
  const box = make('fieldset', 'export-players'),
    legend = make('legend', '', 'For whom?'),
    drawn = make('input'),
    drawnLabel = make('label'),
    says = make('p', 'hint'),
    inputs = {} as Record<Version, HTMLInputElement>,
    lines = make('div');
  says.setAttribute('role', 'status');
  for (const [version, label] of [
    ['players', 'Players’ version'],
    ['master', 'Master’s version'],
  ] as const) {
    const line = make('label'),
      input = (inputs[version] = make('input'));
    Object.assign(input, { type: 'radio', name: 'export-players', value: version, checked: version === 'players' });
    input.onchange = () => sync(format);
    line.append(input, make('span', '', label));
    lines.append(line);
  }
  drawn.type = 'checkbox';
  drawn.checked = true;
  drawn.onchange = () => sync(format);
  drawnLabel.append(drawn, make('span', '', 'Draw the notes on the picture'));
  box.append(legend, lines, drawnLabel, says);
  box.hidden = true;
  before.before(box);
  let format = '';

  const version = (): Version => (inputs.master.checked ? 'master' : 'players');
  const fogged = (): boolean => !!state.settings.players?.fog;
  const fits = (kind: string): boolean => hasGameNotes(state.settings) && PICTURES.has(kind);
  function sync(next: string): void {
    format = next;
    const picture = fits(next),
      concerned = (hasGameNotes(state.settings) || hasMastersPart(state.settings)) && !EMPTY.has(next) && (picture || (RECIPES.has(next) || next === 'binary' ? hasMastersPart(state.settings) : fogged()));
    box.hidden = !concerned;
    if (!concerned) return;
    // Notes are drawn on pixels only: without fog, an SVG is the same for all.
    const drawing = picture && next !== 'svg',
      whole = 'This file holds the whole map, without the fog. No note goes in it.';
    lines.hidden = legend.hidden = !drawing && !(picture && fogged());
    drawnLabel.hidden = !drawing || !state.settings.pins?.length;
    if (next === 'binary') setText(says, 'Your secrets, hidden notes and fog are in this file: keep it for yourself.');
    else if (RECIPES.has(next)) setText(says, 'Secrets, hidden notes and fog stay out of this file. Save map keeps them.');
    else if (!picture) setText(says, whole);
    else if (version() === 'master') setText(says, drawing && drawn.checked ? 'The whole map, with the numbers of all the notes. Their secrets are not written on it.' : whole);
    else if (!drawing) setText(says, fogged() ? 'An SVG would keep what the fog hides. Choose a PNG for the players.' : whole);
    else setText(says, fogged() ? 'Left out: the unexplored country, the secrets and the hidden notes.' : 'Left out: the secrets and the hidden notes.');
  }
  function check(kind: string): void {
    if (!fits(kind) || version() === 'master' || !fogged()) return;
    if (kind === 'svg') throw new Error(words('An SVG would keep what the fog hides. Choose a PNG for the players.'));
    if (kind === 'capture' && isTilted(state.client.viewer.getView())) throw new Error(words('The players’ map is seen from above. Leave the 3D view first.'));
  }

  /** `at`: where the ground is in the frame; `size`: a seal, in its pixels. */
  async function finish(blob: Blob, frame: Frame, at: (x: number, y: number, out: [number, number]) => boolean, size: number): Promise<Blob> {
    const forPlayers = version() === 'players',
      covered = forPlayers && fogged();
    if (!covered && (!drawn.checked || !state.settings.pins?.length)) return blob;
    const source = await createImageBitmap(blob),
      picture = make('canvas'),
      { width, height } = source,
      k = width / frame.width;
    Object.assign(picture, { width, height });
    const ctx = picture.getContext('2d')!,
      reveals = revealsUpTo(state.settings.players);
    ctx.drawImage(source, 0, 0);
    source.close();
    try {
      if (covered) {
        if (!frame.view) throw new Error('The fog needs a view from above.');
        const fog = make('canvas'),
          shape = fogShape(reveals);
        Object.assign(fog, { width, height });
        paintFog(fog.getContext('2d')!, { width, height, cx: frame.view.cx, cy: frame.view.cy, scale: frame.view.scale * k, dpr: (k * size) / 34 }, shape ? [shape] : [], width, 0);
        ctx.drawImage(fog, 0, 0);
        fog.width = fog.height = 0;
      }
      if (drawn.checked) {
        const spot: [number, number] = [0, 0];
        (state.settings.pins ?? []).forEach((pin, i) => {
          const shown = forPlayers ? playersPin(pin) : pin;
          if (!shown || (covered && !isRevealed(reveals, pin)) || !at(pin.x, pin.y, spot)) return;
          paintSeal(ctx, k * spot[0], k * spot[1], k * size, forPlayers ? { wax: false, hidden: false } : sealOf(pin), String(i + 1), shown.showText ? shown.text : '');
        });
      }
      return await canvasPng(picture);
    } finally {
      picture.width = picture.height = 0;
    }
  }
  return {
    sync,
    check,
    suffix: kind => (fits(kind) && (kind !== 'svg' || fogged()) ? `.${version()}` : ''),
    picture(blob, frame) {
      if (!hasGameNotes(state.settings)) return Promise.resolve(blob);
      const { cx, cy, scale } = frame.view;
      return finish(
        blob,
        frame,
        (x, y, out) => {
          out[0] = (x - cx) * scale + frame.width / 2;
          out[1] = (y - cy) * scale + frame.height / 2;
          return true;
        },
        Math.max(32, Math.max(frame.width, frame.height) / 46),
      );
    },
    view(blob) {
      if (!hasGameNotes(state.settings)) return Promise.resolve(blob);
      const { clientWidth: width, clientHeight: height } = document.querySelector('#map')!,
        { viewer } = state.client,
        view = viewer.getView(),
        projection = viewer.projection();
      return finish(blob, { width, height, ...(isTilted(view) ? {} : { view }) }, (x, y, out) => projection.project(x, y, out), 34);
    },
  };
}
