/** What the parts of the notes share: the pins and the players' map of the project, and how they are shown now. */
import type { PageActions, PageState } from '../../page/contract';
import type { MapPin, V2Settings } from '../../contracts';
import type { PlayersMap } from '../../gameNotes';
import type { Vec2 } from '../../../gen/types';
import { landAt } from '../../landShapes';
import { entitiesAt } from '../../entityPick';
import { entityNameEntry } from '../../entityFacts';
import { featureDisplayName, settlementDisplayName } from '../../mapPresentation';
import { featureNameKey } from '../../../gen/names/identity';
import { mapBounds } from '../../mapDimensions';
import { editHistoryOf } from '../../page/editHistory';

export interface Showing {
  /** Where the curtain hangs, as a share of the map's width; absent: the master's map alone. */
  curtain?: number;
  /** The page is the players' (full screen, nothing to edit). */
  table: boolean;
  /** Replay up to this session; absent: all of them. */
  session?: number;
  /** The note whose sheet is open. */
  selected?: number;
  /** The sheet, in pixels of the map, for its thread. */
  sheet?: { left: number; top: number; width: number; height: number };
}
export interface Desk {
  state: PageState;
  actions: PageActions;
  map: HTMLElement;
  showing: Showing;
  pins(): MapPin[];
  players(): PlayersMap | undefined;
  /** One change of the notes or of the players' map, with its undo. */
  change(label: string, run: (settings: V2Settings) => void, coalesce?: string): void;
  /** The parts follow a change of `showing`. */
  refresh(): void;
}

/** The pixels of the map left of the curtain. */
export const splitOf = ({ curtain, table }: Showing, width: number): number => (table ? width : (curtain ?? 0) * width);

export function createDesk(state: PageState, actions: PageActions, map: HTMLElement, refresh: () => void): Desk {
  return {
    state,
    actions,
    map,
    showing: { table: false },
    pins: () => state.settings.pins ?? [],
    players: () => state.settings.players,
    change(label, run, coalesce) {
      const apply = (): void => run(state.settings),
        history = editHistoryOf(state);
      if (history) history.note(label, apply, coalesce);
      else {
        apply();
        actions.touchRecipe();
      }
    },
    refresh,
  };
}

/** The name of the smallest named thing at a place: a building, a street, a river, a wood, a town. */
export function nameUnder({ state }: Desk, point: Vec2): string {
  const { world, settings } = state;
  if (!world) return '';
  for (const entity of entitiesAt(world, point, 6 / state.client.viewer.getView().scale)) {
    if (entity.kind === 'settlement' && entity.town) {
      const wood = woodName(state, point);
      return wood || (settlementDisplayName(world, entity.town, settings) ?? '');
    }
    const entry = entityNameEntry(world, entity),
      name = entry && (featureDisplayName(world, entry.id, settings) || entry.text);
    if (name) return name;
  }
  return woodName(state, point);
}
function woodName({ world, settings }: PageState, point: Vec2): string {
  const area = world && landAt(world, point);
  if (!world || area?.kind !== 'forest') return '';
  const key = featureNameKey({ ...area }, 'forest', area.poly.map(p => `${p.x},${p.y}`).join(';')),
    entry = world.names?.entries.find(each => each.entityKey === key || each.id === key);
  return entry ? featureDisplayName(world, entry.id, settings) || entry.text : '';
}

/** A place of the map in whole metres, as pins are kept. */
export function pinPlace({ state }: Desk, { x, y }: Vec2): Vec2 {
  const { minX, minY, maxX, maxY } = mapBounds(state.world!);
  return { x: Math.max(Math.ceil(minX), Math.min(Math.floor(maxX), Math.round(x))), y: Math.max(Math.ceil(minY), Math.min(Math.floor(maxY), Math.round(y))) };
}
/** Brings a note to the middle of the map. */
export function goTo({ state, pins }: Desk, index: number): void {
  const pin = pins()[index];
  if (pin) state.client.viewer.setView({ ...state.client.viewer.getView(), cx: pin.x, cy: pin.y });
}
