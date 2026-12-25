/**
 * The game master's notes: sealed notes on the map (M, right-click, Drop a note) and the session book. Nothing is drawn
 * nor listened to per frame until one of them is used.
 */
import type { PageActions, PageState } from '../../page/contract';
import type { MapPin } from '../../contracts';
import type { Vec2 } from '../../../gen/types';
import { query, words } from '../dom';
import type { ToolId } from '../slots';
import { findNotes, mountBook } from './book';
import { createDesk, goTo, nameUnder, pinPlace } from './desk';
import { mountLayer } from './layer';
import { mountSheet } from './sheet';
import { onNotesAsked } from './ask';

const STILL_PX = 5;
/** Words that lead to the notes, beside their names: people type them in their own language or in English. */
const ALSO = { note: 'note secret pin seal epingle aiguille chincheta alfinete', book: 'book session notes print journal' };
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
    sheet = mountSheet(desk, () => host.room()),
    book = mountBook(
      desk,
      index => openNote(index),
      () => place(),
    );

  function openNote(index: number, fresh = false): void {
    host.closeCard();
    sheet.open(index, fresh);
  }
  function refresh(): void {
    if (!on) return;
    layer.rebuild();
    book.sync();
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
    if (!on || event.button !== 2 || !still(event, 2) || !['select', 'building', 'name'].includes(host.tool())) return;
    const { x, y } = spot(event);
    drop(x, y);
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
  window.addEventListener('keydown', event => {
    if (!on || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat || document.querySelector('dialog[open]')) return;
    if ((event.target as Element | null)?.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable]')) return;
    if (event.key === 'Escape' && placing) {
      endPlacing();
      event.preventDefault();
    } else if (event.key.toLowerCase() === 'm' && !event.shiftKey && state.world) {
      event.preventDefault();
      if (pointer.inside) drop(pointer.x, pointer.y);
      else place();
    }
  });
  // Another tool of the page takes the pointer.
  window.addEventListener('v2-edit-mode', event => {
    const token = (event as CustomEvent<string>).detail;
    if (!on || ['navigate', '3d', 'busy', 'family'].includes(token) || host.tool() === 'select') return;
    endPlacing();
  });
  onNotesAsked(wish => on && (wish === 'place' ? place() : book.toggle(true)));
  window.addEventListener('v2-recipe-change', () => {
    if (!on) return;
    refresh();
    sheet.sync();
  });

  return {
    panes: [sheet.element, book.element],
    find(wanted) {
      const where = words('Notes'),
        pins = desk.pins(),
        tools = [
          { label: words('Drop a pin'), also: ALSO.note, run: place },
          { label: words('Session book'), also: ALSO.book, run: () => book.toggle(true) },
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
      if (host.tool() !== 'select' && placing) endPlacing();
      refresh();
      sheet.sync();
    },
    show(next) {
      on = next;
      if (!on) {
        endPlacing();
        sheet.close();
        book.toggle(false);
      }
      document.body.classList.toggle('bt-n-on', on);
      layer.show(on);
      if (on) refresh();
    },
  };
}
