/**
 * The tool bar at the bottom of the map: the generation and ten tools, each with a tray of pictures and sliders. Every tool drives the
 * page's own one (brushes, networks, walls, names, town placement); its longer panel opens beside the map.
 */
import type { PageActions, PageState } from '../page/contract';
import type { IconId } from '../stageIcons';
import type { Settlement } from '../../gen/types';
import { CULTURE_LABELS } from '../../gen/options';
import { formatDistance, getDistanceUnit } from '../units';
import { numberLocale, registerMessages, translate } from '../i18n';
import { ADDED_SETTLEMENT_POPULATION } from '../settlementAdd';
import { nearestSettlement } from '../edits';
import { pickOnMap } from '../page/worldPicking';
import { firstPendingGeneration } from '../fullGeneration';
import { placeSettlement } from '../page/settlementAdd';
import { settlementOptions } from '../page/settlementOptions';
import { placeNewBuilding } from '../page/buildingWindow';
import { stickySelection } from '../editingTools';
import { landShapes } from '../landShapes';
import { mapDimensions, setMapDimensions } from '../mapDimensions';
import { adaptedExtent } from '../settings';
import { landTypeOf, kindOfType, LAND_TYPES, type LandType } from '../landEdits';
import { shoreStrokeApplying } from '../page/reshore';
import { editHistoryOf } from '../page/editHistory';
import { recentMapCards, replaceMap } from '../page/recentMaps';
import { mountTownPlacer, type PlacementIssue } from '../simple/townPlacer';
import { button, enter, isLine, legend, line, make, painted, press, query, setPlain, setText, setTitle, square, words, type LineIcon } from './dom';
import type { Loan } from './loan';
import { PICK_LEVELS, pickLevel, setPickLevel } from './level';
import { fillTray, onSlotsChange, type ToolId } from './slots';
import { askNotes } from './notes/ask';
import { askTracing } from './tracing/ask';
import { revive } from './tracing/blank';
import { tracingCards } from './tracing/cards';
import { mountWallPick } from './wallPick';
import { goToPlace, townsOf } from './named';
import { regionalRoads, type RegionalRoads } from './regional';
import { RUN, type SettingsPanel } from './settings';

interface ToolDef {
  id: ToolId | 'new';
  label: string;
  icon: IconId | LineIcon;
  key: string;
}
const TOOLS: ToolDef[] = [
  { id: 'hand', label: 'Navigate', icon: 'hand', key: 'h' },
  { id: 'select', label: 'Select', icon: 'cursor', key: 'v' },
  { id: 'new', label: 'New map', icon: 'source-procedural', key: 'c' },
  { id: 'ground', label: 'Ground', icon: 'family-relief', key: 't' },
  { id: 'water', label: 'Water', icon: 'family-water', key: 'w' },
  { id: 'land', label: 'Land use', icon: 'display-ground', key: 'f' },
  { id: 'road', label: 'Road', icon: 'display-roads', key: 'r' },
  { id: 'town', label: 'Town', icon: 'family-settlements', key: 'n' },
  { id: 'wall', label: 'Wall', icon: 'family-city', key: 'g' },
  { id: 'building', label: 'Building', icon: 'display-buildings', key: 'b' },
  { id: 'name', label: 'Name', icon: 'display-labels', key: 'l' },
  { id: 'more', label: 'More', icon: 'more', key: 'x' },
];
const WHERE_ARROW = 'To change what stands on the map, take Select (V). Navigate (H) moves the map and selects nothing.';
/** The picture of a tool or of an entry: painted when the page has one, else a line. */
const pictureOf = (icon: IconId | LineIcon): Node => (isLine(icon) ? line(icon) : painted(icon));
const RELIEF: [string, string, LineIcon][] = [
  ['raise', 'Raise', 'raise'],
  ['lower', 'Lower', 'lower'],
  ['smooth', 'Smooth', 'smooth'],
  ['flatten', 'Level', 'level'],
  ['roughen', 'Roughen', 'rough'],
  ['restore', 'Original ground', 'restore'],
];
const WATER: [string, string, string][] = [
  ['land', 'Dry land', '#bccf8a'],
  ['sea', 'Sea', '#3f7c97'],
  ['lake', 'Lake', '#6fa9bd'],
];
const LAND: [string, string, string][] = [
  ['field', 'Field', '#dcc27a'],
  ['meadow', 'Meadow', '#bccf8a'],
  ['pasture', 'Pasture', '#cdd6a0'],
  ['forest', 'Forest', '#5f8850'],
  ['orchard', 'Orchard', '#a8bf74'],
  ['garden', 'Garden', '#8fae5c'],
  ['marsh', 'Marsh', '#a9c3b0'],
  ['commons', 'Commons', '#d9cfae'],
  ['clear', 'Clear', '#fbf8f0'],
];
const ISSUES: Record<PlacementIssue, string> = { outside: 'Outside the map', water: 'In the water', town: 'Too close to another town' };
const POPULATION_TOP = 1_000_000;
const populationAt = (position: number, top = POPULATION_TOP): number => {
  const raw = ADDED_SETTLEMENT_POPULATION.min * (top / ADDED_SETTLEMENT_POPULATION.min) ** (position / 100),
    unit = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
  return Math.max(ADDED_SETTLEMENT_POPULATION.min, Math.round(raw / unit) * unit);
};
const positionOf = (population: number, top = POPULATION_TOP): number => (100 * Math.log(Math.max(1, population / ADDED_SETTLEMENT_POPULATION.min))) / Math.log(top / ADDED_SETTLEMENT_POPULATION.min);

registerMessages({ [WHERE_ARROW]: { en: WHERE_ARROW, fr: 'Pour modifier ce qui est sur la carte, prenez Sélectionner (V). Explorer (H) déplace la carte et ne sélectionne rien.' } });
/** What was chosen for a town of the map (`of`: as it stood then) and waits for its redraw: kept whatever tool is taken. */
interface TownDraft {
  population?: number;
  culture?: string;
  of: string;
}
/** The tools whose panel says everything: it stands beside the map and there is no tray. */
const SIDED: Partial<Record<ToolId, { title: string; start: string }>> = { road: { title: 'Streets and roads', start: '[data-network-quick="roads"]' }, wall: { title: 'Walls', start: '[data-wall-tool]' }, name: { title: 'Names', start: '#labels-open' } };

export interface Tools {
  dock: HTMLElement;
  /** The longer panel of the tool in use, beside the map. */
  side: HTMLElement;
  current(): ToolId | 'new';
  choose(id: ToolId | 'new'): void;
  openTown(key: string): void;
  editingTown(): boolean;
  sync(): void;
  start(): void;
  stop(): void;
  /** What a click on the map would take with the tool in hand. */
  picks(): 'all' | 'land' | undefined;
  /** Every tool, brush and shortcut by its name, for the search. */
  entries(): { label: string; where: string; run(): void }[];
}
/** What the other entries of a tool do: each kind has its column. */
const GROUPS = { edit: 'Draw and edit', open: 'Open or import', settings: 'Settings', run: 'Actions' } as const;
type Group = keyof typeof GROUPS;
/** An entry of a tool: a control of the page (`press`) or something to do. */
interface Extra {
  label: string;
  group: Group;
  press?: string;
  run?(): void;
  icon: IconId | LineIcon;
  /** Works on a map: off while there is none. */
  map?: true;
  /** Written at each refresh: its words, what they say in full, and its consequence, under the words. */
  now?(): { label: string; values?: Record<string, string | number>; title?: string; says: string };
}
/** What a tool leaves alone, under its first line. */
const NOTES: Partial<Record<ToolId, string>> = { ground: 'Water, farms and towns keep their ground. Rivers are not rerouted.', water: 'Shores and rivers are computed when you release.', land: 'Water, farms and towns are left out.' };
/** A tool with so few other entries shows them at once, without a fold. */
const AT_ONCE = 2;
const OPENED_KEY = 'magna-urbis-beta-options';

export function mountTools(state: PageState, actions: PageActions, loan: Loan, settings: SettingsPanel, active: () => boolean, closeCard: () => void): Tools {
  const dock = make('div', 'bt-pane bt-dock'),
    tray = make('div', 'bt-tray'),
    bar = make('nav', 'bt-tools'),
    side = make('aside', 'bt-pane bt-side'),
    /** The tool's own buttons, the page's panel, then where to go from there: one place for one tool. */
    sideTop = make('div', 'bt-side-top'),
    sideBody = make('div', 'bt-side-body'),
    sideFoot = make('div', 'bt-side-foot'),
    /** Where to go from the tool: after its panel, out of the way. */
    sideMore = make('div', 'bt-side-more'),
    sideTitle = make('h2'),
    help = square('help', 'How it works', () => {
      side.classList.toggle('bt-help-open');
      for (const run of refresh) run();
    });
  help.classList.add('bt-help');
  const finish = button('Finish', () => press('#edit-done'), 'bt-main-button');
  side.append(
    sideTitle,
    square('close', 'Close', () => closeSide()),
    sideTop,
    sideBody,
    sideFoot,
    finish,
  );
  sideBody.append(sideMore);
  side.hidden = tray.hidden = true;
  dock.append(tray, bar);
  /** With no other tool in hand (`current` is `select`), the pointer is one of two: the hand moves the map and takes
   * nothing, the arrow selects what is clicked. The last one chosen comes back when a tool is put down. */
  const POINTER_KEY = 'magna-urbis-beta-pointer',
    kept = (): string | null => {
      try {
        return localStorage.getItem(POINTER_KEY);
      } catch {
        return null;
      }
    };
  let selecting = kept() === 'select',
    told = false;
  /** The tools whose other entries are unfolded. */
  const opened = new Set<string>();
  try {
    for (const id of JSON.parse(localStorage.getItem(OPENED_KEY) ?? '[]') as string[]) opened.add(id);
  } catch {
    /* Nothing kept: all folded. */
  }
  let current: ToolId | 'new' = 'select',
    /** The open tray may be folded to leave the map: the tool stays in hand. */
    choosing = false,
    /** The brush an undo took out of the hand, given back once the map is there. */
    resume: 'relief' | 'water' | 'land' | undefined,
    /** The tool whose drawing was just finished: it stays in hand for the next one. */
    retake: 'road' | 'wall' | 'name' | undefined,
    refresh: (() => void)[] = [],
    leaveTray = (): void => {},
    regional: RegionalRoads | undefined,
    /** The sea is not what a first stroke inland is for. */
    watered = false,
    townKey: string | undefined,
    population = 800,
    culture = '';
  const townDrafts = new Map<string, TownDraft>();

  const buttons = TOOLS.map(tool => {
    const item = make('button', 'bt-tool'),
      key = make('kbd');
    item.dataset.betaTool = tool.id;
    setPlain(key, tool.key.toUpperCase());
    item.append(pictureOf(tool.icon), make('span', '', tool.label), key);
    setTitle(item, tool.label);
    item.onclick = () => take(current === tool.id && tool.id !== 'select' ? undefined : tool.id);
    bar.append(item);
    return item;
  });

  const townOptions = settlementOptions(state, () => ({ population, culture: culture || state.settings.options.culture }));
  const placer = mountTownPlacer({
    map: query('#map')!,
    canvas: state.canvas,
    groundAt: (sx, sy) => state.client.groundAt(sx, sy, query('#map')!.clientWidth, query('#map')!.clientHeight),
    projection: () => state.client.viewer.projection(),
    getWorld: () => state.world,
    busy: () => state.busy,
    population: () => population,
    build(point) {
      const connect = state.settings.runtime?.backend !== 'typescript';
      const known = new Set(state.world?.settlements?.map(place => place.key));
      void placeSettlement(state, actions, { population, culture: culture || state.settings.options.culture, name: '', connect, controls: townOptions.current() }, point)
        .catch(error => actions.toast(String(error), true))
        .finally(() => {
          if (!active()) return;
          // Built: the town in hand, with its card. Refused: another place can be chosen.
          const built = state.world?.settlements?.find(place => !known.has(place.key) && place.urban);
          choose(built ? 'select' : 'town');
          if (built) actions.showInspector(built.key);
        });
    },
    changed: () => sync(),
  });

  // ---- parts of the trays
  const edit = (token: string): void => void window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: token }));
  const zone = (name: string) => query<HTMLInputElement | HTMLSelectElement>(`#zone-layer-tool [data-zone-field="${name}"]`);
  function brush(mode: 'relief' | 'land' | 'water', kind: string): void {
    const own = query(`#zone-layer-tool [data-zone-mode="${mode}"]`);
    choosing = true;
    try {
      landShapes(state, actions).stop();
      edit('paths');
      if (own?.getAttribute('aria-pressed') !== 'true') own?.click();
    } finally {
      choosing = false;
    }
    enter(zone(mode), kind);
    sync();
  }
  function choices<T extends string>(entries: readonly (readonly [T, string, Node])[], now: () => string | undefined, pick: (value: T) => void, className = ''): HTMLElement {
    const box = make('div', `bt-pics ${className}`);
    for (const [value, label, picture] of entries) {
      const item = make('button', 'bt-pic');
      item.dataset.value = value;
      item.append(picture, make('span', '', label));
      item.onclick = () => {
        pick(value);
        sync();
      };
      box.append(item);
    }
    refresh.push(() => {
      const value = now();
      for (const item of Array.from(box.children)) item.setAttribute('aria-pressed', String((item as HTMLElement).dataset.value === value));
    });
    return box;
  }
  function slider(label: string, min: number, max: number, read: () => number, write: (value: number) => void, text: (value: number) => string): HTMLElement {
    const box = make('label', 'bt-slider'),
      input = make('input'),
      output = make('output');
    Object.assign(input, { type: 'range', min: String(min), max: String(max), step: 'any' });
    box.append(make('span', '', label), input, output);
    const say = (): void => {
      setPlain(output, text(input.valueAsNumber));
      input.style.setProperty('--at', `${(100 * (input.valueAsNumber - min)) / (max - min)}%`);
    };
    input.oninput = () => {
      write(input.valueAsNumber);
      say();
    };
    refresh.push(() => {
      if (!input.matches(':active')) input.value = String(read());
      say();
    });
    return box;
  }
  const zoneSlider = (label: string, name: string, text: (value: number) => string): HTMLElement => {
    const source = zone(name) as HTMLInputElement;
    return slider(
      label,
      Number(source.min),
      Number(source.max),
      () => Number(source.value),
      value => enter(source, String(Math.round(value))),
      text,
    );
  };
  const swatch = (colour: string, kind: string): HTMLElement => {
    const box = make('i', 'bt-swatch');
    box.dataset.land = kind;
    box.style.backgroundColor = colour;
    return box;
  };
  const block = (title: string, ...content: Node[]): HTMLElement => {
    const box = make('section');
    if (title) box.append(legend(title));
    box.append(...content);
    return box;
  };
  const row = (className: string, ...content: Node[]): HTMLElement => {
    const box = make('div', className);
    box.append(...content);
    return box;
  };
  const go = (label: string, run: () => void, ...pictures: Node[]): HTMLButtonElement => button(label, run, '', ...pictures);
  /** One entry: its picture in a slot of one width, its words, and an arrow when it opens the settings. */
  function entry(extra: Extra): HTMLButtonElement {
    const item = make('button', 'bt-entry'),
      slot = make('i', 'bt-slot'),
      name = make('span', '', extra.label);
    slot.append(pictureOf(extra.icon));
    item.append(slot, name);
    if (extra.group === 'settings') item.append(line('right'));
    item.onclick = () => runExtra(extra);
    // A control of the page that lives in a panel lent only while it is used.
    if (extra.press || extra.map) refresh.push(() => (item.disabled = (!!extra.map && !state.world) || (!!extra.press && !!query<HTMLButtonElement>(extra.press)?.disabled)));
    const { now } = extra;
    if (now) {
      const says = make('small');
      item.classList.add('bt-runs');
      item.append(says);
      refresh.push(() => {
        const told = now();
        setText(name, told.label, told.values);
        setText(says, told.says);
        item.title = told.title ?? '';
      });
    }
    return item;
  }
  /** The other entries of a tool: one column for each kind, or the entries alone when they are few. */
  function options(id: ToolId | 'new'): HTMLElement {
    const all = EXTRAS[id] ?? [],
      box = make('div', 'bt-options'),
      kinds = (Object.keys(GROUPS) as Group[]).map(kind => all.filter(extra => extra.group === kind)).filter(kind => kind.length);
    box.id = `beta-options-${id}`;
    if (all.length <= AT_ONCE || kinds.length === 1) {
      box.classList.add('bt-at-once');
      box.append(...all.map(entry));
      return box;
    }
    for (const kind of kinds) {
      const group = make('section', 'bt-group'),
        rows = make('div');
      rows.append(...kind.map(entry));
      group.append(make('h3', '', GROUPS[kind[0].group]), rows);
      // A long list takes two columns.
      group.classList.toggle('bt-wide', kind.length > 4);
      box.append(group);
    }
    return box;
  }
  /** The button that unfolds them, and the heading that leads back when they take the whole sheet of a phone. */
  function folding(id: ToolId, box: HTMLElement): HTMLButtonElement {
    const more = button('More options', () => turn(), 'bt-more'),
      back = button('More options', () => turn(), 'bt-back', line('left'));
    more.append(line('down'));
    more.setAttribute('aria-controls', box.id);
    box.prepend(back);
    const show = (): void => {
      const open = opened.has(id);
      box.hidden = !open;
      tray.classList.toggle('bt-opened', open);
      more.setAttribute('aria-expanded', String(open));
    };
    const turn = (): void => {
      const open = !opened.delete(id);
      if (open) opened.add(id);
      try {
        localStorage.setItem(OPENED_KEY, JSON.stringify([...opened]));
      } catch {
        /* Private mode: the choice lasts as long as the page. */
      }
      show();
      if (!open) more.focus({ preventScroll: true });
      else if (back.checkVisibility()) back.focus({ preventScroll: true });
    };
    show();
    return more;
  }
  const runExtra = (extra: Extra): void => (extra.run ? extra.run() : press(extra.press!));
  /** The editor panel of the page, in the side pane; the tray steps aside. */
  function openSide(title: string, start: () => void, node: Element | null = query('#editor-dock')): void {
    setText(sideTitle, title);
    loan.take(node, sideBody);
    side.hidden = false;
    tray.hidden = true;
    choosing = true;
    try {
      start();
    } finally {
      choosing = false;
    }
    sideBody.scrollTop = 0;
  }
  /** A tool that has no tray ends with its panel; the others get their tray back. */
  function closeSide(): void {
    choose(SIDED[current as ToolId] || current === 'new' ? 'select' : current);
  }
  const noWorld = (): HTMLElement =>
    row(
      'bt-line-up',
      make('p', 'bt-note', 'There is no map yet.'),
      button('New map', () => choose('new'), 'bt-main-button'),
    );

  /** A picture of the page's own choices (biomes, reliefs), copied with its name. */
  function pictured(selector: string, art: string, value: (source: HTMLElement) => string): HTMLElement {
    const box = make('div', 'bt-pics');
    for (const source of Array.from(document.querySelectorAll<HTMLButtonElement>(selector))) {
      const item = make('button', 'bt-pic'),
        name = make('span'),
        picture = source.querySelector(art)?.cloneNode(true) as HTMLElement | undefined;
      item.dataset.value = value(source);
      if (picture) item.append(picture);
      item.append(name);
      item.onclick = () => {
        source.click();
        sync();
      };
      refresh.push(() => {
        const label = source.getAttribute('aria-label') || source.textContent?.trim() || source.title;
        setPlain(name, label);
        item.title = source.title || label;
        item.hidden = source.hidden || !label;
        item.setAttribute('aria-pressed', String(source.getAttribute('aria-checked') === 'true' || source.getAttribute('aria-pressed') === 'true' || !!source.querySelector<HTMLInputElement>('input:checked')));
      });
      box.append(item);
    }
    return box;
  }
  function cultures(read: () => string, write: (value: string) => void): HTMLElement {
    const box = make('label', 'bt-field'),
      select = make('select');
    box.append(make('span', '', 'Culture'), select);
    let shown = '';
    select.onchange = () => {
      write(select.value);
      sync();
    };
    refresh.push(() => {
      const from = query<HTMLSelectElement>('#option-culture');
      if (from && from.innerHTML !== shown) {
        select.innerHTML = shown = from.innerHTML;
        // The page's list can follow the climate: the others stay within reach, after it.
        const others = make('optgroup');
        others.label = words('Other cultures');
        for (const [id, label] of CULTURE_LABELS) if (!select.querySelector(`option[value="${CSS.escape(id)}"]`)) others.append(new Option(translate(label), id));
        if (others.childElementCount) select.append(others);
      }
      const wanted = read();
      if (wanted && !select.querySelector(`option[value="${CSS.escape(wanted)}"]`)) select.add(new Option(translate(CULTURE_LABELS.find(([id]) => id === wanted)?.[1] ?? wanted), wanted), 0);
      select.value = wanted;
    });
    return box;
  }

  const editingTown = () => current === 'town' && townKey !== undefined && !tray.hidden;
  function openTown(key: string): void {
    const place = state.world?.settlements?.find(place => place.key === key);
    if (!place) return;
    goToPlace(state, place);
    take('select');
    actions.showInspector(key);
  }

  function townEditor(): HTMLElement {
    const field = make('label', 'bt-field'),
      list = make('select'),
      top = ADDED_SETTLEMENT_POPULATION.max;
    field.append(make('span', '', 'Town'), list);
    list.onchange = () => {
      townKey = list.value;
      sync();
    };
    let world: PageState['world'],
      locale = '';
    const chosen = () => world?.settlements?.find(place => place.key === townKey);
    const stamp = (place: Settlement): string => [place.population, place.culture, place.center.x, place.center.y].join('|');
    /** What was chosen for the town in hand and is not drawn yet; the town drawn again, or another one in its place, ends it. */
    const draft = (): TownDraft | undefined => {
      const place = chosen(),
        held = place && townDrafts.get(place.key);
      if (held && held.of !== stamp(place)) townDrafts.delete(place.key);
      return place && townDrafts.get(place.key);
    };
    function hold(part: Omit<TownDraft, 'of'>): void {
      const place = chosen();
      if (!place) return;
      const next: TownDraft = { ...draft(), ...part, of: stamp(place) };
      // Put back as it stands on the map: nothing waits.
      if (next.population === place.population) delete next.population;
      if (next.culture === place.culture) delete next.culture;
      if (next.population === undefined && next.culture === undefined) townDrafts.delete(place.key);
      else townDrafts.set(place.key, next);
      mark();
    }
    /** The button says that something waits. */
    function mark(): void {
      const waits = !!draft();
      rebuild.classList.toggle('bt-waiting', waits);
      rebuild.title = waits ? words('These choices wait for a redraw.') : '';
    }
    const people = () => draft()?.population ?? chosen()?.population ?? 1;
    const rebuild = button(
      'Redraw this town',
      () => {
        const place = chosen();
        if (state.busy || !place || world !== state.world) return;
        actions.showInspector(place.key);
        const { population, culture } = draft() ?? {};
        // Population resets the layout, so set its culture last.
        if (population !== undefined) enter(query<HTMLInputElement>('#inspector #local-population'), String(population));
        if (culture !== undefined) enter(query<HTMLSelectElement>('#inspector #local-culture'), culture);
        press('#inspector #build-town');
      },
      'bt-redraw',
    );
    const card = button('Open its card', () => openTown(list.value));
    refresh.push(() => {
      const changed = world !== state.world;
      if (changed || locale !== numberLocale()) {
        world = state.world;
        locale = numberLocale();
        list.replaceChildren(...townsOf(state).map(({ label, place }) => new Option(`${label} · ${place.population.toLocaleString(locale)}`, place.key)));
      }
      if (!chosen() && list.options.length) townKey = list.options[0].value;
      list.value = townKey ?? '';
      mark();
      controls.inert = state.busy || !list.value;
    });
    const controls = row(
      'bt-line-up',
      field,
      slider(
        'People',
        0,
        100,
        () => positionOf(people(), top),
        value => hold({ population: populationAt(value, top) }),
        () => people().toLocaleString(numberLocale()),
      ),
      cultures(
        () => draft()?.culture ?? chosen()?.culture ?? '',
        value => hold({ culture: value }),
      ),
      rebuild,
      card,
    );
    return controls;
  }

  const settle = (label: string, icon: IconId, ...where: Parameters<SettingsPanel['open']>): Extra => ({ label, group: 'settings', icon, run: () => settings.open(...where) });
  /** The source of the relief before a heightmap was asked for: given back when the settings close without a picture. */
  let sourceBefore: { id?: string; terrain: PageState['settings']['terrain'] } | undefined;
  function importHeights(): void {
    sourceBefore ??= { id: query('.source-switch [aria-checked="true"]')?.id, terrain: structuredClone(state.settings.terrain) };
    press('#source-heightmap');
    settings.open('land', '');
  }
  /** A heightmap as the source of the relief: the picture of this session, or the one to choose. Nothing changes without a picture. */
  function heightsAsSource(): void {
    const before = query('.source-switch [aria-checked="true"]')?.id,
      terrain = structuredClone(state.settings.terrain);
    press('#source-heightmap');
    if (state.settings.terrain?.sketch) return;
    press(`#${before}`);
    state.settings.terrain = terrain;
    void actions.syncControls();
    actions.touchRecipe();
    press('#terrain-import-heightmap');
  }
  /** Where the relief comes from: the generator, the neural model or a picture of heights. */
  function sources(): HTMLElement {
    const box = make('div', 'bt-segments bt-source'),
      other = button('Choose another picture', () => press('#terrain-import-heightmap'), 'bt-quiet');
    box.setAttribute('role', 'group');
    setTitle(box, 'Terrain source');
    for (const [id, label, icon] of [
      ['source-procedural', 'Procedural', 'source-procedural'],
      ['source-neural', 'Neural', 'source-neural'],
      ['source-heightmap', 'Import', 'source-heightmap'],
    ] as const) {
      const item = button(
        label,
        () => {
          if (id === 'source-heightmap') heightsAsSource();
          else press(`#${id}`);
          sync();
        },
        '',
        painted(icon),
      );
      refresh.push(() => {
        const from = query<HTMLButtonElement>(`#${id}`);
        item.disabled = !!from?.disabled;
        item.title = from?.title || (id === 'source-heightmap' ? translate('Import a heightmap') : '');
        item.setAttribute('aria-pressed', String(from?.getAttribute('aria-checked') === 'true'));
      });
      box.append(item);
    }
    refresh.push(() => (other.hidden = query('#source-heightmap')?.getAttribute('aria-checked') !== 'true'));
    return row('bt-sources', box, other);
  }
  const AZGAAR: Extra = { label: 'Import an Azgaar map', group: 'open', icon: 'map', press: '#city-code-open' },
    HEIGHTMAP: Extra = { label: 'Import a heightmap', group: 'open', icon: 'source-heightmap', run: importHeights },
    REAL_PLACE: Extra = { label: 'Import a real place', group: 'open', icon: 'source-library', press: '#osm-open' },
    DIAGNOSTICS: Extra = { label: 'Diagnostic layers', group: 'edit', icon: 'display-layers', run: () => openSide('Diagnostic layers', () => press('[data-editor-open="zones"]')), map: true },
    PIN: Extra = { label: 'Drop a pin', group: 'edit', icon: 'pin', run: () => askNotes('place'), map: true },
    /** In the first line of Water, before its brushes. */
    SOURCES: Extra[] = [
      { label: 'Place a source', group: 'edit', icon: 'family-water', run: () => openSide('Rivers', () => press('[data-network-tool="addRiver"]')) },
      { label: 'Draw a river', group: 'edit', icon: 'pencil', run: () => openSide('Rivers', () => press('[data-network-tool="riverDraw"]')) },
    ];
  /** The run of the towns, with those it takes: they are chosen in "Places". */
  const CHOSEN_TOWNS: Extra = {
    label: 'Build the chosen towns',
    group: 'run',
    icon: 'display-buildings',
    press: '#towns-only',
    now: () => {
      const keys = actions.cityTargets();
      if (!keys) return { label: 'Build every town', says: 'Rebuilds all of them. Choose some in Places.' };
      if (!keys.length) return { label: 'Build the chosen towns', says: 'No town is chosen. Choose some in Places.' };
      return {
        label: keys.length === 1 ? 'Build 1 chosen town' : 'Build {n} chosen towns',
        values: { n: keys.length },
        title: townsOf(state)
          .flatMap(({ label, place }) => (keys.includes(place.key) ? [label] : []))
          .join(', '),
        says: 'Rebuilds the chosen towns.',
      };
    },
  };
  const EXTRAS: Partial<Record<ToolId | 'new', Extra[]>> = {
    new: [{ label: 'Open a map', group: 'open', icon: 'folder', press: '#import-open' }, { label: 'Open a code', group: 'open', icon: 'copy', press: '#city-code-import' }, REAL_PLACE, AZGAAR, HEIGHTMAP],
    ground: [
      { label: 'Paint the map', group: 'edit', icon: 'family-relief', press: '#relief-modify-open' },
      { label: 'Trace coastline', group: 'edit', icon: 'family-water', press: '#terrain-coast-trace' },
      DIAGNOSTICS,
      HEIGHTMAP,
      settle('All land settings', 'family-relief', 'land'),
    ],
    water: [{ label: 'Reroute or delete a river', group: 'edit', icon: 'move', run: () => openSide('Rivers', () => press('#rivers-open')) }, settle('River settings', 'family-water', 'land', 'relief-theme-water-hydrology')],
    land: [DIAGNOSTICS, settle('Farms and fields', 'display-ground', 'places', '')],
    town: [
      { label: 'Places', group: 'edit', icon: 'family-settlements', run: () => openSide('Places', () => {}, query('#places-panel')) },
      { label: 'Edit positions', group: 'edit', icon: 'move', run: () => ((side.hidden = true), press('#move-towns')) },
      settle('Place settings', 'family-settlements', 'places'),
      settle('Town settings', 'family-city', 'town'),
      CHOSEN_TOWNS,
    ],
    road: [settle('Road settings', 'display-roads', 'places', 'row-settle-roads'), settle('Street settings', 'display-roads', 'town', 'row-city-roads')],
    wall: [settle('Fortification settings', 'family-city', 'town', '')],
    building: [settle('House settings', 'display-buildings', 'town', 'row-city-houses')],
    name: [
      PIN,
      { label: 'Session book', group: 'edit', icon: 'book', run: () => askNotes('book') },
      settle('Origin and culture of names', 'family-settlements', 'places', ''),
      settle('Label styles', 'display-labels', 'look', 'render-theme-text'),
      settle('Map title', 'display-labels', 'look', 'render-theme-map-naming'),
    ],
    more: [
      { label: 'Measure', group: 'edit', icon: 'measure', run: () => press('#measure-tool'), map: true },
      { label: 'Tracing paper', group: 'edit', icon: 'layers', run: () => askTracing('pick') },
      PIN,
      { label: 'Building window', group: 'edit', icon: 'display-3d', run: () => press('#building-window-tool'), map: true },
      DIAGNOSTICS,
      { label: 'Crop map', group: 'edit', icon: 'fit', press: '#extent-open', map: true },
      { label: 'Lock the view', group: 'edit', icon: 'lock', run: () => press('#view-lock2d'), map: true },
      REAL_PLACE,
      AZGAAR,
      { label: 'Battlemaps', group: 'open', icon: 'grid', press: '#battlemaps-open' },
      { label: 'JSON recipe', group: 'open', icon: 'copy', press: '#expert-open' },
      { label: 'Settings and engines', group: 'settings', icon: 'settings-gear', run: () => press('#hardware-open') },
    ],
  };
  /** A field of the page's forms, under its own short name. */
  function mirrored(label: string, selector: string): HTMLElement[] {
    const source = query<HTMLInputElement>(selector);
    if (!source) return [];
    const box = make('label', 'bt-field'),
      input = make('input');
    input.type = source.type;
    box.append(make('span', '', label), input);
    input.onchange = () => {
      const typed = input.valueAsNumber;
      // The nearest number the page takes, shown in place of the one typed.
      if (Number.isFinite(typed)) {
        const least = input.min === '' ? -Infinity : Number(input.min),
          most = input.max === '' ? Infinity : Number(input.max);
        input.value = String(Math.max(least, Math.min(most, input.step === '1' ? Math.round(typed) : typed)));
      }
      enter(query<HTMLInputElement>(selector), input.value);
      sync();
    };
    refresh.push(() => {
      const from = query<HTMLInputElement>(selector);
      for (const limit of ['min', 'max', 'step', 'maxLength'] as const) if (from?.getAttribute(limit)) input.setAttribute(limit, from.getAttribute(limit)!);
      if (!from || input === document.activeElement) return;
      input.value = from.value;
      input.placeholder = from.placeholder;
    });
    return [box];
  }

  // ---- the land tool: a shape of the map in hand, or the brush
  let painting = false;
  const shapes = landShapes(state, actions),
    /** What a swatch of the brush is, for a shape in hand. */
    typeOf = (kind: string): LandType | undefined => ((LAND_TYPES as readonly string[]).includes(kind) ? (kind as LandType) : undefined);
  function pickLand(): void {
    painting = false;
    choosing = true;
    try {
      // Puts the brush down; the shapes then take the clicks.
      edit('land');
      shapes.start();
    } finally {
      choosing = false;
    }
    sync();
  }
  function paintLand(kind: string): void {
    painting = true;
    brush('land', kind);
  }
  /** A swatch: what the shape in hand becomes; with nothing in hand, what the brush paints. */
  function useLand(kind: string): void {
    const type = typeOf(kind);
    // A shape being drawn takes the type.
    if (!painting && type && shapes.drawing()) return void shapes.setType(type);
    if (painting || !(shapes.selected() || shapes.emptied())) return paintLand(kind);
    void (type ? shapes.setType(type) : shapes.remove()).catch(error => actions.toast(String(error), true));
  }
  const landShown = (): string | undefined => {
    if (painting) return zone('land')?.value;
    const held = shapes.selected();
    return held && (LAND.some(([kind]) => kind === landTypeOf(held.area)) ? landTypeOf(held.area) : kindOfType(landTypeOf(held.area)).kind);
  };
  shapes.subscribe(() => {
    if (!active() || current !== 'land' || choosing) return;
    // Escape with nothing in hand puts the tool down.
    if (!painting && !shapes.active() && !state.busy) return choose('select');
    sync();
  });

  const brushes = (mode: 'relief' | 'water' | 'land', entries: readonly (readonly [string, string, Node])[], now: () => string | undefined, pick: (value: string) => void): HTMLElement =>
    block(
      '',
      choices(
        entries.filter(([value]) => zone(mode)?.querySelector(`option[value="${value}"]`)),
        now,
        pick,
      ),
    );
  const radius = (): HTMLElement => zoneSlider('Radius', 'radius', value => formatDistance(Math.round(value), getDistanceUnit()));
  /** One step of the generation: its choices, all its settings, and the button that runs it alone. */
  function step(family: 'land' | 'places' | 'town', title: string, ready: () => boolean, next: () => boolean, run: () => Promise<unknown>, ...content: Node[]): HTMLElement {
    const start = button(RUN[family].label, () => void run(), 'bt-step-run'),
      all = button('All its settings', () => settings.open(family, ''), 'bt-step-all');
    refresh.push(() => {
      start.disabled = state.busy || !ready();
      const was = start.classList.contains('bt-main-button');
      // The step before is done: this one comes into sight.
      if (start.classList.toggle('bt-main-button', next()) && !was && state.world) requestAnimationFrame(() => start.scrollIntoView({ block: 'nearest' }));
    });
    const box = block(title, ...content, row('bt-step-foot', all, start));
    box.classList.add('bt-step');
    return box;
  }
  /** The pictures of a choice, small, with the name of the chosen one beside its title. */
  function named(title: string, pictures: HTMLElement): HTMLElement {
    const chosen = make('b'),
      head = row('bt-choice', make('span', '', title), chosen);
    refresh.push(() => setPlain(chosen, Array.from(pictures.querySelectorAll('[aria-pressed="true"] > span:last-child'), each => each.textContent).join(', ')));
    return row('bt-named', head, pictures);
  }
  /** The generation, beside the map: the relief, the places, the towns, one after the other or all at once. */
  function generation(): Node[] {
    const width = query<HTMLInputElement>('#terrain-width-slider'),
      // A new land takes the place of the map shown, which stays among the recent ones.
      renewed = async (run: () => Promise<unknown>): Promise<void> => {
        revive(state.settings);
        await replaceMap(state, run);
      },
      random = square('dice', 'New seed', () => {
        void renewed(() => {
          press('#random-seed');
          return RUN.land.run(actions);
        });
      });
    refresh.push(() => (random.disabled = state.busy));
    const places = (): boolean => !!state.world?.settlements?.length,
      built = (): boolean => !!state.world?.urban || !!state.world?.settlements?.some(place => place.urban);
    const others = block(
      'Start from something else',
      row('bt-t-cards', ...tracingCards(state, actions, run => refresh.push(run))),
      options('new'),
      recentMapCards(state, actions, () => choose('select')),
    );
    others.classList.add('bt-step');
    return [
      step(
        'land',
        'Relief',
        () => true,
        () => !state.world || !!settings.waiting('land'),
        () => renewed(() => RUN.land.run(actions)),
        sources(),
        named(
          'Biome',
          pictured('[data-climate]', '.landscape-art', source => source.dataset.climate!),
        ),
        named(
          'Shape of the land',
          pictured('.relief-strip [data-relief]', '.landscape-art', source => source.dataset.relief!),
        ),
        named(
          'Coast',
          pictured('.terrain-coast-compass button, .coast-presets .coast-preset', '.coast-art', source => source.id || source.querySelector('input')!.id),
        ),
        ...(width
          ? [
              slider(
                'Map width',
                0,
                100,
                () => scaled(width),
                value => resize(width, unscaled(width, value)),
                () => {
                  const { width: across, height: down } = mapDimensions(adaptedExtent(state.settings), state.settings.options),
                    side = (metres: number): string => formatDistance(metres, getDistanceUnit());
                  return across === down ? side(across) : `${side(across)} × ${side(down)}`;
                },
              ),
            ]
          : []),
        row('bt-seed', ...mirrored('Seed', '#seed'), random),
      ),
      step(
        'places',
        'Places and roads',
        () => !!state.world,
        () => !!state.world && !settings.waiting('land') && (!places() || !!settings.waiting('places')),
        async () => {
          // A run that failed or was stopped has said why.
          if ((await RUN.places.run(actions)) && state.world && !places()) actions.toast(words('Nobody lives here: give the map some people to place.'));
        },
        ...mirrored('People', '[data-demographic-field="population"] input'),
        cultures(
          () => state.settings.options.culture,
          value => {
            const field = query<HTMLSelectElement>('#option-culture');
            // One of the cultures the climate leaves out: the page's list takes it back, and stops following the climate.
            if (field && !field.querySelector(`option[value="${CSS.escape(value)}"]`)) field.add(new Option(translate(CULTURE_LABELS.find(([id]) => id === value)?.[1] ?? value), value));
            enter(field, value);
          },
        ),
      ),
      step(
        'town',
        'Towns',
        places,
        () => places() && !settings.waiting('land') && !settings.waiting('places') && (!built() || !!settings.waiting('town')),
        () => RUN.town.run(actions),
      ),
      others,
    ];
  }
  /** A click takes what stands there, or always one level of a town. */
  function levels(): HTMLElement {
    const box = make('div', 'bt-segments bt-levels');
    setTitle(box, 'Selection level');
    box.setAttribute('role', 'group');
    for (const [value, label] of PICK_LEVELS) {
      const item = button(label, () => {
        setPickLevel(value);
        sync();
      });
      item.dataset.level = value;
      box.append(item);
    }
    refresh.push(() => {
      for (const item of Array.from(box.children)) item.setAttribute('aria-pressed', String((item as HTMLElement).dataset.level === pickLevel()));
    });
    return box;
  }
  const TRAYS: Record<ToolId | 'new', () => Node[]> = {
    hand: () => [],
    select: () => (selecting ? [levels()] : []),
    new: () => [],
    ground: () => [
      brushes(
        'relief',
        RELIEF.map(([value, label, icon]) => [value, label, line(icon)] as const),
        () => zone('relief')?.value,
        value => brush('relief', value),
      ),
      row(
        'bt-sliders',
        radius(),
        zoneSlider('Amount', 'amount', value => `${Math.round(value)} m`),
        zoneSlider('Edge', 'hardness', value => `${Math.round(value)} %`),
      ),
    ],
    water: () => [
      row('bt-at-once bt-first', ...SOURCES.map(entry)),
      brushes(
        'water',
        WATER.map(([value, label, colour]) => [value, label, swatch(colour, value)] as const),
        () => zone('water')?.value,
        value => brush('water', value),
      ),
      row('bt-sliders', radius()),
    ],
    land: () => {
      const mode = make('div', 'bt-segments'),
        pick = button('Edit existing', pickLand),
        paint = button('Paint', () => paintLand(landShown() ?? zone('land')?.value ?? 'forest'));
      mode.append(pick, paint);
      refresh.push(() => {
        pick.setAttribute('aria-pressed', String(!painting));
        paint.setAttribute('aria-pressed', String(painting));
        tray.dataset.land = painting ? 'paint' : shapes.selected() ? 'held' : 'pick';
      });
      return [
        mode,
        row('bt-sliders', radius()),
        brushes(
          'land',
          LAND.map(([value, label, colour]) => [value, label, swatch(colour, value)] as const),
          landShown,
          useLand,
        ),
      ];
    },
    town: () => {
      const mode = make('div', 'bt-segments'),
        place = button('Place a new one', () => townKey !== undefined && choose('town')),
        change = button('Change a town', () => townKey === undefined && choose('town', state.selectedTown));
      mode.append(place, change);
      refresh.push(() => {
        mode.hidden = !state.world?.settlements?.length;
        place.disabled = change.disabled = state.busy;
        place.setAttribute('aria-pressed', String(townKey === undefined));
        change.setAttribute('aria-pressed', String(townKey !== undefined));
      });
      if (townKey !== undefined) return [mode, townEditor()];
      const status = make('span', 'bt-status'),
        build = button('Build', placer.build, 'bt-main-button'),
        ownOptions = townOptions.button();
      ownOptions.classList.add('bt-quiet');
      refresh.push(() => {
        const issue = placer.issue();
        setText(status, issue ? ISSUES[issue] : placer.ready() ? 'Ready to build' : 'Click on the map');
        status.dataset.state = issue ? 'refused' : '';
        build.disabled = !placer.ready() || state.busy;
      });
      return [
        mode,
        row(
          'bt-line-up',
          slider(
            'People',
            0,
            100,
            () => positionOf(population),
            value => ((population = populationAt(value)), placer.redraw()),
            () => population.toLocaleString(numberLocale()),
          ),
          cultures(
            () => culture || state.settings.options.culture,
            value => (culture = value),
          ),
          ownOptions,
          status,
          build,
        ),
      ];
    },
    road: () => {
      const shortcuts = make('div', 'bt-borrowed');
      loan.take(query('.v2-network-shortcuts'), shortcuts);
      regional?.dispose();
      regional = regionalRoads(state, actions, () => active() && choose('road'));
      refresh.push(regional.sync);
      const note = make('p', 'bt-note');
      // Each of the two buttons has its own gestures; the question mark puts the full instructions of the page's panel here.
      const say = (): void => {
        const all = side.classList.contains('bt-help-open') && query('.v2-network-editor > .hint')?.textContent;
        if (all) return setPlain(note, all);
        setText(
          note,
          shortcuts.querySelector('[data-network-quick="draw"][aria-pressed="true"]')
            ? 'Click the start of the road, then double-click its end. Clicks in between add waypoints; Escape gives up.'
            : 'Click a coloured road or a street, then drag its points. Finish computes the towns it crosses once.',
        );
      };
      say();
      refresh.push(say);
      return [block('', shortcuts, note), regional.element];
    },
    wall: () => [block('', make('p', 'bt-note bt-wall-pick', 'Click a town: its wall opens. A town without a wall shows its card, where you give it one.'))],
    building: () => {
      const search = make('div', 'bt-borrowed');
      loan.take(query('#building-place-search'), search);
      return [
        block(
          '',
          button('Place a building', () => placeNewBuilding(), 'bt-main-button', line('plus')),
          search,
        ),
        make('p', 'bt-note', 'Click a building on the map to open its card.'),
      ];
    },
    name: () => [],
    more: () => [],
  };
  /** The width slider of the page counts metres over a wide range: equal steps of ours multiply the width. */
  const scaled = (input: HTMLInputElement): number => (100 * Math.log(Number(input.value) / Number(input.min))) / Math.log(Number(input.max) / Number(input.min));
  const unscaled = (input: HTMLInputElement, at: number): number => {
    const raw = Number(input.min) * (Number(input.max) / Number(input.min)) ** (at / 100),
      unit = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
    return Math.round(raw / unit) * unit;
  };

  /** The longer side of the map; a rectangle keeps its shape, where the slider of the page makes a square. */
  function resize(source: HTMLInputElement, metres: number): void {
    const { width, height } = mapDimensions(adaptedExtent(state.settings), state.settings.options);
    if (width === height) return enter(source, String(metres));
    const share = Math.max(metres / Math.max(width, height), Number(source.min) / Math.min(width, height));
    setMapDimensions(state.settings, width * share, height * share);
    void actions.syncControls();
    actions.touchRecipe();
  }

  function leave(): void {
    placer.stop();
    leaveTray();
    leaveTray = () => {};
    side.hidden = true;
    side.classList.remove('bt-help-open', 'bt-is-blocked');
    // What is lent goes back before the panes are emptied.
    for (const node of [query('#editor-dock'), query('.v2-network-shortcuts'), query('#building-place-search'), query('#places-panel'), query('.v2-road-session'), query('.v2-wall-session')]) if (node) loan.giveBack(node);
    sideTop.replaceChildren();
    sideFoot.replaceChildren();
    sideMore.replaceChildren();
    for (const id of ['#pin-tool', '#measure-tool']) if (query(id)?.getAttribute('aria-pressed') === 'true') press(id);
    if (current !== 'select') edit('navigate');
  }
  /** The whole chain, from the first step whose settings changed. */
  async function everything(): Promise<void> {
    if (state.busy) return;
    revive(state.settings);
    const first = firstPendingGeneration(state.settings, state.pristine ?? state.world, actions.cityTargets());
    if (!first) return actions.toast(words('Nothing has changed since this map. For another land, press the dice.'));
    // Another land takes the place of the map shown, which stays among the recent ones.
    await (first.family === 'region' ? replaceMap(state, () => actions.runFullGeneration()) : actions.runFullGeneration());
  }
  function draw(): void {
    refresh = [];
    const empty = !state.world && current !== 'new',
      content = empty ? [noWorld()] : TRAYS[current](),
      sided = !!state.world && !!SIDED[current as ToolId],
      // The tools that need a map have nothing to offer without one.
      others = current !== 'new' && EXTRAS[current] && (!empty || current === 'more') ? options(current) : undefined;
    tray.replaceChildren(...(sided ? [] : content));
    tray.classList.remove('bt-opened');
    if (sided) {
      sideTop.replaceChildren(...content);
      if (current === 'road') sideTop.firstElementChild?.append(help);
      sideMore.replaceChildren(...(others ? [others] : []));
    }
    if (current === 'new') {
      setText(sideTitle, 'New map');
      sideMore.replaceChildren(...generation());
      const whole = button('Generate everything', () => void everything(), 'bt-whole');
      refresh.push(() => (whole.disabled = state.busy));
      sideFoot.replaceChildren(whole);
      side.hidden = false;
    } else if (state.world) {
      const extra = make('div', 'bt-tray-parts');
      leaveTray = fillTray(extra, current);
      if (extra.childElementCount) (sided ? sideTop : tray).append(extra);
    }
    if (!sided && others) {
      const text = NOTES[current as ToolId],
        note = text && !empty && make('p', 'bt-note', text),
        // "More" is only its entries, and a tool with few of them shows them in its first line: the others fold them, the map keeps the room.
        folded = current !== 'more' && !others.matches('.bt-at-once');
      if (note) note.onclick = () => note.classList.toggle('bt-whole-note');
      if (folded) tray.append(folding(current as ToolId, others), ...(note ? [note] : []), others);
      else tray.append(others, ...(note ? [note] : []));
      if (current === 'more') tray.classList.add('bt-opened');
    }
    tray.hidden = !tray.childElementCount;
    tray.dataset.tray = current;
    delete tray.dataset.land;
  }
  /** Shows the panel of a tool; `start` puts the tool in hand, unless the page just did. */
  function openSided(id: ToolId, start: boolean): void {
    const def = SIDED[id];
    if (!def) return;
    const source = query<HTMLButtonElement>(def.start);
    if (start && source?.disabled) {
      // The terrain preview of a single stage holds the map: say so, and offer the way out.
      const why = make('p', 'bt-note', 'Close the terrain preview to edit roads or rivers.');
      blocked.replaceChildren(
        why,
        button('Close preview', () => press('#preview-close')),
      );
      setText(sideTitle, def.title);
      sideTop.append(blocked);
      side.classList.add('bt-is-blocked');
      side.hidden = false;
      return;
    }
    openSide(def.title, () => start && press(def.start));
    // Validate, cancel and what the session says.
    if (id === 'road' || id === 'wall') {
      const session = make('div', 'bt-session');
      sideFoot.prepend(session);
      loan.take(query(`.v2-${id}-session`), session);
    }
  }
  const blocked = make('section', 'bt-blocked');
  /** An editor started from a card or a name: its tool is the one in hand. */
  function adopt(id: ToolId): void {
    leaveTray();
    leaveTray = () => {};
    current = id;
    draw();
    openSided(id, false);
    if (id === 'water') openSide('Rivers', () => {});
    sync();
  }
  function choose(id: ToolId | 'new', changeTown?: string): void {
    if (state.busy && id !== 'select') return;
    choosing = true;
    try {
      if (id !== current) closeCard();
      resume = retake = undefined;
      leave();
      current = id;
      townKey = changeTown;
      draw();
      if (state.world) {
        if (id === 'ground') brush('relief', zone('relief')?.value || 'raise');
        else if (id === 'water') brush('water', watered ? zone('water')!.value : ((watered = true), 'lake'));
        else if (id === 'land') pickLand();
        else if (id === 'town' && townKey === undefined) (edit('placement'), placer.start());
        else if (id === 'building') press('[data-editor-open="city"]');
        else openSided(id as ToolId, true);
      }
    } finally {
      choosing = false;
    }
    sync();
  }
  /** A tool taken by the user; nothing: the tool in hand is put down. */
  function take(id?: ToolId | 'new'): void {
    if (id !== 'hand' && id !== 'select') return choose(id ?? 'select');
    selecting = id === 'select';
    try {
      localStorage.setItem(POINTER_KEY, id);
    } catch {
      /* Private mode: the choice lasts as long as the page. */
    }
    if (!selecting) closeCard();
    choose('select');
    if (!selecting && query('#select-tool')?.getAttribute('aria-pressed') === 'true') edit('navigate');
  }
  /** The Building tool takes houses by itself; elsewhere only the arrow selects. */
  const picking = (): boolean => (current === 'select' || current === 'new' ? selecting : current === 'building');
  /** Clicking an object opens its card: the selection is on with the arrow, whenever no other tool holds the map. */
  function select(): void {
    // A place being moved, a land shape in hand or the question of a new building's road keep the map.
    if (state.pendingSettlement || landShapes(state, actions).active() || query('[data-building-road-question]')) return;
    if (!picking() || !state.world || state.busy || query<HTMLInputElement>('#inspect-mode')?.checked || query('#select-tool')?.hasAttribute('disabled')) return;
    for (const id of ['#pin-tool', '#measure-tool', '#move-towns']) if (query(id)?.getAttribute('aria-pressed') === 'true') return;
    choosing = true;
    try {
      press('#select-tool');
    } finally {
      choosing = false;
    }
  }
  function sync(): void {
    if (!active()) return;
    buttons.forEach((item, i) => {
      const locked = state.busy && item.dataset.betaTool !== 'select' && item.dataset.betaTool !== 'hand';
      if (item.disabled === locked) return;
      item.disabled = locked;
      setTitle(item, locked ? 'Wait until the map is drawn.' : TOOLS[i].label);
    });
    if (sourceBefore && !settings.isOpen() && !state.busy) {
      const back = sourceBefore;
      sourceBefore = undefined;
      if (!state.settings.terrain?.sketch && query('#source-heightmap')?.getAttribute('aria-checked') === 'true') {
        press(`#${back.id}`);
        // Going to a heightmap and back writes more than the source.
        state.settings.terrain = back.terrain;
        void actions.syncControls();
        actions.touchRecipe();
      }
    }
    if (resume) {
      if (state.busy || editHistoryOf(state)?.pending()) return;
      const mode = resume;
      resume = undefined;
      brush(mode, zone(mode)!.value);
    }
    if (retake && !state.busy) return choose(retake);
    if (editingTown() && !state.busy && !state.world?.settlements?.length) return choose('town');
    // The brush was put down (Escape): back to the shapes.
    if (current === 'land' && painting && !choosing && !state.busy && query('#zone-layer-tool [data-zone-mode="land"]')?.getAttribute('aria-pressed') !== 'true') return pickLand();
    document.body.dataset.betaUse = current;
    document.body.dataset.betaPointer = picking() ? 'select' : 'hand';
    const pressed = current === 'select' && !selecting ? 'hand' : current;
    buttons.forEach(item => item.setAttribute('aria-pressed', String(item.dataset.betaTool === pressed)));
    for (const run of refresh) run();
    const now = SIDED[current as ToolId];
    if (now && side.classList.contains('bt-is-blocked') && query<HTMLButtonElement>(now.start)?.disabled === false) return choose(current);
    const done = query<HTMLButtonElement>('#edit-done');
    // Roads and walls have their own button, beside Cancel.
    side.classList.toggle('bt-generation', current === 'new');
    finish.hidden = !done || done.hidden || current === 'road' || current === 'wall' || current === 'new';
    finish.disabled = !!done?.disabled;
    if (done) setPlain(finish.firstElementChild as HTMLElement, done.textContent ?? '');
    select();
  }
  mountWallPick(
    state,
    actions,
    () => active() && current === 'wall',
    () => choose('select'),
  );
  // Finished: the same tool is taken again, once the towns the drawing changed are there.
  window.addEventListener('v2-plan-finished', event => {
    if (!active()) return;
    retake = (event as CustomEvent<'road' | 'wall'>).detail;
    setTimeout(sync);
  });
  // Roads given up: the pointer is back, a click opens a card again.
  const roads = query('.v2-road-session');
  if (roads) new MutationObserver(() => roads.hidden && active() && current === 'road' && !retake && choose('select')).observe(roads, { attributes: true, attributeFilter: ['hidden'] });
  window.addEventListener('v2-edit-mode', event => {
    if (!active() || choosing) return;
    const token = (event as CustomEvent<string>).detail;
    if (token === '3d' || (token === 'busy' && shoreStrokeApplying()) || token === 'family') return;
    if (token === 'busy' && editingTown()) return;
    if (token === 'busy' && side.hidden && (current === 'ground' || current === 'water' || painting) && editHistoryOf(state)?.pending()) {
      resume = current === 'ground' ? 'relief' : current === 'water' ? 'water' : 'land';
      return;
    }
    // An undo, or roads made again: the run closes the drawing or the names, and the tool is taken again after it.
    if (token === 'busy' && (current === 'name' || ((current === 'road' || current === 'wall') && editHistoryOf(state)?.pending()))) {
      retake = current;
      return;
    }
    // An undo or the end of an edit: the tool stays in hand.
    if (token === 'busy' && current === 'land') return;
    if ((current === 'road' || current === 'water' || current === 'name' || current === 'wall') && (token === 'paths' || token.startsWith('network:') || token === 'walls' || token === 'labels'))
      // Once the page's panel shows the tool taken.
      return queueMicrotask(() => refresh.forEach(run => run()));
    // With the generation beside it, the map is in hand as with Select.
    const free = (): boolean => current === 'select' || current === 'building' || (current === 'new' && !!state.world);
    // Chosen in a list or by its name: the arrow is in hand from there.
    if (free() && !picking() && (token === 'buildings' || token === 'selection')) {
      selecting = true;
      // With the arrow come its levels.
      if (current === 'select') draw();
      return sync();
    }
    if (free() && picking() && stickySelection(token, true)) return;
    if (free()) {
      const started = token.startsWith('network:river') || token === 'network:addRiver' ? 'water' : token.startsWith('network:') ? 'road' : token === 'walls' ? 'wall' : token === 'labels' ? 'name' : undefined;
      // After the editor has drawn its panel.
      if (started) queueMicrotask(() => free() && adopt(started));
      // Escape put the pointer down with nothing else in hand: a click selects again.
      else if (token === 'navigate') setTimeout(sync);
      return;
    }
    if (current === 'new' || current === 'more') return;
    placer.stop();
    // A run, Escape or a tool of another panel ends this one.
    if (token === 'navigate' || token === 'busy') {
      // Already ended: leaving must not end it again.
      current = 'select';
      leave();
      draw();
      sync();
    }
  });
  // The question of a new building's road is over with its answer, or with the next click on the map.
  window.addEventListener(
    'click',
    event => {
      const question = active() && query('[data-building-road-question]');
      if (!question) return;
      if (event.target === state.canvas) question.querySelector('button')?.click();
      setTimeout(sync);
    },
    true,
  );
  window.addEventListener('keydown', event => {
    if (!active() || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat) return;
    if (document.querySelector('dialog:modal') || (event.target as Element | null)?.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable]')) return;
    if (event.key === 'Enter' && placer.ready() && !(event.target as Element | null)?.closest?.('button, a, summary, [role=button]')) {
      event.preventDefault();
      return placer.build();
    }
    const tool = TOOLS.find(entry => entry.key && entry.key === event.key.toLowerCase());
    if (!tool) return;
    event.preventDefault();
    take(tool.id);
  });
  // Someone who clicks on the map with the hand is told once where the arrow is.
  let pressedAt = [0, 0];
  window.addEventListener('pointerdown', event => (pressedAt = [event.clientX, event.clientY]), true);
  state.canvas.addEventListener('click', event => {
    if (!active() || !state.world || state.busy) return;
    const distance = Math.hypot(event.clientX - pressedAt[0], event.clientY - pressedAt[1]);
    if (editingTown() && !state.pendingSettlement && !state.pendingRegionPosition && distance <= 5) {
      event.stopPropagation();
      const rect = query('#map')!.getBoundingClientRect(),
        hit = pickOnMap(state, event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height);
      if (!hit) return;
      const key = hit.building?.settlement ?? nearestSettlement(state.world, hit.site ?? hit.point)?.key;
      if (key) {
        townKey = key;
        sync();
      }
      return;
    }
    if (told || current !== 'select' || selecting || kept() || distance > 4) return;
    told = true;
    actions.toast(words(WHERE_ARROW));
  });
  onSlotsChange(() => active() && draw());

  return {
    dock,
    side,
    picks: () => (current === 'land' ? (painting || shapes.drawing() ? undefined : 'land') : picking() && query('#select-tool')?.getAttribute('aria-pressed') === 'true' ? 'all' : undefined),
    entries() {
      // "New map" is an action of the menu.
      const out = TOOLS.filter((tool, i) => tool.id !== 'more' && tool.id !== 'new' && !buttons[i].disabled).map(tool => ({ label: words(tool.label), where: words('Tool'), run: () => take(tool.id) }));
      if (state.busy) return out;
      const kinds = (tool: ToolId, list: readonly (readonly [string, string, ...unknown[]])[], use: (value: string) => void): void => {
        for (const [value, label] of list) out.push({ label: words(label), where: words(TOOLS.find(each => each.id === tool)!.label), run: () => (choose(tool), use(value)) });
      };
      kinds('ground', RELIEF, value => brush('relief', value));
      kinds('water', WATER, value => brush('water', value));
      kinds('land', LAND, paintLand);
      for (const extra of SOURCES) out.push({ label: words(extra.label), where: words('Water'), run: () => (current !== 'water' && choose('water'), runExtra(extra)) });
      for (const [id, extras] of Object.entries(EXTRAS) as [ToolId | 'new', Extra[]][])
        for (const extra of extras) {
          const label = words(extra.label);
          if (!out.some(entry => entry.label === label)) out.push({ label, where: words(TOOLS.find(tool => tool.id === id)?.label ?? 'New map'), run: () => (extra.run && current !== id && id !== 'new' && id !== 'more' && choose(id), runExtra(extra)) });
        }
      return out;
    },
    current: () => current,
    editingTown,
    openTown,
    choose,
    sync,
    start: () => {
      current = state.world ? 'select' : 'new';
      draw();
      sync();
    },
    stop: () => {
      leave();
      current = 'select';
      tray.replaceChildren();
      refresh = [];
    },
  };
}
