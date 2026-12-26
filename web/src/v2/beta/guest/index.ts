/**
 * The free-standing tools of the new interface in the two others: the same modules, over their map. Notes and session
 * book, tracing paper and blank sheet, the frame of an export drawn on the map, the search, what a click would take, a
 * wall taken by a click in its town, a field or a wood by a click on it. The full interface gets their buttons here;
 * the simple one has its own (simple/shell.ts), which ask for them with the same events.
 */
import type { PageActions, PageState } from '../../page/contract';
import type { Vec2 } from '../../../gen/types';
import { onLanguageChange, translate } from '../../i18n';
import { landAt, landShapes } from '../../landShapes';
import { EMPTY_PICK_EVENT, SHEET_EVENT } from '../../page/entitySheet';
import { chooseInterface } from '../choice';
import { button, line, make, press, query, setText, setTitle, words } from '../dom';
import { caption, fieldsOf, said } from '../fields';
import { mountFinder, type Answer } from '../finder';
import { mountHover } from '../hover';
import { fold, goToPlace, namedThings, placesNamed } from '../named';
import { mountNotes } from '../notes';
import { askNotes } from '../notes/ask';
import { plateOf } from '../plate';
import { mountTracing } from '../tracing';
import { tracingCards } from '../tracing/cards';
import { mountWallPick } from '../wallPick';
import { mountWindows } from '../windows';
import { onFindAsked } from './ask';
import { guestSheet } from './sheet';
import betaCss from '../beta.css?inline';
import notesCss from '../notes/notes.css?inline';
import plateCss from '../plate/plate.css?inline';
import tracingCss from '../tracing/tracing.css?inline';
import guestCss from './guest.css?inline';

/** The buttons each interface shows, for the search. */
const ACTIONS = {
  full: '.app-header :is(button, a), .toolbar-row button, #header-menu button, .settlement-position-tools button, .source-switch button, .footer-actions button, #expert-open, #bt-guest-start button, #bt-guest-notes button',
  simple: '.simple-header button, .simple-rail button, .simple-view button',
};
/** Edit modes that leave the map free for a click: the pointer, the selection. */
const FREE = new Set(['navigate', 'buildings', 'selection']);
const FAMILIES = ['region', 'settlements', 'cities'] as const;

export function mountGuest(state: PageState, actions: PageActions): { show(on: boolean): void } {
  const root = make('div', 'bt-root'),
    style = make('style'),
    map = query('#map')!,
    simple = (): boolean => document.body.classList.contains('simple-ui');
  root.id = 'beta-guest';
  root.dataset.illustrationExclude = '';
  let on = false,
    held = false;

  /** The part of the map that nothing stands on, in its pixels. */
  function room(): { left: number; top: number; right: number; bottom: number } {
    const box = map.getBoundingClientRect(),
      beside = ['#places-panel', 'dialog.bt-window[open]'].flatMap(selector => query(selector)?.getClientRects()[0] ?? []),
      bar = query('.simple-bar')?.getClientRects()[0];
    return { left: simple() ? 16 : 72, top: bar ? bar.bottom - box.top + 10 : 16, right: Math.min(box.right, ...beside.map(({ left }) => left)) - box.left - 16, bottom: box.height - (simple() ? 80 : 60) };
  }
  const host = {
    on: () => on,
    tool: () => (held ? ('more' as const) : ('select' as const)),
    choose: (tool: string) => tool === 'select' && void window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'navigate' })),
    closeCard: () => press('#entity-sheet .entity-sheet-close'),
    room,
  };
  const notes = mountNotes(state, actions, host),
    tracing = mountTracing(state, actions, host),
    plate = plateOf(state),
    windows = mountWindows(() => {}, '#export-dialog');
  root.append(...notes.panes, ...tracing.panes);
  const hover = mountHover(state, () => {
    const shapes = landShapes(state, actions);
    if (!on || shapes.drawing()) return undefined;
    return shapes.active() ? 'land' : query<HTMLInputElement>('#inspect-mode')?.checked && query<HTMLSelectElement>('#inspect-target')?.value === 'any' ? 'all' : undefined;
  });
  mountWallPick(
    state,
    actions,
    () => on,
    () => host.choose('select'),
  );

  // ---- a field, a wood or a marsh taken by a click opens the tool that shapes it
  window.addEventListener(EMPTY_PICK_EVENT, event => {
    const point = (event as CustomEvent<Vec2>).detail;
    if (!on || !state.world || !landAt(state.world, point)) return;
    event.preventDefault();
    if (simple()) {
      press('[data-step="terrain"]');
      press('[data-tool="areas"]');
    } else {
      if (state.chain.family() !== 'map') state.chain.selectFamily('map');
      if (query('[data-editor-open="zones"]')?.getAttribute('aria-expanded') !== 'true') press('[data-editor-open="zones"]');
    }
    const shapes = landShapes(state, actions);
    shapes.start();
    shapes.select(point);
  });
  // One thing at a time on the left of the map: the sheet of the selection, or the book.
  window.addEventListener(SHEET_EVENT, event => on && (event as CustomEvent<readonly unknown[]>).detail.length && press('#beta-book:not([hidden]) .bt-sq'));

  // ---- the search
  const find = make('div', 'bt-pane bt-search bt-guest-find'),
    looking = make('label'),
    hint = make('span'),
    named = namedThings(state, actions),
    { field, results } = mountFinder(find, answers, () => (find.hidden = true));
  find.hidden = true;
  field.id = 'guest-search';
  looking.append(line('find'), field);
  find.append(looking, results);
  root.append(find);
  function openFind(): void {
    setText(hint, 'Find a setting, a place, an action');
    field.placeholder = hint.textContent!;
    find.hidden = false;
    field.focus();
  }
  /** The settings of the full interface; from the simple one, it opens on them. */
  function settings(typed: string): Answer[] {
    const out: Answer[] = [];
    for (const family of [...FAMILIES, 'look'] as const) {
      const home = query(family === 'look' ? '.view-strip > .workbench-advanced' : `#family-${family}`);
      if (!home) continue;
      const where = family === 'look' ? translate('Appearance') : (query(`#family-tab-${family} .chain-family-label`)?.textContent?.trim() ?? '');
      for (const row of fieldsOf(home)) {
        const label = caption(row);
        if (!said(label, fold(typed)) || out.some(each => each.label === label && each.where === where)) continue;
        out.push({
          label,
          where,
          run() {
            if (simple()) chooseInterface('full');
            if (family !== 'look') state.chain.selectFamily(family);
            const panel = row.closest<HTMLElement>('[popover]');
            if (panel && !panel.matches(':popover-open')) panel.showPopover();
            for (let fold = row.closest('details'); fold; fold = fold.parentElement?.closest('details') ?? null) fold.open = true;
            row.scrollIntoView({ block: 'center' });
            row.classList.add('bt-guest-found');
            setTimeout(() => row.classList.remove('bt-guest-found'), 2500);
          },
        });
        if (out.length > 23) return out;
      }
    }
    return out;
  }
  function answers(wanted: string, typed: string): Answer[] {
    const styles = query<HTMLSelectElement>('#map-style'),
      rows: Answer[] = [
        ...placesNamed(state, wanted, 6).map(({ label, place }) => ({ label, where: words('Places'), run: () => (goToPlace(state, place), actions.showInspector(place.key)) })),
        ...named(wanted, 8).map(({ label, kind, town, go }) => ({ label, where: [words(kind), town].filter(Boolean).join(' · '), run: go })),
        ...tracing.find(wanted),
        ...notes.find(wanted),
      ];
    for (const each of Array.from(document.querySelectorAll<HTMLElement>(ACTIONS[simple() ? 'simple' : 'full']))) {
      // A key or a line of help stands beside the name.
      const spoken = (each.querySelector('b') ?? (each.querySelector('kbd') ? each.querySelector('span') : each))?.textContent,
        label = (spoken && /\p{L}{2}/u.test(spoken) ? spoken : each.title || each.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      if (label && !each.hidden && !each.hasAttribute('disabled') && fold(label).includes(wanted) && !rows.some(row => row.label === label)) rows.push({ label, where: words('Action'), run: () => each.click() });
    }
    for (const option of Array.from(styles?.options ?? []))
      if (fold(option.textContent ?? '').includes(wanted)) rows.push({ label: option.textContent!, where: words('Style'), run: () => ((styles!.value = option.value), styles!.dispatchEvent(new Event('change', { bubbles: true }))) });
    return [...rows, ...settings(typed)];
  }
  onFindAsked(() => on && openFind());
  window.addEventListener('keydown', event => {
    if (!on || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || document.querySelector('dialog:modal')) return;
    event.preventDefault();
    openFind();
  });
  document.addEventListener('pointerdown', event => {
    if (!find.hidden && !find.contains(event.target as Node)) find.hidden = true;
  });

  // ---- the buttons of the full interface
  const refresh: (() => void)[] = [],
    start = make('section'),
    startCards = make('div'),
    startTitle = make('h4', '', 'Start from something else'),
    open = make('button', 'quiet'),
    book = make('div');
  start.id = 'bt-guest-start';
  // The last card belongs to the new interface: it brings back its own panel.
  startCards.append(...tracingCards(state, actions, run => refresh.push(run)).slice(0, 3));
  start.append(startTitle, startCards);
  query('#family-region .relief-sidebar-tools')?.after(start);
  open.id = 'guest-search-open';
  open.append(line('find'));
  query('.header-tools')?.prepend(open);
  book.id = 'bt-guest-notes';
  book.append(
    button('Drop a note', () => askNotes('place')),
    button('Session book', () => askNotes('book')),
  );
  query('#edit-labels')?.prepend(book);

  function sync(): void {
    if (!on) return;
    setTitle(open, 'Find a setting, a place, an action');
    refresh.forEach(run => run());
    notes.sync();
    tracing.sync();
  }
  let queued = false;
  const later = (): void => {
    if (!on || queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      sync();
    });
  };
  for (const key of ['updateWorld', 'setBusy', 'syncControls'] as const) {
    const run = actions[key] as (...args: unknown[]) => unknown;
    (actions as unknown as Record<string, unknown>)[key] = (...args: unknown[]) => {
      const result = run(...args);
      later();
      return result;
    };
  }
  window.addEventListener('v2-recipe-change', later);
  window.addEventListener('v2-edit-mode', event => {
    const token = (event as CustomEvent<string>).detail;
    if (['3d', 'busy', 'family'].includes(token)) return;
    held = !FREE.has(token);
    later();
  });
  onLanguageChange(later);
  window.addEventListener('resize', later);

  return {
    show(next) {
      on = next;
      document.body.classList.toggle('bt-guest', on);
      for (const each of [start, open, book]) each.hidden = !on;
      if (on) {
        style.textContent ||= guestSheet(betaCss + notesCss + tracingCss + plateCss) + guestCss;
        document.head.append(style);
        query('.map-area')!.append(root);
      } else {
        hover.clear();
        find.hidden = true;
        root.remove();
        style.remove();
      }
      windows.show(on);
      plate.show(on);
      notes.show(on);
      tracing.show(on);
      sync();
    },
  };
}
