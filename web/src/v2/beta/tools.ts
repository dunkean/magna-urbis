/**
 * The tool bar at the bottom of the map: the generation and ten tools, each with a tray of pictures and sliders. Every tool drives the
 * page's own one (brushes, networks, walls, names, town placement); its longer panel opens beside the map.
 */
import type { PageActions, PageState } from '../page/contract';
import type { IconId } from '../stageIcons';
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
import { button, enter, legend, line, make, painted, press, query, setPlain, setText, setTitle, square, words, type LineIcon } from './dom';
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
  { id: 'new', label: 'Generate', icon: 'source-procedural', key: 'c' },
  { id: 'ground', label: 'Ground', icon: 'family-relief', key: 't' },
  { id: 'water', label: 'Water', icon: 'family-water', key: 'w' },
  { id: 'land', label: 'Land use', icon: 'display-ground', key: 'f' },
  { id: 'road', label: 'Road', icon: 'display-roads', key: 'r' },
  { id: 'town', label: 'Town', icon: 'family-settlements', key: 'n' },
  { id: 'wall', label: 'Wall', icon: 'family-city', key: 'g' },
  { id: 'building', label: 'Building', icon: 'display-buildings', key: 'b' },
  { id: 'name', label: 'Name', icon: 'display-labels', key: 'l' },
  { id: 'more', label: 'More', icon: 'more', key: '' },
];
const WHERE_ARROW = 'To change what stands on the map, take Select (V). Navigate (H) moves the map and selects nothing.';
const LINE_ICONS = new Set<string>(['hand', 'cursor', 'more']);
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
/** A shortcut of a tool: a control of the page (`press`) or something to do. */
interface Extra {
  label: string;
  press?: string;
  run?(): void;
  icon?: IconId;
  line?: LineIcon;
  /** Works on a map: off while there is none. */
  map?: true;
}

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
  let current: ToolId | 'new' = 'select',
    /** The open tray may be folded to leave the map: the tool stays in hand. */
    choosing = false,
    /** The brush an undo took out of the hand, given back once the map is there. */
    resume: 'relief' | 'water' | 'land' | undefined,
    /** The tool whose drawing was just finished: it stays in hand for the next one. */
    retake: 'road' | 'wall' | 'name' | undefined,
    /** The shortcuts of the trays are shown. */
    unfolded = false,
    refresh: (() => void)[] = [],
    leaveTray = (): void => {},
    regional: RegionalRoads | undefined,
    /** The sea is not what a first stroke inland is for. */
    watered = false,
    townKey: string | undefined,
    population = 800,
    culture = '';

  const buttons = TOOLS.map(tool => {
    const item = make('button', 'bt-tool'),
      key = make('kbd');
    item.dataset.betaTool = tool.id;
    setPlain(key, tool.key.toUpperCase());
    item.append(LINE_ICONS.has(tool.icon) ? line(tool.icon as LineIcon) : painted(tool.icon as IconId), make('span', '', tool.label), key);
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
  /** The shortcuts of a tool, folded under the "more" button of its tray (`note`: what the tool leaves alone). */
  const advanced = (id: ToolId | 'new', note = ''): HTMLElement => {
    const box = make('div', 'bt-advanced');
    if (note) box.append(make('small', '', note));
    box.append(
      row(
        'bt-chips',
        ...EXTRAS[id]!.map(extra => {
          const item = go(extra.label, () => runExtra(extra), ...(extra.icon ? [painted(extra.icon)] : extra.line ? [line(extra.line)] : []));
          // A control of the page that lives in a panel lent only while it is used.
          if (extra.press || extra.map) refresh.push(() => (item.disabled = (!!extra.map && !state.world) || (!!extra.press && !!query<HTMLButtonElement>(extra.press)?.disabled)));
          return item;
        }),
      ),
    );
    return box;
  };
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
      button('Generate', () => choose('new'), 'bt-main-button'),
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
      locale = '',
      draftKey: string | undefined,
      base = state.settings,
      draft: { population?: number; culture?: string } = {};
    const chosen = () => world?.settlements?.find(place => place.key === townKey);
    const people = () => draft.population ?? chosen()?.population ?? 1;
    const rebuild = button(
      'Rebuild',
      () => {
        const place = chosen();
        if (state.busy || !place || world !== state.world) return;
        actions.showInspector(place.key);
        // Population resets the layout, so set its culture last.
        if (draft.population !== undefined) enter(query<HTMLInputElement>('#inspector #local-population'), String(draft.population));
        if (draft.culture !== undefined) enter(query<HTMLSelectElement>('#inspector #local-culture'), draft.culture);
        press('#inspector #build-town');
      },
      'bt-main-button',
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
      // Background builds replace the map but keep the same settings.
      if (draftKey !== townKey || (changed && base !== state.settings)) {
        draft = {};
        base = state.settings;
      }
      draftKey = townKey;
      list.value = townKey ?? '';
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
        value => (draft.population = populationAt(value, top)),
        () => people().toLocaleString(numberLocale()),
      ),
      cultures(
        () => draft.culture ?? chosen()?.culture ?? '',
        value => (draft.culture = value),
      ),
      rebuild,
      card,
    );
    return controls;
  }

  const settle = (label: string, ...where: Parameters<SettingsPanel['open']>): Extra => ({ label, run: () => settings.open(...where) });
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
  const AZGAAR: Extra = { label: 'Azgaar map', press: '#city-code-open' },
    HEIGHTMAP: Extra = { label: 'Import a heightmap', run: importHeights, icon: 'source-heightmap' },
    DIAGNOSTICS: Extra = { label: 'Diagnostic layers', run: () => openSide('Diagnostic layers', () => press('[data-editor-open="zones"]')), icon: 'display-layers', map: true },
    PIN: Extra = { label: 'Drop a pin', run: () => askNotes('place'), line: 'pin', map: true },
    SOURCE: Extra = { label: 'Place a source', run: () => openSide('Rivers', () => press('[data-network-tool="addRiver"]')), icon: 'family-water' },
    DRAW_RIVER: Extra = { label: 'Draw a river', run: () => openSide('Rivers', () => press('[data-network-tool="riverDraw"]')), icon: 'family-water' },
    TRACING: Extra = { label: 'Tracing paper', run: () => askTracing('pick'), line: 'layers' },
    HOUSE_WINDOW: Extra = { label: 'Building window', run: () => press('#building-window-tool'), icon: 'display-3d', map: true },
    REAL_PLACE: Extra = { label: 'Import a real place', press: '#osm-open' };
  const EXTRAS: Partial<Record<ToolId | 'new', Extra[]>> = {
    new: [{ label: 'Open a map', press: '#import-open' }, { label: 'Open a code', press: '#city-code-import' }, REAL_PLACE, AZGAAR, { ...HEIGHTMAP, label: 'Heightmap' }],
    ground: [{ label: 'Paint the map', press: '#relief-modify-open', icon: 'family-relief' }, { label: 'Trace coastline', press: '#terrain-coast-trace', icon: 'family-water' }, HEIGHTMAP, DIAGNOSTICS, settle('All land settings', 'land')],
    water: [DRAW_RIVER, { label: 'Reroute or delete a river', run: () => openSide('Rivers', () => press('#rivers-open')), icon: 'family-water' }, settle('River settings', 'land', 'relief-theme-water-hydrology')],
    land: [DIAGNOSTICS, settle('Farms and fields', 'places', '')],
    town: [
      { label: 'Places', run: () => openSide('Places', () => {}, query('#places-panel')), icon: 'family-settlements' },
      { label: 'Edit positions', run: () => ((side.hidden = true), press('#move-towns')), line: 'move' },
      { label: 'Build targeted cities', press: '#towns-only' },
      settle('Place settings', 'places'),
      settle('Town settings', 'town'),
    ],
    road: [settle('Road settings', 'places', 'row-settle-roads'), settle('Street settings', 'town', 'row-city-roads')],
    wall: [settle('Fortification settings', 'town', '')],
    building: [settle('House settings', 'town', 'row-city-houses')],
    name: [PIN, { label: 'Session book', run: () => askNotes('book') }, settle('Origin and culture of names', 'places', ''), settle('Label styles', 'look', 'render-theme-text'), settle('Map title', 'look', 'render-theme-map-naming')],
    more: [
      { label: 'Measure', run: () => press('#measure-tool'), line: 'measure', map: true },
      TRACING,
      PIN,
      HOUSE_WINDOW,
      DIAGNOSTICS,
      { label: 'Crop map', press: '#extent-open', map: true },
      { label: 'Battlemaps', press: '#battlemaps-open' },
      REAL_PLACE,
      AZGAAR,
      { label: 'JSON recipe', press: '#expert-open' },
      { label: 'Lock the view', run: () => press('#view-lock2d'), map: true },
      { label: 'Settings and engines', run: () => press('#hardware-open'), icon: 'settings-gear' },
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
      advanced('new'),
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
      advanced('ground', 'Water, farms and towns keep their ground. Rivers are not rerouted.'),
    ],
    water: () => [
      row(
        'bt-chips',
        go(SOURCE.label, () => runExtra(SOURCE), painted('family-water')),
      ),
      brushes(
        'water',
        WATER.map(([value, label, colour]) => [value, label, swatch(colour, value)] as const),
        () => zone('water')?.value,
        value => brush('water', value),
      ),
      row('bt-sliders', radius()),
      advanced('water', 'Shores and rivers are computed when you release.'),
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
        advanced('land', 'Water, farms and towns are left out.'),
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
      if (townKey !== undefined) return [mode, townEditor(), advanced('town')];
      const status = make('span', 'bt-status'),
        build = button('Build', placer.build, 'bt-main-button');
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
          townOptions.button(),
          status,
          build,
        ),
        advanced('town'),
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
      return [block('', shortcuts, note), regional.element, advanced('road')];
    },
    wall: () => [block('', make('p', 'bt-note bt-wall-pick', 'Click a town: its wall opens. A town without a wall shows its card, where you give it one.')), advanced('wall')],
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
        advanced('building'),
      ];
    },
    name: () => [advanced('name')],
    more: () => [advanced('more')],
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
    const content = !state.world && current !== 'new' ? [noWorld(), ...(current === 'more' ? TRAYS.more() : [])] : TRAYS[current]();
    const sided = !!state.world && !!SIDED[current as ToolId];
    tray.replaceChildren(...(sided ? [] : content));
    if (sided) {
      sideTop.replaceChildren(...content.filter(node => !(node as HTMLElement).matches('.bt-advanced')));
      if (current === 'road') sideTop.firstElementChild?.append(help);
      sideMore.replaceChildren(...content.filter(node => (node as HTMLElement).matches('.bt-advanced')));
    }
    if (current === 'new') {
      setText(sideTitle, 'Generate');
      sideMore.replaceChildren(...generation());
      const whole = button('Generate everything', () => void everything(), 'bt-whole');
      refresh.push(() => (whole.disabled = state.busy));
      sideFoot.replaceChildren(whole);
      side.hidden = false;
    } else if (state.world) {
      const extra = make('div', 'bt-tray-parts');
      leaveTray = fillTray(extra, current);
      if (extra.childElementCount) (sided ? sideTop : tray).insertBefore(extra, sided ? null : tray.querySelector(':scope > .bt-advanced'));
    }
    // The shortcuts stay folded: the map keeps the room. "More" is only shortcuts.
    const extras = sided || current === 'more' ? null : tray.querySelector<HTMLElement>(':scope > .bt-advanced');
    if (extras) {
      const more = button(
        'Advanced',
        () => {
          unfolded = !unfolded;
          fold();
        },
        'bt-more',
        line('down'),
      );
      extras.before(more);
      const fold = (): void => {
        extras.hidden = !unfolded;
        more.setAttribute('aria-expanded', String(unfolded));
      };
      fold();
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
    if (event.key === 'Enter' && placer.ready()) return placer.build();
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
      const out = TOOLS.filter((tool, i) => tool.id !== 'more' && !buttons[i].disabled).map(tool => ({ label: words(tool.label), where: words('Tool'), run: () => take(tool.id) }));
      if (state.busy) return out;
      const kinds = (tool: ToolId, list: readonly (readonly [string, string, ...unknown[]])[], use: (value: string) => void): void => {
        for (const [value, label] of list) out.push({ label: words(label), where: words(TOOLS.find(each => each.id === tool)!.label), run: () => (choose(tool), use(value)) });
      };
      kinds('ground', RELIEF, value => brush('relief', value));
      kinds('water', WATER, value => brush('water', value));
      kinds('land', LAND, paintLand);
      out.push({ label: words(SOURCE.label), where: words('Water'), run: () => (current !== 'water' && choose('water'), runExtra(SOURCE)) });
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
