/**
 * "All settings": the four families of the page's own forms in one docked panel, with their groups, a search over every
 * setting, the "Changed" filter and the button that redraws the family. The forms are the page's live ones, borrowed:
 * this module only shows one group at a time, marks what is changed and finds things.
 */
import { movable } from './movable';
import type { PageActions, PageState } from '../page/contract';
import type { V2Settings } from '../contracts';
import type { IconId } from '../stageIcons';
import { cloneRecipe } from '../editHistory';
import { settingsComposition } from '../appearance';
import { defaultSettings } from '../settings';
import { numberLocale } from '../i18n';
import { readSettingPath, writeSettingPath } from '../parameterForm';
import { firstPendingGeneration, placementPending } from '../fullGeneration';
import { countChanges, freshFor, isChanged, isWaiting, pendingChanges, resetSetting, type SettingsFamily } from './changes';
import { button, make, painted, query, setPlain, setText, square, words } from './dom';
import { caption, fieldsOf, plain, said } from './fields';
import type { Loan } from './loan';
import { mountLook } from './look';

interface FamilyDef {
  id: SettingsFamily;
  label: string;
  icon: IconId;
  /** The section of the family, and its blocks of the first group, "Main choices". */
  home: string;
  main: string[];
  /** The container of the other groups, and its sections. */
  panel: string;
  section: string;
  heading: string;
}
const FAMILIES: FamilyDef[] = [
  { id: 'land', label: 'Land', icon: 'family-relief', home: '#family-region', main: ['.relief-shared', '.family-method', '.relief-sidebar-tools', '.region-general'], panel: '#relief-advanced', section: '.relief-theme', heading: '.relief-theme-head' },
  { id: 'places', label: 'Places', icon: 'family-settlements', home: '#family-settlements', main: ['.family-general'], panel: '#family-settlements > .workbench-advanced', section: ':scope > .advanced-grid > *', heading: '.stage-name' },
  { id: 'town', label: 'Town', icon: 'family-city', home: '#family-cities', main: ['.family-city-scope', '.family-general'], panel: '#family-cities > .workbench-advanced', section: ':scope > .advanced-grid > *', heading: '.stage-name' },
  { id: 'look', label: 'Look', icon: 'family-display', home: '.bt-look-main', main: [':scope > *'], panel: '.view-strip > .workbench-advanced', section: ':scope > .advanced-grid > *', heading: 'h2, h3' },
];
/** The three steps of the generation, each run on its own. */
export const RUN: Record<'land' | 'places' | 'town', { label: string; replaces: string; keeps: string; run(actions: PageActions): Promise<unknown> }> = {
  land: { label: 'Generate the relief', replaces: 'the land, its rivers, roads and towns', keeps: 'the settings and the look of the map', run: actions => actions.runFamily('region') },
  places: { label: 'Place the settlements', replaces: 'the places, the roads between them and {count} buildings', keeps: 'the land and its rivers', run: actions => actions.runFamily('settlements') },
  town: { label: 'Build the towns', replaces: 'streets, lots and {count} buildings', keeps: 'the land, the places, the names and what you protected', run: actions => actions.runFamily('cities') },
};
const ICONS: [RegExp, IconId][] = [
  [/hydro|water|river|coast/, 'family-water'],
  [/neural/, 'source-neural'],
  [/heightmap|datum/, 'source-heightmap'],
  [/source|noise/, 'source-procedural'],
  [/climate|season|light|effects|lighting/, 'display-light'],
  [/roads|streets/, 'display-roads'],
  [/house|building|programme/, 'display-buildings'],
  [/parcel|quarter|cover|vegetation|ground/, 'display-ground'],
  [/text|label|naming|name/, 'display-labels'],
  [/export|definition|dataviz/, 'display-layers'],
  [/style|palette/, 'display-palette'],
];
const iconFor = (section: Element, fallback: IconId): IconId => {
  const key = `${section.id} ${section.className} ${(section as HTMLElement).dataset.stage ?? ''}`.toLowerCase().replace(/advanced-card|render-theme\b|relief-theme|stage-row|style-studio-card/g, '');
  return ICONS.find(([pattern]) => pattern.test(key))?.[1] ?? fallback;
};
export interface Found {
  label: string;
  where: string;
  open(): void;
}
export interface SettingsPanel {
  element: HTMLElement;
  open(family?: SettingsFamily, group?: string): void;
  /** On what waits for a redraw, beside the button that draws it. */
  openWaiting(): void;
  close(): void;
  isOpen(): boolean;
  sync(): void;
  /** Another map is on screen, made by the run `action` (nothing: an edit or a file): it holds the settings that run used. */
  drawn(action?: string): void;
  /** How many settings are not on the map yet, of one step or of all. */
  waiting(family?: 'land' | 'places' | 'town'): number;
  /** Puts the pointer in the panel's own search. */
  search(): void;
  find(text: string, limit: number): Found[];
  total(): number;
  lend(): void;
  giveBack(): void;
}

export function mountSettings(state: PageState, actions: PageActions, loan: Loan, changed: () => void): SettingsPanel {
  const element = make('section', 'bt-pane bt-settings');
  element.hidden = true;
  element.id = 'beta-settings';
  const tabs = make('div', 'bt-tabs'),
    head = make('div', 'bt-settings-find'),
    find = make('input'),
    all = button('All', () => filter(false)),
    onlyChanged = button('Changed', () => filter(true)),
    changedCount = make('small'),
    index = make('nav', 'bt-index'),
    body = make('div', 'bt-settings-body'),
    foot = make('footer', 'bt-settings-foot bt-advanced');
  movable(element, tabs);
  tabs.setAttribute('role', 'tablist');
  body.id = 'beta-settings-body';
  body.setAttribute('role', 'tabpanel');
  tabs.onkeydown = event => {
    const from = parts.findIndex(({ def }) => def.id === family),
      way = document.documentElement.dir === 'rtl' ? -1 : 1,
      to = ({ ArrowLeft: from - way, ArrowRight: from + way, Home: 0, End: parts.length - 1 } as Record<string, number>)[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const next = parts[(to + parts.length) % parts.length];
    open(next.def.id);
    next.tab.focus();
  };
  find.type = 'search';
  const choice = make('div', 'bt-segments');
  onlyChanged.append(changedCount);
  choice.append(all, onlyChanged);
  head.append(find, choice);
  element.append(
    tabs,
    square('close', 'Close', () => close()),
    head,
    index,
    body,
    foot,
  );

  let family: SettingsFamily = 'land',
    onlyWhatChanged = false,
    lent = false,
    drawnSettings: V2Settings | undefined;
  const group: Record<SettingsFamily, string> = { land: '', places: '', town: '', look: '' },
    fresh = defaultSettings();

  const parts = FAMILIES.map(def => {
    const tab = make('button', 'bt-tab'),
      count = make('small');
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', body.id);
    tab.append(painted(def.icon), make('span', 'bt-serif', def.label), count);
    tab.onclick = () => open(def.id);
    tabs.append(tab);
    // The live elements, known once they are borrowed.
    return { def, tab, count, home: undefined as HTMLElement | undefined, panel: undefined as HTMLElement | undefined };
  });
  const part = (id: SettingsFamily) => parts.find(entry => entry.def.id === id)!;
  const lookHome = make('div', 'bt-look-main');
  body.append(lookHome);
  const look = mountLook(loan, lookHome, section => open('look', keyOf(section)));

  function lend(): void {
    if (lent) return;
    lent = true;
    for (const entry of parts) {
      entry.home = query(entry.def.home) ?? undefined;
      entry.panel = query(entry.def.panel) ?? undefined;
      entry.panel?.classList.add('bt-groups');
    }
    // The forms find their own controls from this root: it moves whole, and the panel only chooses what shows.
    loan.take(query('#terrain-controls'), body);
    loan.take(part('look').panel, body);
    look.lend();
  }
  /** Gives the forms back as they were. */
  function giveBack(): void {
    lent = false;
    for (const { home, panel } of parts) {
      home?.classList.remove('bt-on');
      panel?.classList.remove('bt-on', 'bt-groups');
      for (const element of [home, panel]) element?.querySelectorAll('.bt-off, .bt-miss, .bt-changed, .bt-held').forEach(each => each.classList.remove('bt-off', 'bt-miss', 'bt-changed', 'bt-held'));
      home?.parentElement?.querySelectorAll('.bt-default').forEach(each => each.remove());
      panel?.querySelectorAll('.bt-default').forEach(each => each.remove());
    }
    loan.giveBack();
  }
  /** The blocks of the first group, then the sections of the others. */
  const mainOf = ({ def, home }: (typeof parts)[number]): HTMLElement[] => (home ? def.main.flatMap(selector => Array.from(home.querySelectorAll<HTMLElement>(selector.startsWith(':') ? selector : `:scope > ${selector}`))) : []);
  const fieldsIn = (blocks: readonly HTMLElement[]): HTMLElement[] => blocks.flatMap(block => fieldsOf(block)).filter(usable);
  /** A field the page itself hides is not a setting of this map. */
  const usable = (field: HTMLElement): boolean => {
    for (let at: HTMLElement | null = field; at && at !== body && !at.matches('.bt-groups, .bt-on') && !parts.some(({ home, panel }) => at === home || at === panel); at = at.parentElement) if (at.hidden || at.hasAttribute('data-chain-hidden')) return false;
    return true;
  };
  const allFields = (entry: (typeof parts)[number]): HTMLElement[] => fieldsIn([...mainOf(entry), ...sectionsOf(entry)]);
  const sectionsOf = ({ def, panel }: (typeof parts)[number]): HTMLElement[] => (panel ? Array.from(panel.querySelectorAll<HTMLElement>(def.section)).filter(section => !section.hidden && section.childElementCount > 0) : []);
  const titleOf = (def: FamilyDef, section: HTMLElement): string => {
    const heading = section.querySelector<HTMLElement>(def.heading);
    const own = heading && Array.from(heading.childNodes).find(node => node.textContent?.trim() && !(node instanceof HTMLElement && node.matches('.stage-actions, .relief-theme-enabled, button')));
    return own?.textContent?.trim() || heading?.textContent?.trim() || '';
  };
  /** Without the marks this panel puts on it: they come and go. */
  const keyOf = (section: HTMLElement): string =>
    section.id ||
    section.dataset.stage ||
    Array.from(section.classList)
      .filter(name => !name.startsWith('bt-'))
      .join(' ');

  /** The list of groups, with the number of settings of each and a mark where something is changed. */
  function drawIndex(): void {
    const entry = part(family),
      sections = sectionsOf(entry);
    const rows: HTMLButtonElement[] = [];
    const row = (key: string, title: string, icon: IconId, count: number, marked: boolean): void => {
      const item = make('button', marked ? 'bt-marked' : ''),
        name = make('span'),
        number = make('small');
      setPlain(name, title);
      setPlain(number, count ? String(count) : '');
      item.append(painted(icon), name, number);
      item.setAttribute('aria-current', String(group[family] === key));
      item.onclick = () => {
        group[family] = key;
        find.value = '';
        onlyWhatChanged = false;
        mark();
        show();
        body.scrollTop = 0;
      };
      rows.push(item);
    };
    const anyChanged = (fields: HTMLElement[]): boolean => fields.some(field => field.classList.contains('bt-changed'));
    const mainFields = fieldsIn(mainOf(entry));
    row('', words('Main choices'), entry.def.icon, mainFields.length + (family === 'look' ? look.fields() : 0), anyChanged(mainFields));
    for (const section of sections) {
      const fields = fieldsIn([section]);
      row(keyOf(section), titleOf(entry.def, section), iconFor(section, entry.def.icon), fields.length, anyChanged(fields));
    }
    index.replaceChildren(...rows);
  }

  function mark(): void {
    let marks = 0;
    const base = freshFor(state.settings, fresh),
      shown = { ...state.settings, appearance: { ...state.settings.appearance!, composition: settingsComposition(state.settings) } };
    const waits = family === 'look' || !drawnSettings ? [] : pendingChanges(state.settings, drawnSettings)[family],
      towns = family !== 'town' ? [] : (state.world?.settlements ?? []).map(place => place.key).filter(key => state.cityScope === 'all' || state.selectedCities.has(key));
    for (const field of allFields(part(family))) {
      const path = field.dataset.fieldPath ?? (field.querySelector<HTMLElement>('[data-option]')?.dataset.option ? `options.${field.querySelector<HTMLElement>('[data-option]')!.dataset.option}` : field.dataset.demographicField),
        input = field.querySelector<HTMLInputElement | HTMLSelectElement>('[data-setting-path], [data-option], input, select');
      if (!path || !input) continue;
      const is = isChanged(path, shown, base, towns),
        // Put back to its default, a setting the map was drawn with still waits.
        waiting = isWaiting(path, waits);
      field.classList.toggle('bt-changed', is);
      field.classList.toggle('bt-held', waiting);
      if (is || waiting) marks++;
      const back = field.querySelector<HTMLButtonElement>(':scope > .bt-default');
      if (is && !back) {
        const reset = square('undo', 'Back to the default', () => {
          resetSetting(path, state.settings, freshFor(state.settings, fresh), towns);
          void actions.syncControls();
          actions.touchRecipe();
        });
        reset.classList.add('bt-default');
        field.append(reset);
      } else if (!is) back?.remove();
    }
    setPlain(changedCount, marks ? String(marks) : '0');
  }

  /** Shows the group, the found settings, or the changed ones. */
  function show(): void {
    const wanted = plain(find.value.trim()),
      filtering = !!wanted || onlyWhatChanged,
      entry = part(family),
      sections = sectionsOf(entry);
    if (group[family] && !sections.some(section => keyOf(section) === group[family])) group[family] = '';
    for (const { def, home, panel, tab } of parts) {
      const here = def.id === family;
      home?.classList.toggle('bt-on', here && (filtering || !group[family] || def.id === 'places' || def.id === 'town'));
      const shown = here && (filtering || !!group[family]),
        opened = shown && !panel?.classList.contains('bt-on');
      panel?.classList.toggle('bt-on', shown);
      // Its cards fill when the panel opens, as in the page's own window.
      if (opened) panel?.dispatchEvent(new Event('toggle'));
      tab.setAttribute('aria-selected', String(here));
      tab.tabIndex = here ? 0 : -1;
    }
    element.dataset.family = family;
    element.classList.toggle('bt-filtering', filtering);
    const matches = (field: HTMLElement): boolean => (!wanted || said(`${caption(field)} ${field.dataset.fieldPath ?? ''}`, wanted)) && (!onlyWhatChanged || field.matches('.bt-changed, .bt-held'));
    let hits = 0;
    const mains = mainOf(entry);
    for (const block of [...mains, ...sections]) {
      const key = mains.includes(block) ? '' : keyOf(block);
      let any = false;
      for (const field of fieldsOf(block)) {
        const hit = !filtering || matches(field);
        field.classList.toggle('bt-miss', !hit);
        if (hit && filtering) hits++;
        any ||= hit;
      }
      block.classList.toggle('bt-off', filtering ? !any : key !== group[family]);
    }
    all.setAttribute('aria-pressed', String(!onlyWhatChanged));
    onlyChanged.setAttribute('aria-pressed', String(onlyWhatChanged));
    setText(none, onlyWhatChanged ? 'Nothing is changed here: every setting has its default.' : 'No setting with this name.');
    none.hidden = !filtering || hits > 0;
    drawIndex();
  }
  const none = make('p', 'bt-none');
  body.append(none);
  function filter(next: boolean): void {
    onlyWhatChanged = next;
    mark();
    show();
  }
  find.oninput = show;

  // ---- what a redraw replaces
  const replaces = make('span'),
    keeps = make('span'),
    run = button('', () => void redraw(), 'bt-redraw'),
    runLabel = make('span'),
    drop = button('Drop changes', () => void dropChanges(), 'bt-quiet'),
    facts = make('dl');
  run.append(runLabel);
  facts.append(make('dt', 'bt-red', 'Replaces'), make('dd'), make('dt', 'bt-green', 'Keeps'), make('dd'));
  facts.children[1].append(replaces);
  facts.children[3].append(keeps);
  const buttons = make('div', 'bt-run');
  buttons.append(run, drop);
  foot.append(facts, buttons, look.foot);
  async function redraw(): Promise<void> {
    if (family === 'look' || state.busy) return;
    // Nothing generated yet: the places and the towns need the relief first.
    await (state.world || family === 'land' ? RUN[family].run(actions) : actions.runFullGeneration());
  }
  /** The changes waiting when last counted. */
  let held = new Set<string>();
  function waitingIn(one?: 'land' | 'places' | 'town'): number {
    if (!drawnSettings) return 0;
    const waiting = pendingChanges(state.settings, drawnSettings);
    held = new Set(Object.values(waiting).flat());
    return countChanges(one ? waiting[one] : Object.values(waiting).flat());
  }
  function drawn(action?: string): void {
    const before = drawnSettings,
      map = state.pristine ?? state.world;
    drawnSettings = cloneRecipe(state.settings);
    if (!before || !map || action === 'project') return;
    const waiting = pendingChanges(state.settings, before),
      land = firstPendingGeneration(state.settings, map, [])?.family === 'region',
      places = action === 'terrain' || placementPending(state.settings, map),
      towns = action !== 'town' && action !== 'towns';
    // What that run did not use still waits; an edit by hand uses nothing of what was waiting before it.
    const left = action
      ? [...(land ? waiting.land : []), ...(places ? waiting.places : []), ...(towns ? waiting.town : [])]
      : Object.values(waiting)
          .flat()
          .filter(path => held.has(path) && !/^urban\.(local|buildings)\./.test(path));
    for (const path of left) writeSettingPath(drawnSettings as never, path, structuredClone(readSettingPath(before, path)));
  }
  async function dropChanges(): Promise<void> {
    if (!drawnSettings || state.busy) return;
    if (family === 'look') return;
    // Those of this tab: the others have their own button.
    for (const path of pendingChanges(state.settings, drawnSettings)[family]) writeSettingPath(state.settings as never, path, structuredClone(readSettingPath(drawnSettings, path)));
    await actions.syncControls();
    actions.touchRecipe();
    sync();
  }
  function syncFoot(): void {
    const looking = family === 'look';
    facts.hidden = buttons.hidden = looking;
    look.foot.hidden = !looking;
    if (family === 'look') return;
    const { label, replaces: gone, keeps: kept } = RUN[family],
      // The main town is one of the places.
      count = state.world?.settlements?.reduce((sum, place) => sum + (place.urban?.buildings.length ?? 0), 0) || (state.world?.urban?.buildings.length ?? 0),
      waiting = waitingIn(family);
    setText(runLabel, state.world || family === 'land' ? label : 'Generate everything');
    setText(replaces, state.world ? gone : 'the empty map', { count: count.toLocaleString(numberLocale()) });
    setText(keeps, kept);
    run.classList.toggle('bt-waiting', waiting > 0);
    run.disabled = state.busy;
    drop.hidden = !waiting;
  }

  function open(next: SettingsFamily = family, section?: string): void {
    lend();
    family = next;
    if (section !== undefined) group[family] = section;
    element.hidden = false;
    look.sync();
    mark();
    show();
    syncFoot();
    setText(findHint, 'Find in these settings');
    find.placeholder = findHint.textContent!;
    changed();
  }
  const findHint = make('span');
  function openWaiting(): void {
    const first = (['land', 'places', 'town'] as const).find(each => waitingIn(each));
    find.value = '';
    onlyWhatChanged = true;
    open(first);
    // What waits may have no row of its own.
    if (!none.hidden) filter(false);
    body.scrollTop = 0;
    run.focus({ preventScroll: true });
  }
  function close(): void {
    element.hidden = true;
    changed();
  }
  function sync(): void {
    for (const entry of parts) setPlain(entry.count, lent ? String(allFields(entry).length + (entry.def.id === 'look' ? look.fields() : 0)) : '');
    if (element.hidden) return;
    look.sync();
    mark();
    show();
    syncFoot();
  }
  let queued = 0;
  const later = (): void => {
    if (!queued)
      queued = requestAnimationFrame(() => {
        queued = 0;
        sync();
      });
  };
  // A slider moving under the pointer must not wait for the whole panel: marks follow the committed value.
  body.addEventListener('change', later);

  return {
    element,
    open,
    openWaiting,
    close,
    sync,
    lend,
    giveBack,
    isOpen: () => !element.hidden,
    drawn,
    waiting: waitingIn,
    search: () => (find.focus(), find.select()),
    total: () => parts.reduce((sum, entry) => sum + allFields(entry).length, look.fields()),
    find(text, limit) {
      lend();
      const wanted = plain(text.trim()),
        out: Found[] = [];
      if (!wanted) return out;
      for (const entry of parts) {
        const mains = mainOf(entry);
        for (const block of [...mains, ...sectionsOf(entry)]) {
          const own = mains.includes(block),
            where = `${words(entry.def.label)} › ${own ? words('Main choices') : titleOf(entry.def, block)}`;
          for (const field of fieldsIn([block])) {
            const label = caption(field);
            if (!said(label, wanted)) continue;
            out.push({
              label,
              where,
              open() {
                find.value = '';
                onlyWhatChanged = false;
                open(entry.def.id, own ? '' : keyOf(block));
                field.scrollIntoView({ block: 'center' });
                field.classList.add('bt-found');
                setTimeout(() => field.classList.remove('bt-found'), 2000);
              },
            });
            if (out.length >= limit) return out;
          }
        }
      }
      return out;
    },
  };
}
