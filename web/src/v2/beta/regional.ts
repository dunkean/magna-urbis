/** The roads that leave the map, by class, and the button that makes the regional roads, before the towns or again with them: beside the road tool of every interface that has no other place for them. */
import type { PageActions, PageState } from '../page/contract';
import { mountRegionalExitsPanel } from '../regionalExitsPanel';
import { canMakeRegionalRoads, hasRegionalRoads, makeRegionalRoads } from '../page/regionalRoads';
import { button, make, query, setText } from './dom';

export interface RegionalRoads {
  element: HTMLElement;
  sync(): void;
  dispose(): void;
}
const FIRST = 'Make the roads',
  AGAIN = 'Make the roads again',
  BEFORE = 'With no town on the map yet, the roads cross it from edge to edge. The towns made afterwards join them.',
  WITH = 'The regional roads are made with the places, from town to town and out of the map. Making them again keeps the places and the roads you drew.';
/** `remade` runs once the roads are made. */
export function regionalRoads(state: PageState, actions: PageActions, remade: () => void): RegionalRoads {
  const element = make('section', 'bt-regional'),
    host = make('div', 'bt-exits'),
    exits = mountRegionalExitsPanel(host, {
      id: 'bt-regional-exit',
      hint: 'Roads that leave the map, by class. The number beside each says how many the ground allowed.',
      getSettings: () => state.settings,
      getWorld: () => state.world,
      onChange: () => {
        actions.touchRecipe();
        state.regionControls?.sync();
      },
      disabled: () => state.busy || state.settings.runtime?.backend === 'typescript',
    }),
    run = button(FIRST, () => void makeRegionalRoads(state, actions).then(remade)),
    note = make('p', 'bt-note', BEFORE);
  // The button first: below the counts it leaves the visible part of a short tray.
  element.append(run, host, note);
  return {
    element,
    sync() {
      exits.sync();
      setText(run.firstElementChild as HTMLElement, hasRegionalRoads(state) ? AGAIN : FIRST);
      setText(note, state.world?.settlements?.length ? WITH : BEFORE);
      // Roads being edited come first: they are finished or cancelled before the others are made again.
      run.disabled = !canMakeRegionalRoads(state) || query('.v2-road-session')?.dataset.pending === 'true';
    },
    dispose: () => exits.dispose(),
  };
}
