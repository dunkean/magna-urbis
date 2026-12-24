/** The two cards of the new map's tray, beside "Draw the map". */
import type { PageActions, PageState } from '../../page/contract';
import { terrainCapability } from '../../../../../rust/bridge/terrainDefinition';
import { setMapDimensions } from '../../mapDimensions';
import { formatDistance, getDistanceUnit } from '../../units';
import { button, make, setText } from '../dom';
import { askTracing } from './ask';
import { drawMark, type Mark } from './board';
import { blankSize } from './blank';

function card(mark: Mark, title: string, run: () => void): { element: HTMLButtonElement; small: HTMLElement } {
  const element = make('button', 'bt-t-card'),
    words = make('span'),
    small = make('small');
  words.append(make('b', '', title), small);
  element.append(drawMark(mark), words);
  element.onclick = run;
  return { element, small };
}
const about = (metres: number): string => formatDistance(Number(metres.toPrecision(3)), getDistanceUnit());
/** `refresh` runs with the tray's own controls. */
export function tracingCards(state: PageState, actions: PageActions, refresh: (run: () => void) => void): HTMLElement[] {
  const blank = card('blank', 'Blank sheet', () => askTracing('blank')),
    paper = card('sheet', 'Tracing paper', () => askTracing('pick')),
    /** The land of the settings may take the size of the picture too. */
    sized = button('', () => {
      const { width, height } = blankSize(state.settings);
      setMapDimensions(state.settings, width, height);
      actions.syncControls();
      actions.touchRecipe();
    }),
    choices = button('All the choices', () => askTracing('choices'), 'bt-quiet bt-t-choices');
  refresh(() => {
    const { width, height } = blankSize(state.settings);
    blank.element.disabled = paper.element.disabled = state.busy;
    setText(blank.small, 'Level dry ground and nothing else: {width} × {height}', { width: about(width), height: about(height) });
    setText(paper.small, state.settings.tracing ? 'Another picture' : 'A picture to draw over: it stays on this computer');
    const { settings } = state,
      now = blankSize({ ...settings, tracing: undefined });
    sized.hidden = !settings.tracing?.scaled || (now.width === width && now.height === height) || Math.max(width, height) > terrainCapability(settings.terrain ?? {}).maxWidth;
    setText(sized, 'Same size for the land');
    choices.hidden = !state.settings.tracing || !!state.world;
  });
  return [blank.element, paper.element, sized, choices];
}
