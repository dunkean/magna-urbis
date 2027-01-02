/**
 * The new interface ("On the map"): the map takes the whole page, the tools stand at its foot, the card of an object
 * beside it, and every setting in one panel on the right. It owns no map state: it borrows the page's live controls
 * while it is shown and gives them back when another interface is chosen.
 */
import type { PageActions, PageState } from '../page/contract';
import { mapNotInCode } from '../cityCode';
import { editFeedback, type EditStatus, type PendingUpdate } from '../editFeedback';
import { settlementDisplayName } from '../mapPresentation';
import { isTilted } from '../../render/world/camera';
import { COMPACT_QUERY } from '../page/phoneLayout';
import { onLanguageChange, translate } from '../i18n';
import { chooseInterface } from './choice';
import { mountCard } from './card';
import { button, enter, line, make, painted, press, query, rose, setPlain, setText, setTitle, square, words } from './dom';
import { LAYERS_GROUP, mountAreaParts, mountLandParts, mountPaletteParts } from './landParts';
import { lightSheet } from './lightSheet';
import { mountHover } from './hover';
import { mountFinder, type Answer } from './finder';
import { fold, namedThings, townAnswers } from './named';
import { createLoan } from './loan';
import { mountSettings } from './settings';
import { mountSheets } from './sheets';
import { mountTools } from './tools';
import { movable } from './movable';
import { mountWindows } from './windows';
import { liveRoofsOf, ROOFS_EVENT } from '../interiors/live';
import { M as INSIDE } from '../interiors/messages';
import { mountNotes } from './notes';
import { plateOf } from './plate';
import { mountTracing } from './tracing';
import notesCss from './notes/notes.css?inline';
import tracingCss from './tracing/tracing.css?inline';
import { editHistoryOf } from '../page/editHistory';
import betaCss from './beta.css?inline';

const THEME_KEY = 'magna-urbis-beta-theme';
/** `original`: the colours of Magna Urbis since its first version. */
type Theme = 'original' | 'light' | 'dark';
const THEMES: [Theme, string][] = [
  ['original', 'Original colours'],
  ['light', 'Light colours'],
  ['dark', 'Dark colours'],
];

/** The page's stylesheets written for paper, then the interface's own: the order decides between equal rules. */
function mountTheme() {
  const paper = document.createElement('style'),
    own = document.createElement('style');
  paper.dataset.beta = own.dataset.beta = '';
  own.textContent = betaCss + notesCss + tracingCss;
  let theme: Theme = 'original',
    on = false,
    queued = 0;
  try {
    theme = THEMES.find(([name]) => name === localStorage.getItem(THEME_KEY))?.[0] ?? theme;
  } catch {
    /* Private mode: the original colours. */
  }
  const write = (): void => {
    queued = 0;
    if (on) paper.textContent = theme === 'light' ? lightSheet(owner => owner === paper || owner === own) : '';
  };
  // A window loaded on demand brings its own sheet.
  const watch = new MutationObserver(changes => {
    if (!queued && changes.some(change => Array.from(change.addedNodes).some(node => node instanceof HTMLStyleElement || (node instanceof HTMLLinkElement && node.rel === 'stylesheet')) && !Array.from(change.addedNodes).includes(own))) queued = window.setTimeout(write, 60);
  });
  function apply(): void {
    document.body.classList.toggle('beta-ui', on);
    for (const [name] of THEMES) document.body.classList.toggle(`beta-${name}`, on && theme === name);
  }
  return {
    theme: () => theme,
    show(next: boolean): void {
      on = next;
      if (on) {
        document.head.append(paper, own);
        write();
        watch.observe(document.head, { childList: true });
      } else {
        watch.disconnect();
        paper.remove();
        own.remove();
      }
      apply();
    },
    choose(next: Theme): void {
      theme = next;
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        /* Private mode: the choice lasts as long as the page. */
      }
      write();
      apply();
    },
  };
}

/** What stands on the right, where the settings do. */
const WINDOWS = 'dialog.bt-window[open], .building-window';

export function mountShell(state: PageState, actions: PageActions): { show(on: boolean): void } {
  const root = make('div', 'bt-root'),
    loan = createLoan(),
    theme = mountTheme(),
    compact = matchMedia(COMPACT_QUERY);
  root.id = 'beta-interface';
  let on = false;

  mountLandParts(state, actions);
  mountAreaParts(state);
  mountPaletteParts(state, actions);
  const settings = mountSettings(state, actions, loan, () => sync()),
    tools = mountTools(
      state,
      actions,
      loan,
      settings,
      () => on,
      () => card.close(),
    ),
    card = mountCard(
      state,
      actions,
      loan,
      settings,
      () => on,
      room,
      tools,
      () => later(),
    ),
    windows = mountWindows(() => {
      if (on && query('dialog.bt-window[open]')) {
        settings.close();
        // The window and what it frames need the map: the generation comes back with its button.
        if (tools.current() === 'new' && state.world) tools.choose('select');
      }
      sync();
    });

  // ---- the title: name of the map, its menu, and whether its code gives it back
  const title = make('header', 'bt-pane bt-title'),
    name = button('', () => menu.togglePopover(), 'bt-name'),
    nameText = make('span', 'bt-serif'),
    code = make('button', 'bt-code'),
    codeText = make('span'),
    heading = make('div');
  name.append(nameText, line('down'));
  name.id = 'beta-menu-open';
  code.append(codeText);
  // What waits is shown beside its redraw; what a code cannot give back goes in a file.
  code.onclick = () => (settings.waiting() ? settings.openWaiting() : press(code.dataset.state === 'broken' ? '#save-map' : '#city-code-chip-copy'));
  heading.append(name, code);
  const other = button('Full interface', () => chooseInterface('full'), 'bt-other');
  other.id = 'beta-leave';
  title.append(rose(), heading, other);

  /** The picture is taken from the map as shown: without the outline of the selection. */
  function illustrate(): void {
    card.close();
    press('.illustration-trigger, #illustration-open');
  }
  const menu = make('div', 'bt-pane bt-menu');
  menu.popover = 'auto';
  menu.id = 'beta-menu';
  const item = (label: string, run: () => void): HTMLButtonElement =>
    button(label, () => {
      menu.hidePopover();
      run();
    });
  const themes = THEMES.map(([name, label]) =>
      item(label, () => {
        theme.choose(name);
        sync();
      }),
    ),
    languages = make('select');
  setTitle(languages, 'Language');
  languages.onchange = () => enter(query<HTMLSelectElement>('#language-select'), languages.value);
  const group = (...items: HTMLElement[]): HTMLElement => {
    const box = make('div');
    box.append(...items);
    return box;
  };
  const mapActions = [
    item('New map', () => tools.choose('new')),
    item('Start from an empty page', () => press('#autosave-new')),
    item('Open a map', () => press('#import-open')),
    item('Open a code', () => press('#city-code-import')),
    item('Import a real place', () => press('#osm-open')),
    item('Import an Azgaar map', () => press('#city-code-open')),
    item('Crop map', () => press('#extent-open')),
  ];
  menu.append(
    group(...mapActions),
    group(
      item('Save map', () => press('#save-map')),
      item('Copy the code of this map', () => press('#city-code-chip-copy')),
      item('Copy for debugging', () => press('#city-code-chip-debug')),
    ),
    group(
      item('Export', () => press('#export-open')),
      item('Illustrate', illustrate),
      item('Battlemaps', () => press('#battlemaps-open')),
      item('JSON recipe', () => press('#expert-open')),
      item('Settings and engines', () => press('#hardware-open')),
      item('Reset every setting', () => press('#settings-reset')),
      item('Recent changes', () => press('#changelog-open')),
      item('Building gallery', () => press('#building-gallery-open')),
      item('Links', () => press('#project-links-open')),
      item('Download app', () => press('#desktop-download')),
    ),
    group(
      ...themes,
      item('Full interface', () => chooseInterface('full')),
      languages,
    ),
  );

  // ---- search over the settings, the places and the actions
  const search = make('div', 'bt-pane bt-search'),
    towns = make('button', 'bt-all bt-towns'),
    townCount = make('small'),
    { field, results, refresh: refreshFinder } = mountFinder(search, lookUp, undefined, towns),
    fieldKey = make('kbd'),
    everything = button('All settings', () => (settings.isOpen() ? settings.close() : settings.open()), 'bt-all', painted('settings-gear')),
    everythingCount = make('small');
  towns.append(painted('family-settlements'), make('span', '', 'Towns'), townCount);
  results.id = 'beta-results';
  towns.setAttribute('aria-controls', results.id);
  everything.id = 'beta-settings-open';
  everything.append(everythingCount);
  field.id = 'beta-search';
  setPlain(fieldKey, 'Ctrl K');
  const looking = make('label');
  looking.append(line('find'), field, fieldKey);
  search.append(looking, towns, everything, results);
  const named = namedThings(state, actions);
  function lookUp(wanted: string, typed: string): Answer[] {
    const rows = townAnswers(
      state,
      place => {
        tools.openTown(place.key);
        sheets.lower(false);
        sync();
      },
      wanted,
    );
    if (!wanted) return rows;
    const row = (label: string, where: string, run: () => void): void => void rows.push({ label, where, run });
    for (const thing of named(wanted, 8)) row(thing.label, [words(thing.kind), thing.town].filter(Boolean).join(' · '), thing.go);
    for (const action of Array.from(menu.querySelectorAll('button'))) if (!action.disabled && fold(action.textContent ?? '').includes(wanted)) row(action.textContent!, words('Action'), () => action.click());
    const noted = [...tracing.find(wanted), ...notes.find(wanted)];
    // An action of the menu is often an entry of a tool too: once is enough.
    rows.push(...noted, ...[...tools.entries(), ...lookEntries()].filter(({ label }) => fold(label).includes(wanted) && !rows.some(each => each.label === label) && !noted.some(each => each.label === label)));
    // One setting stands in several places: two of them are enough here, the panel's own search has them all.
    const shown = new Map<string, number>();
    for (const found of settings.find(typed, 24)) {
      const times = shown.get(found.label) ?? 0;
      shown.set(found.label, times + 1);
      if (times < 2) row(found.label, found.where, found.open);
    }
    return rows;
  }
  /** The styles by name, and the parts of the look drawn as pictures: they are not rows of a form. */
  function lookEntries(): { label: string; where: string; run(): void }[] {
    const where = words('Look'),
      source = query<HTMLSelectElement>('#map-style');
    return [
      ...Array.from(source?.options ?? []).map(option => ({ label: option.textContent ?? '', where: words('Style'), run: () => enter(source, option.value) })),
      ...['Style', 'Level of detail', 'House colours', 'Season and light', 'Month', 'Layers', LAYERS_GROUP].map(label => ({ label: words(label), where, run: () => settings.open('look', '') })),
      { label: words('Overview'), where: words('Map'), run: () => overview(true) },
    ];
  }
  window.addEventListener('keydown', event => {
    if (!on || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k' || document.querySelector('dialog:modal')) return;
    event.preventDefault();
    if (settings.isOpen()) return settings.search();
    // A docked window has the place of the search.
    windows.close();
    sync();
    field.focus();
  });

  // Escape closes the card, then puts the open tray away; a tool in hand has its own answer.
  window.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !on || event.defaultPrevented || document.querySelector('dialog[open], :popover-open') || (event.target as Element | null)?.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea')) return;
    const tool = tools.current();
    if (settings.isOpen() && ['select', 'more', 'new'].includes(tool)) settings.close();
    else if (['select', 'new'].includes(tool) && !card.element.hidden && state.client.viewer.navigation() === 'orbit') card.close();
    else if (tool === 'more' || (tool === 'new' && state.world)) tools.choose('select');
  });

  // ---- undo and what leaves the page
  const top = make('div', 'bt-pane bt-top'),
    undo = button('', () => void actions.undoEdit(), 'bt-undo', line('undo')),
    undoText = make('span'),
    redo = square('redo', 'Redo', () => void actions.redoEdit());
  undo.append(undoText);
  top.append(
    undo,
    redo,
    button('Illustrate', illustrate, 'bt-illustrate', line('brush')),
    button('Export', () => press('#export-open'), 'bt-main-button'),
  );

  // ---- scale and view
  const scale = make('div', 'bt-pane bt-scale'),
    scaleText = make('span'),
    rule = make('i'),
    whole = make('div', 'bt-overview'),
    wholeOpen = button('', () => overview(whole.hidden), 'bt-overview-open', rose());
  const scaleBox = make('div');
  scaleBox.append(scaleText, rule);
  scale.append(whole, wholeOpen, scaleBox);
  whole.hidden = true;
  setTitle(wholeOpen, 'Overview');
  /** The whole map in small, with its figures. */
  function overview(open: boolean): void {
    whole.hidden = !open;
    wholeOpen.setAttribute('aria-expanded', String(open));
  }
  // The camera of the tilted map: orbit, walk or fly, relief, trees, depth.
  const camera = make('div', 'bt-pane bt-camera');
  /** The button that folds a pane away and brings it back, as it was left. */
  const folding = (key: string, name: string, panes: readonly HTMLElement[], text = ''): HTMLButtonElement => {
    // A phone starts with the bars folded: its screen is for the map.
    const store = `magna.beta.folded.${compact.matches ? 'phone.' : ''}${key}`;
    const fold = button(text, () => set(!panes[0].classList.contains('bt-folded'), true), 'bt-put-away', line('down'));
    const set = (folded: boolean, keep = false): void => {
      for (const pane of panes) pane.classList.toggle('bt-folded', folded);
      setTitle(fold, folded ? `Show ${name}` : `Fold ${name}`);
      fold.setAttribute('aria-expanded', String(!folded));
      if (!keep) return;
      try {
        localStorage.setItem(store, folded ? '1' : '0');
      } catch {
        /* Private mode: the choice lasts as long as the page. */
      }
    };
    let folded = compact.matches;
    try {
      folded = (localStorage.getItem(store) ?? (folded ? '1' : '0')) === '1';
    } catch {
      /* Private mode: open. */
    }
    set(folded);
    return fold;
  };
  camera.append(folding('camera', 'the camera', [camera], 'Camera'));
  const view = make('div', 'bt-pane bt-view'),
    lookButton = button('', () => (settings.isOpen() ? settings.close() : settings.open('look', '')), 'bt-look', painted('family-display')),
    lookText = make('span'),
    layers = square('layers', LAYERS_GROUP, () => {
      settings.open('look', '');
      query(`[data-look-group="${LAYERS_GROUP}"]`)?.scrollIntoView({ block: 'start' });
    }),
    tilt = button('3D', () => press('#view3d'), 'bt-tilt'),
    roofs = button(INSIDE.roofs, () => liveRoofsOf(state)?.toggle(), 'bt-tilt bt-roofs');
  setTitle(roofs, INSIDE.roofsHelp);
  // Two fingers do it on a phone (beta.css).
  const zoom = [square('plus', 'Zoom in', () => press('#zoom-in')), square('minus', 'Zoom out', () => press('#zoom-out'))];
  for (const item of zoom) item.classList.add('bt-zoom');
  // The picture of the map is being drawn again: a turning ring on the picture of the style, once it lasts (beta.css).
  lookButton.append(lookText, make('i', 'bt-turning'));
  const drawing = query('#render-status');
  if (drawing)
    new MutationObserver(() => {
      lookButton.classList.toggle('bt-loading', !drawing.hidden);
      lookButton.setAttribute('aria-busy', String(!drawing.hidden));
    }).observe(drawing, { attributes: true, attributeFilter: ['hidden'] });
  view.append(
    lookButton,
    layers,
    tilt,
    roofs,
    ...zoom,
    square('fit', 'Fit map', () => press('#fit-map')),
  );

  // The quick bar and the Look panel share the scene controls.
  const seasons = make('div', 'bt-pane bt-seasons'),
    SEASON = (step: number): string => `.scene-season-icons [data-season="${step}"]`,
    seasonButtons = (['Winter', 'Spring', 'Summer', 'Autumn'] as const).map((name, i) => {
      const item = make('button', 'bt-sq'),
        picture = make('img');
      picture.alt = '';
      picture.draggable = false;
      setTitle(item, name);
      picture.src = query<HTMLImageElement>(`${SEASON(i * 3 + 1)} img`)?.src ?? '';
      item.replaceChildren(picture);
      return item;
    });
  seasons.setAttribute('role', 'group');
  // Any of the twelve months, under the pictures.
  const month = make('input', 'bt-month'),
    monthMenu = make('select');
  Object.assign(month, { type: 'range', min: '0', max: '11', step: '1' });
  state.sceneControls.bindMonths(month, monthMenu, seasonButtons);
  seasons.append(...seasonButtons, month, monthMenu);
  view.append(folding('view', 'the view bar', [view, seasons]));

  // Everything is measured before anything is written: a height inherited by the whole page makes the next measure restyle it.
  const inherit = (name: string, height: number): void => {
    if (document.body.style.getPropertyValue(name) !== `${height}px`) document.body.style.setProperty(name, `${height}px`);
  };
  const place = (): void => {
    const dock = tools.dock.offsetHeight,
      season = seasons.offsetHeight,
      beside = (innerWidth - tools.dock.offsetWidth) / 2 - 36,
      stacked = !compact.matches && beside < Math.max(view.offsetWidth, scale.offsetWidth),
      from = title.offsetLeft + title.offsetWidth + 12,
      to = top.offsetLeft - 12;
    // A message of the page stands above the tools, however tall their tray is.
    inherit('--bt-dock', dock);
    // The camera stands on the seasons, or in their place when they are folded away.
    inherit('--bt-seasons', season && season + 10);
    // The bars of the corners go above the tools as soon as the row is too narrow for the three.
    document.body.classList.toggle('beta-stacked', stacked);
    // The search keeps to what the title and the undo leave, whatever the length of their words.
    if (compact.matches || innerWidth <= 900) return search.removeAttribute('style');
    const width = Math.min(680, Math.max(360, innerWidth - 890), to - from);
    if (width < 300) {
      search.style.top = '94px';
      search.style.width = 'min(680px, 90vw)';
      search.style.left = '50%';
      return;
    }
    search.style.removeProperty('top');
    search.style.width = `${width}px`;
    search.style.left = `${Math.max(from + width / 2, Math.min(to - width / 2, innerWidth / 2))}px`;
  };
  const placed = new ResizeObserver(place);
  for (const bar of [tools.dock, view, seasons, scale, title, top]) placed.observe(bar);
  window.addEventListener('resize', place);

  // ---- the state of the last edit
  const status = make('div', 'bt-pane bt-feedback');
  const statusHandle = make('div', 'bt-feedback-handle');
  const parkStatus = movable(status, statusHandle);
  status.setAttribute('role', 'status');
  const UPDATING: Record<string, string> = {
    building: 'Updating the building…',
    lot: 'Updating the lot…',
    block: 'Updating the block…',
    quarter: 'Updating the quarter…',
    town: 'Updating the town…',
    roads: 'Updating the roads…',
    land: 'Updating the land…',
    water: 'Updating the water…',
  };
  let settled = 0,
    /** An edit that says nothing of itself is under way: an undo, a town redrawn from its card. */
    silent = false;
  /** Its way out, in the place of the large card, which an edit does not show here (beta.css). */
  const stop = button('Cancel', () => press('#cancel-job'), 'bt-quiet bt-stop');
  const updating = (text: string): void => {
    clearTimeout(settled);
    status.dataset.state = 'updating';
    status.replaceChildren(make('i', 'bt-turning'), make('span', '', text), stop);
    status.hidden = false;
  };
  function syncWork(): void {
    const now = state.busy && query('#app')!.dataset.work === 'edit';
    if (now === silent) return;
    silent = now;
    const told = editFeedback.status();
    if (told.state === 'updating') return;
    if (now) updating('Updating the map…');
    else if (told.state === 'pending') showStatus(told);
    else status.hidden = true;
  }
  function showStatus(now: EditStatus): void {
    clearTimeout(settled);
    status.dataset.state = now.state;
    if (now.state === 'current') {
      // Said once after an edit, then out of the way.
      const text = make('span', '', 'Up to date');
      status.replaceChildren(line('check'), text);
      settled = window.setTimeout(() => (status.hidden = true), 2500);
      return;
    }
    if (now.state === 'updating') return updating(UPDATING[now.scope]);
    status.hidden = false;
    status.replaceChildren(statusHandle, ...now.updates.map(waitingLine));
    parkStatus();
    card.sync();
  }
  /** One edit that waits: why, what its run replaces, and the two ways out. */
  function waitingLine(update: PendingUpdate): HTMLElement {
    const { replaces } = update,
      item = make('div', 'bt-waits'),
      reason = make('p'),
      run = button('', () => void settle(update), 'bt-redraw'),
      parts = [replaces?.buildings && words('{n} buildings', { n: replaces.buildings }), replaces?.lots && words('{n} lots', { n: replaces.lots }), replaces?.roads && words('{n} roads', { n: replaces.roads })].filter(Boolean);
    setPlain(reason, translate(update.reason));
    setPlain(run, translate(update.action));
    run.disabled = !!update.blocked;
    item.append(reason);
    if (parts.length) {
      const list = make('small');
      list.append(make('b', 'bt-red', 'Replaces'), document.createTextNode(` ${parts.join(', ')}`));
      item.append(list);
    }
    const bar = make('div', 'bt-line-up');
    bar.append(run);
    if (update.drop) {
      const back = make('button', 'bt-quiet');
      setPlain(back, translate(update.scope === 'building' ? 'Cancel' : 'Put the outline back'));
      back.onclick = () => update.drop!();
      bar.append(back);
    }
    item.append(bar);
    return item;
  }
  async function settle(update: PendingUpdate): Promise<void> {
    if (state.busy) return;
    try {
      await update.run();
    } catch (error) {
      actions.toast(error instanceof Error ? error.message : String(error), true);
    }
  }
  status.hidden = true;
  editFeedback.subscribe(now => on && showStatus(now));

  root.append(make('div', 'bt-neat'), title, menu, search, top, tools.side, card.element, scale, tools.dock, view, seasons, camera, status, settings.element);
  const plate = plateOf(state);
  const notes = mountNotes(state, actions, { on: () => on, tool: () => tools.current(), choose: tool => tools.choose(tool), closeCard: () => card.close(), room });
  root.append(...notes.panes);
  const tracing = mountTracing(state, actions, { tool: () => tools.current(), choose: tool => tools.choose(tool), closeCard: () => card.close(), room });
  root.append(...tracing.panes);
  const sheets = mountSheets(
    [tools.dock, tools.side, card.element],
    query('#map')!,
    tools.dock,
    compact,
    () => on,
    () => ['new', 'more', 'road', 'wall', 'water', 'ground'].includes(tools.current()),
  );
  const hover = mountHover(state, () => (on ? tools.picks() : undefined));

  /** The part of the map the panels leave free, in pixels of the map. */
  function room(): { left: number; top: number; right: number; bottom: number } {
    const map = query('#map')!,
      beside = settings.isOpen() ? settings.element : query(WINDOWS);
    const waits = !status.hidden && status.dataset.state === 'pending' && !compact.matches;
    const panel = tools.side.hidden || compact.matches ? 0 : tools.side.offsetLeft + tools.side.offsetWidth + 18;
    return {
      left: Math.max(panel, waits ? 24 + 326 + 18 : 24),
      top: 100,
      right: map.clientWidth - (beside && !compact.matches ? beside.offsetWidth + 24 : 24),
      bottom: map.clientHeight - (compact.matches ? 10 : tools.dock.offsetHeight + 40 + (document.body.classList.contains('beta-stacked') ? view.offsetHeight + 6 : 0)),
    };
  }

  // ---- what the page shows
  let world = state.world,
    /** The run whose map is being shown. */
    running: string | undefined,
    /** A project is being opened: its map holds all its settings. */
    opening = false,
    entered = false,
    /** A run was under way at the last refresh. */
    ran = false;
  /** `moved`: only the camera changed, so the forms are not read again. */
  function sync(moved = false): void {
    if (!on) return;
    // Mounted after this interface when the page starts with it.
    if (!camera.querySelector('#world-bar')) {
      loan.take(query('#world-bar'), camera);
    }
    const changedMap = world !== state.world;
    if (changedMap) {
      const first = !world && !!state.world;
      world = state.world;
      settings.drawn(opening ? 'project' : running);
      // On a phone the panel covers the map; beside it, the next step waits there. A map opened or brought back has none.
      if (first && (tools.current() !== 'new' || compact.matches || !running)) tools.choose('select');
    }
    syncWork();
    // On a phone the map is watched while it is made; with nothing made, its settings come back.
    if (ran !== state.busy) {
      ran = state.busy;
      for (const action of mapActions) {
        action.disabled = ran;
        action.title = ran ? words('Wait until the map is drawn.') : '';
      }
      if (compact.matches && tools.current() === 'new') sheets.lower(ran || !!state.world);
    }
    if (settings.isOpen()) {
      windows.close();
      if (query('.building-window')) press('#building-window-tool');
    }
    const windowed = !!query(WINDOWS);
    document.body.classList.toggle('beta-settings', settings.isOpen() || windowed);
    document.body.classList.toggle('beta-window', windowed);
    document.body.classList.toggle('beta-empty', !state.world);
    const main = state.world?.settlements?.find(place => place.main);
    if (state.world) setPlain(nameText, state.settings.naming?.title || (main && settlementDisplayName(state.world, main.key, state.settings)) || words('This map'));
    else setText(nameText, 'New map');
    const broken = !!state.world && mapNotInCode(state.settings, state.world, state.mods);
    code.dataset.state = broken ? 'broken' : state.world ? 'whole' : '';
    code.disabled = !state.world;
    const waiting = settings.waiting();
    if (!state.world) setText(codeText, 'Nothing drawn yet');
    else if (waiting) {
      // The code follows the settings, not the map still shown.
      code.dataset.state = '';
      setText(codeText, waiting === 1 ? '1 change waits for a redraw' : '{n} changes wait for a redraw', { n: waiting });
    } else if (broken) setText(codeText, 'Save this map to keep it: a code alone cannot rebuild it');
    else {
      const shown = query('#city-code-current')?.textContent?.trim() ?? '';
      if (/\w/.test(shown)) setText(codeText, 'Copy the code of this map');
      else {
        code.dataset.state = '';
        code.disabled = true;
        setText(codeText, 'No code for this map: save it to keep it');
      }
    }
    for (const [mine, source] of [
      [undo, '#history-undo'],
      [redo, '#history-redo'],
    ] as const) {
      const from = query<HTMLButtonElement>(source);
      mine.disabled = !from || from.disabled;
      mine.title = from?.title ?? '';
    }
    setPlain(undoText, (!undo.disabled && query('#history-undo')?.title) || words('Undo'));
    if (!moved) setPlain(everythingCount, String(settings.total() || ''));
    towns.disabled = !state.world;
    const count = String(state.world?.settlements?.length ?? 0);
    setPlain(townCount, count);
    towns.setAttribute('aria-label', words('Towns') + ' ' + count);
    if (changedMap) refreshFinder();
    everything.setAttribute('aria-pressed', String(settings.isOpen()));
    setPlain(scaleText, query('#scale-label')?.textContent ?? '');
    rule.style.width = `${Math.min(150, query('.scale-line')?.offsetWidth || 100)}px`;
    const style = query<HTMLSelectElement>('#map-style');
    setPlain(lookText, style?.selectedOptions[0]?.textContent ?? '');
    tilt.setAttribute('aria-pressed', String(!!state.world && isTilted(state.client.viewer.getView())));
    roofs.setAttribute('aria-pressed', String(!!liveRoofsOf(state)?.on));
    seasons.setAttribute('aria-label', words('Season'));
    month.setAttribute('aria-label', words('Month'));
    THEMES.forEach(([name], i) => themes[i].setAttribute('aria-pressed', String(theme.theme() === name)));
    setText(findText, 'Find a setting, a place, an action');
    field.placeholder = findText.textContent!;
    const source = query<HTMLSelectElement>('#language-select');
    if (source && languages.options.length !== source.options.length) languages.innerHTML = source.innerHTML;
    if (source) languages.value = source.value;
    tools.sync();
    card.sync();
    notes.sync();
    tracing.sync();
    if (settings.isOpen() && !moved) settings.sync();
  }
  const findText = make('span');
  let queued = false,
    /** Something else than the camera changed since the last refresh. */
    changed = false;
  const refresh = (): void => {
    if (!on || queued) return;
    queued = true;
    requestAnimationFrame(() => {
      const moved = !changed;
      queued = changed = false;
      sync(moved);
    });
  };
  /** One refresh after the page's own controls have taken the change. */
  const later = (): void => {
    changed = true;
    refresh();
  };
  for (const key of ['updateWorld', 'setBusy', 'syncControls', 'syncDisplayWidgets'] as const) {
    const run = actions[key] as (...args: unknown[]) => unknown;
    (actions as unknown as Record<string, unknown>)[key] = (...args: unknown[]) => {
      const result = run(...args);
      later();
      return result;
    };
  }
  const generate = actions.generate;
  actions.generate = async (...args) => {
    const mine = (running = args[0] === 'town' && args[7] ? undefined : args[0]);
    try {
      return await generate(...args);
    } finally {
      // After the refresh that takes its map.
      requestAnimationFrame(() => requestAnimationFrame(() => running === mine && (running = undefined)));
    }
  };
  const loadProject = actions.loadProject;
  actions.loadProject = async (project, rebuilds) => {
    opening = true;
    try {
      await loadProject(project, rebuilds);
    } finally {
      requestAnimationFrame(() => requestAnimationFrame(() => (opening = false)));
    }
  };
  window.addEventListener('v2-recipe-change', later);
  window.addEventListener(ROOFS_EVENT, later);
  onLanguageChange(later);
  // An edit may end after its last redraw (a question answered at the end of a move).
  editHistoryOf(state)?.onChange(later);
  // The building window comes and goes beside the map: the panels move over.
  const beside = query('.map-area');
  if (beside) new MutationObserver(changes => changes.some(change => [...Array.from(change.addedNodes), ...Array.from(change.removedNodes)].some(node => (node as Element).classList?.contains('building-window'))) && later()).observe(beside, { childList: true });
  // The page writes its scale after the frame it describes.
  const shownScale = query('#scale-label');
  if (shownScale) new MutationObserver(() => on && setPlain(scaleText, shownScale.textContent ?? '')).observe(shownScale, { childList: true, characterData: true, subtree: true });
  // No form is read while the map moves: the view buttons follow once it rests.
  let moving = 0;
  state.client.viewer.onCamera(() => {
    if (!on) return;
    clearTimeout(moving);
    moving = window.setTimeout(refresh, 120);
  });

  return {
    show(next) {
      if (on === next) return;
      on = next;
      if (on) {
        query('#app')!.append(root);
        theme.show(true);
        windows.show(true);
        plate.show(true);
        // Its windows open from a panel this interface does not show.
        loan.take(query('#terrain-sketch-host'), root);
        loan.take(query('#minimap'), whole);
        loan.take(query('#map-metrics'), whole);
        loan.take(query('#cursor-readout'), scaleBox);
        settings.lend();
        // What waited when the page went to another interface still does, unless a run took it there.
        if (!entered || world !== state.world) settings.drawn(entered ? 'towns' : undefined);
        entered = true;
        world = state.world;
        tools.start();
        notes.show(true);
        tracing.show(true);
      } else {
        settings.close();
        hover.clear();
        notes.show(false);
        tracing.show(false);
        windows.show(false);
        plate.show(false);
        document.body.classList.remove('beta-settings', 'beta-window', 'beta-empty');
        delete document.body.dataset.betaUse;
        card.close();
        tools.stop();
        settings.giveBack();
        theme.show(false);
        root.remove();
      }
      // Apply the new map height before the ordinary resize listeners see it.
      if (state.world) state.client.viewer.resizeForInterface();
      window.dispatchEvent(new Event('resize'));
      sync();
    },
  };
}
