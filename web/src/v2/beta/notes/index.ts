/**
 * The game master's notes and the players' map: sealed notes on the map (M, right-click, Drop a note), the session book,
 * the curtain between the master's map and the players', and the fog the party lifts. Nothing is drawn nor listened to
 * per frame until one of them is used.
 */
import type { PageActions, PageState } from '../../page/contract';
import type { MapPin } from '../../contracts';
import type { Vec2 } from '../../../gen/types';
import { button, line, make, query, setTitle, words } from '../dom';
import type { ToolId } from '../slots';
import { findNotes, mountBook } from './book';
import { createDesk, goTo, nameUnder, pinPlace, splitOf } from './desk';
import { mountLayer } from './layer';
import { mountPlayers } from './players';
import { mountSheet } from './sheet';
import { onNotesAsked } from './ask';

const STILL_PX = 5,
  /** The players' panel and its margins. */
  PANEL = 380,
  PHONE = matchMedia('(max-width: 720px)');
/** Words that lead to the notes, beside their names: people type them in their own language or in English. */
const ALSO = { note: 'note secret pin seal epingle aiguille chincheta alfinete', book: 'book session notes print journal', players: 'players fog curtain brouillard joueurs fow' };
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

interface Host {
  on(): boolean;
  tool(): ToolId | 'new';
  choose(tool: ToolId): void;
  closeCard(): void;
  room(): { left: number; top: number; right: number; bottom: number };
}
export interface Notes {
  /** The panes, for the interface's root. */
  panes: HTMLElement[];
  /** Rows for the search: the notes that hold `wanted`, and the tools. */
  find(wanted: string): { label: string; where: string; run(): void }[];
  /** The pointer is over what the players see: nothing there answers to it. */
  covers(): boolean;
  sync(): void;
  show(on: boolean): void;
}

export function mountNotes(state: PageState, actions: PageActions, host: Host): Notes {
  const map = query('#map')!,
    { canvas } = state,
    pointer: { x: number; y: number; inside: boolean } = { x: 0, y: 0, inside: false };
  let placing = false,
    on = false;
  const desk = createDesk(state, actions, map, () => refresh()),
    layer = mountLayer(desk, index => openNote(index)),
    sheet = mountSheet(desk, () => {
      const free = host.room();
      // Beside the players' panel, not over it.
      return desk.showing.curtain === undefined || desk.showing.table || PHONE.matches ? free : { ...free, right: Math.min(free.right, map.clientWidth - PANEL) };
    }),
    book = mountBook(
      desk,
      index => openNote(index),
      () => place(),
    ),
    players = mountPlayers(
      desk,
      layer,
      () => book.toggle(),
      () => sheet.close(),
    ),
    toggle = button('Players', () => players.toggle(), '', line('eye')),
    tab = make('div', 'bt-pane bt-n-tab');
  tab.append(toggle);
  setTitle(toggle, 'What the players see: a curtain over the map');

  function openNote(index: number, fresh = false): void {
    if (!desk.showing.table) host.closeCard();
    sheet.open(index, fresh);
  }
  function refresh(): void {
    if (!on) return;
    layer.rebuild();
    players.sync();
    book.sync();
    toggle.setAttribute('aria-pressed', String(desk.showing.curtain !== undefined));
  }
  /** A note at a pixel of the map, named after what is there. */
  function drop(sx: number, sy: number): void {
    const ground = state.world && !state.busy ? state.client.groundAt(sx, sy, map.clientWidth, map.clientHeight) : undefined;
    if (!ground) return;
    const at: Vec2 = pinPlace(desk, ground),
      text = nameUnder(desk, ground).slice(0, 80),
      pin: MapPin = { ...at, ...(text ? { text } : {}) };
    endPlacing();
    desk.change(words('New note'), settings => (settings.pins = [...(settings.pins ?? []), pin]));
    openNote(desk.pins().length - 1, true);
  }
  function place(): void {
    if (!state.world) return;
    players.rest();
    if (host.tool() !== 'select') host.choose('select');
    placing = true;
    map.classList.add('bt-n-placing');
    actions.toast(words('Click on the map to drop a note.'));
  }
  function endPlacing(): void {
    placing = false;
    map.classList.remove('bt-n-placing');
  }

  // ---- the ways to a note: the next click, the right button, the M key
  const spot = (event: MouseEvent): { x: number; y: number } => {
    const box = map.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const playersSide = (x: number): boolean => desk.showing.table || (desk.showing.curtain !== undefined && x < splitOf(desk.showing, map.clientWidth));
  let pressed: { x: number; y: number; button: number } | undefined;
  canvas.addEventListener('pointerdown', event => (pressed = { x: event.clientX, y: event.clientY, button: event.button }));
  canvas.addEventListener('pointermove', event => {
    pointer.x = event.offsetX;
    pointer.y = event.offsetY;
    pointer.inside = true;
  });
  canvas.addEventListener('pointerleave', () => (pointer.inside = false));
  const still = (event: MouseEvent, which: number): boolean => !!pressed && pressed.button === which && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= STILL_PX;
  canvas.addEventListener('pointerup', event => {
    // A right drag turns the camera; a right click that did not move drops a note.
    if (!on || event.button !== 2 || !still(event, 2) || !['select', 'building', 'name'].includes(host.tool()) || players.brushing()) return;
    const { x, y } = spot(event);
    if (!playersSide(x)) drop(x, y);
  });
  map.addEventListener(
    'click',
    event => {
      if (!on || !placing || event.target !== canvas || !still(event, 0)) return;
      event.stopPropagation();
      const { x, y } = spot(event);
      drop(x, y);
    },
    true,
  );
  // On the players' screen the page keeps to the map: no shortcut of the master works there.
  const TABLE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '=', '0', 'F11', 'Tab', 'Enter', ' ']);
  window.addEventListener(
    'keydown',
    event => {
      if (!on || !desk.showing.table) return;
      if (event.key === 'Escape' && !sheet.element.hidden) sheet.close();
      else if (event.key === 'Escape') players.leaveTable();
      else if (TABLE_KEYS.has(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener('keydown', event => {
    if (!on || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat || document.querySelector('dialog[open]')) return;
    if ((event.target as Element | null)?.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable]')) return;
    if (event.key === 'Escape' && (placing || players.brushing())) {
      endPlacing();
      players.rest();
      event.preventDefault();
    } else if (event.key.toLowerCase() === 'm' && !event.shiftKey && state.world) {
      event.preventDefault();
      if (pointer.inside && !playersSide(pointer.x) && !players.brushing()) drop(pointer.x, pointer.y);
      else place();
    }
  });
  // Another tool of the page takes the pointer.
  window.addEventListener('v2-edit-mode', event => {
    const token = (event as CustomEvent<string>).detail;
    if (!on || ['navigate', '3d', 'busy', 'family'].includes(token) || host.tool() === 'select') return;
    endPlacing();
    players.rest();
  });
  onNotesAsked(wish => on && (wish === 'place' ? place() : book.toggle(true)));
  window.addEventListener('v2-recipe-change', () => {
    if (!on) return;
    refresh();
    sheet.sync();
  });

  return {
    panes: [tab, sheet.element, book.element, players.panel],
    covers: () => on && playersSide(pointer.x),
    find(wanted) {
      const where = words('Notes'),
        pins = desk.pins(),
        tools = [
          { label: words('Drop a pin'), also: ALSO.note, run: place },
          { label: words('Session book'), also: ALSO.book, run: () => book.toggle(true) },
          { label: words('The players’ map'), also: ALSO.players, run: () => desk.showing.curtain === undefined && players.toggle() },
          { label: words('Fog brush'), also: ALSO.players, run: () => players.brush() },
          { label: words('Party token'), also: ALSO.players, run: () => players.party() },
          { label: words('Show to the players'), also: ALSO.players, run: () => players.table() },
        ];
      return [
        ...tools.filter(({ label, also }) => plain(label).includes(wanted) || (wanted.length > 1 && also.split(' ').some(word => word.startsWith(wanted)))).map(({ label, run }) => ({ label, where, run })),
        ...findNotes(pins, wanted)
          .slice(0, 8)
          .map(index => ({
            label: `${index + 1}. ${pins[index].text || words('Note')}`,
            where,
            run: () => {
              goTo(desk, index);
              openNote(index);
            },
          })),
      ];
    },
    sync() {
      if (host.tool() !== 'select' && (placing || players.brushing())) {
        endPlacing();
        players.rest();
      }
      toggle.disabled = !state.world;
      if (!state.world && desk.showing.curtain !== undefined) players.toggle();
      refresh();
      sheet.sync();
    },
    show(next) {
      on = next;
      if (!on) {
        endPlacing();
        players.leaveTable();
        players.rest();
        sheet.close();
        desk.showing.curtain = undefined;
        players.sync();
        book.toggle(false);
      }
      document.body.classList.toggle('bt-n-on', on);
      layer.show(on);
      if (on) refresh();
    },
  };
}
