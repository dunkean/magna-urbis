/**
 * The simple interface: a second face of the same page, in three steps (terrain, towns, style), with one tool rail, one
 * brush bar and the few settings most maps need. It owns no map state: every control drives the matching control of the
 * full interface, or the page operation behind it, so both faces always show the same project. A browser preference
 * keeps the chosen one; phones have their own layout and never use it.
 *
 * The full interface borrows its rail and its bar: the Editor tab shows the land tools on the right of the map, and
 * "Add settlement" places a town with the same outline and the same bar (step `edit`).
 */
import { shoreStrokeApplying } from '../page/reshore';
import './simple.css';
import type { PageActions, PageState } from '../page/contract';
import { cancelStandalonePlacement } from '../page/standalonePlacement';
import { stickySelection } from '../editingTools';
import { modelledTrees, showModelledTrees } from '../page/worldTrees';
import { mapNotInCode } from '../cityCode';
import { machineDecision } from '../machineTier';
import { numberLocale, onLanguageChange, translate } from '../i18n';
import { CULTURE_LABELS } from '../../gen/options';
import { isTilted } from '../../render/world/camera';
import { COMPACT_QUERY } from '../page/phoneLayout';
import { worldTreesAvailable } from '../display/worldVolumes';
import { placeSettlement, removeSettlement } from '../page/settlementAdd';
import { settlementDisplayName } from '../mapPresentation';
import { nearestSettlement } from '../edits';
import { landShapes } from '../landShapes';
import { ADDED_SETTLEMENT_POPULATION } from '../settlementAdd';
import { formatDistance, getDistanceUnit } from '../units';
import { simpleIcon, type SimpleIcon } from './icons';
import { mountTownPlacer, type PlacementIssue } from './townPlacer';
import { say } from './messages';
import { chooseInterface, INTERFACE_EVENT, wantedInterface } from '../beta/choice';
import { askFind } from '../beta/guest/ask';
import { createLoan } from '../beta/loan';
import { askNotes } from '../beta/notes/ask';
import { regionalRoads } from '../beta/regional';
import { askTracing } from '../beta/tracing/ask';
import { revive } from '../beta/tracing/blank';
import { liveRoofsOf, ROOFS_EVENT } from '../interiors/live';
import { M as INSIDE } from '../interiors/messages';
import { placeNewBuilding } from '../page/buildingWindow';
import { replaceMap } from '../page/recentMaps';
import { monthName } from '../sceneControls';
import satellite from './assets/style-satellite.webp';
import blueprint from './assets/style-blueprint.webp';
import engraving from './assets/style-engraving.webp';
import parchment from './assets/style-parchment.webp';
import topographic from './assets/style-topographic.webp';
import cadastre from './assets/style-cadastre.webp';

type Step = 'terrain' | 'towns' | 'style' | 'edit';
type Bar = 'relief' | 'land' | 'place' | 'pending';
interface Tool {
  id: string;
  label: string;
  icon: SimpleIcon;
  key: string;
  hint?: string;
  bar?: Bar;
  /** The tool's own settings live in the editor panel of the full interface: it is shown beside the rail. */
  dock?: boolean;
  /** It opens a window of its own: no tool is in hand after it. */
  once?: true;
  start?(): void;
}

const STYLE_CARDS = [
  ['satellite', 'Satellite', satellite],
  ['parchment', 'Parchment', parchment],
  ['topographic', 'Topographic', topographic],
  ['cadastre', 'Cadastre', cadastre],
  ['engraving', 'Engraving', engraving],
  ['blueprint', 'Blueprint', blueprint],
] as const;
const RELIEFS = [
  ['flat', 'Plain'],
  ['hills', 'Hills'],
  ['valley', 'Valley'],
  ['mountains', 'Mountains'],
  ['plateau', 'Plateau'],
  ['volcano', 'Volcano'],
] as const;
const COASTS = [
  ['none', 'Inland'],
  ['S', 'Coast'],
  ['all', 'Island'],
] as const;
const WIDTHS = [5000, 10000, 20000, 40000];
const WALLS = [
  ['auto', 'Automatic'],
  ['none', 'None'],
  ['single', 'Simple'],
  ['double', 'Double'],
] as const;
const ISSUES: Record<PlacementIssue, string> = { outside: 'Outside the map', water: 'In the water', town: 'Too close to another town' };

/** Texts already in the page's language; the shell writes them again when it changes. */
const written = new WeakMap<Element, string>();
function setText(element: Element, text: string): void {
  written.set(element, text);
  element.setAttribute('data-l10n-keep', '');
  const shown = say(text);
  if (element.textContent !== shown) element.textContent = shown;
}
function setTitle(element: HTMLElement, text: string): void {
  element.dataset.simpleTitle = text;
  element.title = say(text);
  element.setAttribute('aria-label', say(text));
}
const query = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const press = (selector: string): void => query<HTMLButtonElement>(selector)?.click();
/** Gives a control of the full interface a value, as if it had been typed or chosen there. */
function enter(selector: string, value: string): void {
  const field = query<HTMLInputElement | HTMLSelectElement>(selector);
  if (!field) return;
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}
function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) setText(element, text);
  if (element instanceof HTMLButtonElement) element.type = 'button';
  return element;
}
/** Population of a slider position 0..100, and back: equal steps multiply the town. */
const POPULATION_TOP = 50000;
const populationAt = (position: number): number => {
  const raw = ADDED_SETTLEMENT_POPULATION.min * (POPULATION_TOP / ADDED_SETTLEMENT_POPULATION.min) ** (position / 100),
    unit = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
  return Math.max(ADDED_SETTLEMENT_POPULATION.min, Math.round(raw / unit) * unit);
};
const positionOf = (population: number): number => (100 * Math.log(Math.max(1, population / ADDED_SETTLEMENT_POPULATION.min))) / Math.log(POPULATION_TOP / ADDED_SETTLEMENT_POPULATION.min);

export function mountSimpleInterface(state: PageState, actions: PageActions): void {
  const root = make('div', 'simple-shell');
  root.id = 'simple-interface';
  const header = make('header', 'simple-header'),
    rail = make('nav', 'simple-rail'),
    bar = make('div', 'simple-bar'),
    side = make('aside', 'simple-side'),
    foot = make('div', 'simple-foot'),
    code = make('p', 'simple-code'),
    note = make('p', 'simple-note'),
    view = make('div', 'simple-view');
  note.setAttribute('role', 'status');
  code.setAttribute('role', 'status');
  foot.append(code, note);
  root.append(header, rail, bar, side, foot, view);
  query('#app')!.append(root);

  /** `on`: the simple interface is shown. `editing`: the Editor tab of the full one is open, with the land tools beside the map. */
  let on = false,
    editing = false,
    step: Step = 'edit',
    tool = 'hand',
    town = '',
    population = 800,
    culture = '';
  /** Refreshes what the mounted panel shows; rebuilt with the panel. */
  let syncSide = (): void => {},
    syncBar = (): void => {};
  const compact = matchMedia(COMPACT_QUERY);

  const placer = mountTownPlacer({
    map: query('#map')!,
    canvas: state.canvas,
    groundAt: (sx, sy) => state.client.groundAt(sx, sy, query('#map')!.clientWidth, query('#map')!.clientHeight),
    projection: () => state.client.viewer.projection(),
    getWorld: () => state.world,
    busy: () => state.busy,
    population: () => population,
    build(point) {
      const connect = state.settings.runtime?.backend !== 'typescript' && state.settings.region?.roads !== null;
      void placeSettlement(state, actions, { population, culture: culture || state.settings.options.culture, name: '', connect }, point)
        .catch(error => actions.toast(String(error), true))
        // The run ended the tool; the next town is placed with the same settings.
        .finally(() => {
          if ((step === 'towns' || step === 'edit') && tool === 'hand') choose('place');
        });
    },
    changed: () => syncBar(),
  });

  // ---- the editor panel, borrowed from the sidebar of the full interface that this one hides
  const dock = query('#editor-dock')!,
    dockHome = document.createComment('editor-dock'),
    finish = make('button', 'simple-gold simple-wide simple-finish', 'Finish');
  dock.before(dockHome);
  finish.onclick = () => press('#edit-done');
  /** Under the panel of the streets: the roads that leave the map. */
  const regional = regionalRoads(state, actions, () => on && step === 'towns' && choose('streets'));
  regional.element.classList.add('simple-regional');
  /** The panel of the tool in use takes the place of the step's settings, and goes back home with the tool. */
  function placeDock(): void {
    const wanted = on && !!current().dock;
    side.classList.toggle('docked', wanted);
    if (wanted && tool === 'streets') side.append(regional.element);
    else regional.element.remove();
    if (wanted === (dock.parentElement === side)) return;
    if (wanted) side.prepend(dock, finish);
    else {
      finish.remove();
      dockHome.after(dock);
    }
  }

  // ---- tools
  const brush = (kind: string) => () => {
    pressMode('relief');
    enterIn('#zone-layer-tool', '[data-zone-field="relief"]', kind);
  };
  const land = (kind: string) => () => {
    pressMode('land');
    enterIn('#zone-layer-tool', '[data-zone-field="land"]', kind);
  };
  const shore = (kind: string) => () => {
    pressMode('water');
    enterIn('#zone-layer-tool', '[data-zone-field="water"]', kind);
  };
  const enterIn = (host: string, selector: string, value: string) => enter(`${host} ${selector}`, value);
  function pressMode(mode: string): void {
    const button = query(`#zone-layer-tool [data-zone-mode="${mode}"]`);
    window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: 'paths' }));
    if (button?.getAttribute('aria-pressed') !== 'true') button?.click();
  }
  const NAVIGATE: Tool = { id: 'hand', label: 'Navigate', icon: 'hand', key: 'h', hint: 'Drag to move · wheel to zoom · right button to turn' };
  const SCULPT = 'Drag to sculpt · Shift swaps raise and lower · right button and wheel move the view';
  const PAINT = 'Drag to paint · right button and wheel move the view';
  const SHORE = 'Drag to paint · shores and rivers are computed when you release';
  /** The words of the river editor, whose tool it is. */
  const RIVER = 'Click dry land: the river finds its own way down to the nearest water or to the edge of the map.';
  const PLACE: Tool = { id: 'place', label: 'Place', icon: 'town', key: 'n', bar: 'place', hint: 'Click to set the town down · drag it to adjust · click it to build', start: () => (edit('placement'), placer.start()) };
  const LAND: (Tool | undefined)[] = [
    { id: 'raise', label: 'Raise', icon: 'up', key: 'r', bar: 'relief', hint: SCULPT, start: brush('raise') },
    { id: 'lower', label: 'Dig', icon: 'down', key: 'b', bar: 'relief', hint: SCULPT, start: brush('lower') },
    { id: 'smooth', label: 'Smooth', icon: 'smooth', key: 'l', bar: 'relief', hint: SCULPT, start: brush('smooth') },
    { id: 'flatten', label: 'Level', icon: 'flat', key: 'p', bar: 'relief', hint: SCULPT, start: brush('flatten') },
    { id: 'roughen', label: 'Roughen', icon: 'rough', key: 'a', bar: 'relief', hint: SCULPT, start: brush('roughen') },
    { id: 'restore', label: 'Original ground', icon: 'restore', key: 'o', bar: 'relief', hint: SCULPT, start: brush('restore') },
    undefined,
    { id: 'land', label: 'Land', icon: 'land', key: 't', bar: 'land', hint: SHORE, start: shore('land') },
    { id: 'sea', label: 'Sea', icon: 'sea', key: 'm', bar: 'land', hint: SHORE, start: shore('sea') },
    { id: 'lake', label: 'Lake', icon: 'lake', key: 'k', bar: 'land', hint: SHORE, start: shore('lake') },
    { id: 'river', label: 'River', icon: 'river', key: 'v', dock: true, hint: RIVER, start: () => press('[data-network-tool="addRiver"]') },
    undefined,
    { id: 'forest', label: 'Forest', icon: 'tree', key: 'f', bar: 'land', hint: PAINT, start: land('forest') },
    { id: 'clear', label: 'Clear', icon: 'clear', key: 'd', bar: 'land', hint: PAINT, start: land('clear') },
    {
      id: 'areas',
      label: 'Fields and woods',
      icon: 'shape',
      key: 'u',
      dock: true,
      hint: 'Click a field, a wood or a marsh to edit its outline.',
      start() {
        press('[data-editor-open="zones"]');
        landShapes(state, actions).start();
      },
    },
  ];
  const TOOLS: Record<Step, (Tool | undefined)[]> = {
    terrain: [NAVIGATE, undefined, ...LAND],
    edit: [NAVIGATE, undefined, ...LAND, undefined, PLACE],
    towns: [
      NAVIGATE,
      undefined,
      PLACE,
      { id: 'move', label: 'Move', icon: 'move', key: 'g', bar: 'pending', hint: 'Drag a town to its new place, then apply', start: () => press('#move-towns') },
      { id: 'remove', label: 'Remove', icon: 'del', key: 'x', hint: 'Click the town to remove', start: () => edit('placement') },
      undefined,
      { id: 'streets', label: 'Streets', icon: 'street', key: 'r', dock: true, hint: 'Click a street or a road to edit it', start: () => press('[data-network-quick="roads"]') },
      { id: 'walls', label: 'Walls', icon: 'wall', key: 'w', dock: true, hint: 'Click a town wall to edit it', start: () => press('[data-wall-tool]') },
      { id: 'buildings', label: 'Buildings', icon: 'house', key: 'b', dock: true, hint: 'Click a building or an area to edit it', start: () => press('[data-editor-open="city"]') },
      { id: 'build', label: 'New building', icon: 'add', key: 'c', hint: 'Choose a building, then click where it goes', once: true, start: placeNewBuilding },
    ],
    style: [
      NAVIGATE,
      undefined,
      { id: 'names', label: 'Names', icon: 'name', key: 'n', dock: true, hint: 'Click a name to edit it', start: () => press('#labels-open') },
      { id: 'pin', label: 'Pins', icon: 'pin', key: 'e', hint: 'Click on the map to drop a pin', start: () => press('#pin-tool') },
      { id: 'measure', label: 'Measure', icon: 'rule', key: 'm', hint: 'Click to add points', start: () => press('#measure-tool') },
    ],
  };
  const edit = (token: string): void => void window.dispatchEvent(new CustomEvent('v2-edit-mode', { detail: token }));
  const current = (): Tool => TOOLS[step].find(entry => entry?.id === tool) ?? NAVIGATE;

  let choosing = false;
  function choose(id: string): void {
    const next = TOOLS[step].find(entry => entry?.id === id) ?? NAVIGATE;
    if (next !== NAVIGATE && (!state.world || state.busy)) {
      if (!state.world) actions.toast('Create the terrain first.');
      return;
    }
    choosing = true;
    try {
      leaveTool();
      tool = next.once ? 'hand' : next.id;
      next.start?.();
    } finally {
      choosing = false;
    }
    render();
  }
  /** Ends the tool in use: the toggles are pressed again, the others stop on the page's own signal. */
  function leaveTool(): void {
    placer.stop();
    for (const id of ['#pin-tool', '#measure-tool']) if (query(id)?.getAttribute('aria-pressed') === 'true') press(id);
    edit('navigate');
  }

  // ---- header
  const brand = make('b');
  brand.textContent = 'MAGNA URBIS';
  brand.dataset.l10nKeep = '';
  const iconButton = (icon: SimpleIcon, label: string, run: () => void): HTMLButtonElement => {
    const button = make('button', 'simple-square');
    button.innerHTML = simpleIcon(icon);
    setTitle(button, label);
    button.onclick = run;
    return button;
  };
  const undo = iconButton('undo', 'Undo', () => void actions.undoEdit()),
    redo = iconButton('redo', 'Redo', () => void actions.redoEdit());
  const steps = make('div', 'simple-steps');
  steps.setAttribute('role', 'group');
  const stepButtons = (
    [
      ['terrain', 'Terrain'],
      ['towns', 'Towns'],
      ['style', 'Style'],
    ] as const
  ).map(([id, label], index) => {
    const button = make('button'),
      number = make('span'),
      text = make('span', '', label);
    number.textContent = `${index + 1}`;
    button.dataset.step = id;
    button.append(number, text);
    button.onclick = () => goTo(id);
    steps.append(button);
    return button;
  });
  const action = (label: string, target: string, className = ''): HTMLButtonElement => {
    const button = make('button', className, label);
    button.onclick = () => press(target);
    return button;
  };
  const menu = make('div', 'simple-menu');
  menu.id = 'simple-menu';
  menu.popover = 'auto';
  const full = make('button', '', 'Full interface');
  full.id = 'simple-leave';
  full.onclick = () => chooseInterface('full');
  const beta = make('button', '', 'New interface');
  beta.onclick = () => chooseInterface('beta');
  const doing = (label: string, run: () => void): HTMLButtonElement => {
    const button = make('button', '', label);
    button.onclick = run;
    return button;
  };
  /** Shows the whole map in small, with its scale and its figures. */
  const overview = doing('Overview', () => overview.setAttribute('aria-pressed', String(document.body.classList.toggle('simple-overview'))));
  overview.setAttribute('aria-pressed', 'false');
  // Three columns: another map, this map, the application.
  const menuActions = [
    [
      action('Start from an empty page', '#autosave-new'),
      doing('Blank sheet', () => askTracing('blank')),
      doing('Tracing paper', () => askTracing('pick')),
      action('Open a code', '#city-code-import'),
      action('Import a real place', '#osm-open'),
      action('Azgaar map', '#city-code-open'),
      action('Trace coastline', '#terrain-coast-trace'),
    ],
    [
      doing('Illustrate', () => press('.illustration-trigger, #illustration-open')),
      action('Battlemaps', '#battlemaps-open'),
      doing('Drop a note', () => askNotes('place')),
      doing('Session book', () => askNotes('book')),
      action('Building window', '#building-window-tool'),
      action('Crop map', '#extent-open'),
      action('Copy the code of this map', '#city-code-chip-copy'),
      action('Lock the view', '#view-lock2d'),
      overview,
    ],
    [
      action('Settings and engines', '#hardware-open'),
      action('JSON recipe', '#expert-open'),
      action('Reset every setting', '#settings-reset'),
      action('Copy for debugging', '#city-code-chip-debug'),
      action('Recent changes', '#changelog-open'),
      action('Links', '#project-links-open'),
      action('Download app', '#desktop-download'),
      beta,
      full,
    ],
  ];
  const languages = make('select');
  languages.id = 'simple-language';
  languages.onchange = () => enter('#language-select', languages.value);
  setTitle(languages, 'Language');
  for (const entries of menuActions) {
    const column = make('div');
    column.append(...entries);
    menu.append(column);
    for (const entry of entries) entry.addEventListener('click', () => menu.hidePopover());
  }
  const more = iconButton('more', 'More', () => menu.togglePopover());
  header.append(
    brand,
    undo,
    redo,
    iconButton('find', 'Find a setting, a place, an action', askFind),
    steps,
    make('span', 'simple-gap'),
    languages,
    action('Open', '#import-open', 'simple-quiet'),
    action('Save', '#save-map', 'simple-quiet'),
    action('Export', '#export-open', 'simple-gold'),
    more,
    menu,
  );

  // ---- view buttons
  const flat = make('button'),
    tilted = make('button');
  flat.textContent = '2D';
  tilted.textContent = '3D';
  flat.onclick = () => isTilted(state.client.viewer.getView()) && press('#view3d');
  tilted.onclick = () => !isTilted(state.client.viewer.getView()) && press('#view3d');
  const zoom = (glyph: string, label: string, target: string): HTMLButtonElement => {
    const button = make('button');
    button.textContent = glyph;
    setTitle(button, label);
    button.onclick = () => press(target);
    return button;
  };
  const trees = make('button', '', '3D trees');
  trees.id = 'simple-trees';
  trees.onclick = () => {
    showModelledTrees(state, actions, !modelledTrees(state));
    sync();
  };
  // Walk or fly, relief, trees and depth of the tilted map: the page's own bar, lent while this interface is shown.
  const loan = createLoan(),
    camera = make('div', 'simple-camera'),
    roofs = make('button');
  roofs.id = 'simple-roofs';
  roofs.onclick = () => liveRoofsOf(state)?.toggle();
  window.addEventListener(ROOFS_EVENT, () => later());
  root.append(camera);
  view.append(flat, tilted, roofs, trees, zoom('+', 'Zoom in', '#zoom-in'), zoom('−', 'Zoom out', '#zoom-out'), zoom('⛶', 'Fit map', '#fit-map'));

  // ---- panel parts
  const section = (title: string, ...content: HTMLElement[]): HTMLElement => {
    const box = make('section');
    box.append(make('h3', '', title), ...content);
    return box;
  };
  /** Choices drawn as buttons; `current` is read back from the page at each refresh. */
  function chips(values: readonly (readonly [string, string])[], currentValue: () => string | undefined, choose: (value: string) => void, verbatim = false) {
    const box = make('div', 'simple-chips');
    for (const [value, label] of values) {
      const button = make('button');
      if (verbatim) button.textContent = label;
      else setText(button, label);
      button.dataset.value = value;
      button.onclick = () => {
        choose(value);
        sync();
      };
      box.append(button);
    }
    return {
      box,
      sync() {
        const now = currentValue();
        box.querySelectorAll('button').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.value === now)));
      },
    };
  }
  /** A menu showing the entries of one of the page's own menus. */
  function mirror(source: () => HTMLSelectElement | null, write: (value: string) => void) {
    const select = make('select');
    let shown = '';
    select.onchange = () => {
      write(select.value);
      sync();
    };
    return {
      select,
      sync(value?: string) {
        const from = source();
        if (!from) return;
        if (from.innerHTML !== shown) select.innerHTML = shown = from.innerHTML;
        const wanted = value ?? from.value;
        // The page's menu follows the relief chosen for the next map: what this map's town has stays in the list.
        if (wanted && !select.querySelector(`option[value="${CSS.escape(wanted)}"]`)) select.add(new Option(translate(CULTURE_LABELS.find(([id]) => id === wanted)?.[1] ?? wanted), wanted), 0);
        select.value = wanted;
      },
    };
  }
  function slider(label: string, min: number, max: number, read: () => number, write: (value: number) => void, text: (value: number) => string) {
    const box = make('label', 'simple-slider'),
      input = make('input'),
      output = make('output');
    Object.assign(input, { type: 'range', min: String(min), max: String(max) });
    box.append(make('span', '', label), input, output);
    input.oninput = () => {
      write(input.valueAsNumber);
      output.textContent = text(input.valueAsNumber);
    };
    return {
      box,
      input,
      sync() {
        if (document.activeElement !== input || !input.matches(':active')) input.value = String(read());
        output.textContent = text(input.valueAsNumber);
      },
    };
  }
  function toggle(label: string, source: string) {
    const box = make('label', 'simple-toggle'),
      input = make('input');
    input.type = 'checkbox';
    input.onchange = () => {
      const target = query<HTMLInputElement>(source);
      if (target && target.checked !== input.checked) target.click();
    };
    box.append(make('span', '', label), input);
    return { box, sync: () => (input.checked = !!query<HTMLInputElement>(source)?.checked) };
  }
  const primary = (label: string, run: () => void): HTMLButtonElement => {
    const button = make('button', 'simple-gold simple-wide', label);
    button.dataset.run = '';
    button.onclick = run;
    return button;
  };
  /** The settings left out of the simple interface, in the full one. */
  const advanced = (text: string, open: () => void): HTMLElement => {
    const button = make('button', 'simple-advanced'),
      words = make('span');
    words.append(make('b', '', 'Advanced'), make('small', '', text));
    button.append(words, '›');
    button.onclick = () => {
      chooseInterface('full');
      open();
    };
    return button;
  };

  function terrainPanel(): (() => void)[] {
    const relief = chips(
      RELIEFS,
      () => query<HTMLSelectElement>('#terrain-relief')?.value,
      value => press(`#terrain-controls [data-relief="${value}"]`),
    );
    const coast = chips(COASTS, coastNow, chooseCoast);
    // The biome pictures of the full interface, with its own names.
    const biomes = make('div', 'simple-biomes');
    const biomeSync = Array.from(document.querySelectorAll<HTMLButtonElement>('#terrain-controls [data-climate]')).map(source => {
      const button = make('button'),
        caption = make('span');
      caption.dataset.l10nKeep = '';
      button.dataset.biome = source.dataset.climate;
      button.append(source.querySelector('.landscape-art')!.cloneNode(), caption);
      button.onclick = () => {
        source.click();
        sync();
      };
      biomes.append(button);
      return () => {
        caption.textContent = source.getAttribute('aria-label') ?? '';
        button.title = source.title;
        button.hidden = source.hidden;
        button.setAttribute('aria-pressed', source.getAttribute('aria-checked') ?? 'false');
      };
    });
    const width = chips(
      WIDTHS.map(metres => [String(metres), formatDistance(metres, getDistanceUnit())] as const),
      () => query<HTMLInputElement>('#terrain-width-slider')?.value,
      value => enter('#terrain-width-slider', value),
      true,
    );
    const create = primary('New terrain', () => {
      // The brushes shaped the ground of the map being replaced, which stays among the recent ones.
      if (state.settings.terrain?.modification) delete state.settings.terrain.modification;
      revive(state.settings);
      press('#random-seed');
      void replaceMap(state, () => actions.generate('terrain'));
    });
    side.append(
      section('Relief', relief.box),
      section('Sea', coast.box),
      section('Biome', biomes),
      section('Map width', width.box),
      create,
      make('p', 'simple-help', 'The brushes keep farms and towns in place.'),
      advanced('Seed, erosion, rivers, heightmap', () => state.chain.selectFamily('region')),
    );
    return [relief.sync, coast.sync, width.sync, ...biomeSync];
  }
  const COAST_SIDES = ['NW', 'N', 'NE', 'W', 'E', 'SW', 'S', 'SE'];
  const coastPressed = (id: string): boolean => query(`#terrain-coast-${id}`)?.getAttribute('aria-pressed') === 'true';
  function coastNow(): string {
    if (coastPressed('all')) return 'all';
    return COAST_SIDES.some(coastPressed) ? 'S' : 'none';
  }
  function chooseCoast(value: string): void {
    if (value === coastNow()) return;
    if (value !== 'all' || coastNow() !== 'none') press('#terrain-coast-none');
    if (value !== 'none') press(`#terrain-coast-${value}`);
  }

  const townNow = () => state.world?.settlements?.find(place => place.key === town);
  function townsPanel(): (() => void)[] {
    const list = make('div', 'simple-places'),
      create = primary('Create the towns', () => void actions.runFullGeneration()),
      details = make('div', 'simple-town');
    let draft: { population?: number; culture?: string; walls?: string } = {},
      draftOf = '';
    const people = slider(
      'Inhabitants',
      0,
      100,
      () => positionOf(draft.population ?? townNow()?.population ?? 0),
      value => (draft.population = populationAt(value)),
      value => (draft.population ?? (Math.abs(value - positionOf(townNow()?.population ?? 0)) < 1 ? townNow()?.population : undefined) ?? populationAt(value)).toLocaleString(numberLocale()),
    );
    const cultures = mirror(
      () => query<HTMLSelectElement>('#option-culture'),
      value => (draft.culture = value),
    );
    const walls = chips(
      WALLS,
      () => draft.walls ?? state.settings.local[town]?.walls ?? state.settings.options.walls ?? 'auto',
      value => (draft.walls = value),
    );
    // Its quarters, streets, history: the town's own panel, beside the map.
    const every = make('button', 'simple-quiet simple-wide', 'Everything about this town');
    every.dataset.run = '';
    every.onclick = () => {
      const key = town;
      choose('buildings');
      actions.showInspector(key);
    };
    // The town inspector owns these edits: its fields take them and its button runs them, as one undo step.
    const rebuild = primary('Rebuild this town', () => {
      const key = town,
        edits = draft;
      if (!townNow() || state.busy) return;
      actions.showInspector(key);
      for (const [name, value] of Object.entries(edits)) enter(`#local-${name}`, String(value));
      draft = {};
      if (Object.keys(edits).length) press('#build-town');
      else press('#reroll-town');
    });
    details.append(people.box, section('Culture', cultures.select), section('Walls', walls.box), rebuild, every);
    side.append(
      list,
      create,
      details,
      advanced('Counts, roads, districts, name origin', () => state.chain.selectFamily('settlements')),
    );
    let shown: unknown;
    return [
      () => {
        const places = state.world?.settlements ?? [];
        if (!townNow()) town = places[0]?.key ?? '';
        if (draftOf !== town) {
          draftOf = town;
          draft = {};
        }
        if (shown !== state.world) {
          shown = state.world;
          list.replaceChildren(
            ...[...places]
              .sort((a, b) => b.population - a.population)
              .map(place => {
                const button = make('button'),
                  name = make('span'),
                  count = make('small');
                name.dataset.l10nKeep = count.dataset.l10nKeep = '';
                name.textContent = settlementDisplayName(state.world!, place.key, state.settings) || say('Main settlement');
                count.textContent = place.population.toLocaleString(numberLocale());
                button.dataset.town = place.key;
                button.append(name, count);
                button.onclick = () => {
                  town = place.key;
                  state.client.viewer.setView({ ...state.client.viewer.getView(), cx: place.center.x, cy: place.center.y, scale: (0.3 * query('#map')!.clientHeight) / place.radius });
                  sync();
                };
                return button;
              }),
          );
        }
        list.querySelectorAll<HTMLElement>('[data-town]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.town === town)));
        list.hidden = details.hidden = !places.length;
        create.hidden = !!places.length;
        cultures.sync(draft.culture ?? townNow()?.culture);
        setText(rebuild, Object.keys(draft).length ? 'Rebuild with these settings' : 'Draw this town again');
      },
      people.sync,
      walls.sync,
    ];
  }

  function stylePanel(): (() => void)[] {
    const cards = make('div', 'simple-styles');
    for (const [id, label, image] of STYLE_CARDS) {
      const button = make('button'),
        picture = make('img');
      picture.src = image;
      picture.alt = '';
      button.dataset.style = id;
      button.append(picture, make('span', '', label));
      button.onclick = () => {
        enter('#map-style', id);
        sync();
      };
      cards.append(button);
    }
    const all = mirror(
      () => query<HTMLSelectElement>('#map-style'),
      value => enter('#map-style', value),
    );
    const season = chips(
      [
        ['4', 'Spring'],
        ['7', 'Summer'],
        ['10', 'Autumn'],
        ['1', 'Winter'],
      ],
      () => query('#scene-controls [data-season][aria-pressed="true"]')?.dataset.season,
      value => press(`#scene-controls [data-season="${value}"]`),
    );
    const light = chips(
      [
        ['day', 'Day'],
        ['night', 'Night'],
      ],
      () => (query('#scene-night')?.getAttribute('aria-pressed') === 'true' ? 'night' : 'day'),
      value => press(`#scene-${value}`),
    );
    const month = slider(
      'Month',
      0,
      11,
      () => Number(query<HTMLInputElement>('#scene-season')?.value ?? 1),
      value => {
        const source = query<HTMLInputElement>('#scene-season');
        if (!source) return;
        source.value = String(value);
        source.dispatchEvent(new Event('input', { bubbles: true }));
      },
      monthName,
    );
    season.box.classList.add('four');
    light.box.classList.add('two');
    const toggles = [toggle('Names', '[id$="parameter-appearance-composition-text-visible"]'), toggle('Roads', '[id$="parameter-appearance-composition-networks-roads-visible"]'), toggle('Houses', '[id$="parameter-appearance-composition-buildings-visible"]')];
    side.append(
      cards,
      section('All styles', all.select),
      section('Season', season.box, month.box),
      section('Light', light.box),
      section('Show', ...toggles.map(entry => entry.box)),
      advanced('Colours, brushes, contours, detail', () => press('#map-advanced-open')),
    );
    return [
      () => {
        all.sync();
        cards.querySelectorAll<HTMLElement>('[data-style]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.style === query<HTMLSelectElement>('#map-style')?.value)));
      },
      season.sync,
      month.sync,
      light.sync,
      ...toggles.map(entry => entry.sync),
    ];
  }

  // ---- brush bar
  function buildBar(): void {
    const { bar: kind, label } = current();
    bar.replaceChildren();
    bar.hidden = !kind;
    syncBar = () => {};
    if (!kind) return;
    const name = make('strong', '', kind === 'place' ? 'New town' : label);
    bar.append(name);
    const field = (id: string) => query<HTMLInputElement>(`#zone-layer-tool [data-zone-field="${id}"]`);
    const zoneSlider = (title: string, id: string, text: (value: number) => string) => {
      const source = field(id)!;
      return slider(
        title,
        Number(source.min),
        Number(source.max),
        () => Number(source.value),
        value => enter(`#zone-layer-tool [data-zone-field="${id}"]`, String(value)),
        text,
      );
    };
    if (kind === 'relief' || kind === 'land') {
      const parts = [zoneSlider('Size', 'radius', value => formatDistance(value * 2, getDistanceUnit()))];
      if (kind === 'relief')
        parts.push(
          zoneSlider('Strength', 'amount', value => `${value} m`),
          zoneSlider('Hard edge', 'hardness', value => `${value} %`),
        );
      bar.append(...parts.map(part => part.box));
      syncBar = () => parts.forEach(part => part.sync());
    } else if (kind === 'place') {
      const people = slider(
        'Inhabitants',
        0,
        100,
        () => positionOf(population),
        value => {
          population = populationAt(value);
          placer.redraw();
        },
        () => population.toLocaleString(numberLocale()),
      );
      const cultures = mirror(
        () => query<HTMLSelectElement>('#option-culture'),
        value => (culture = value),
      );
      const status = make('span', 'simple-status'),
        build = make('button', 'simple-gold', 'Build');
      build.id = 'simple-build';
      build.onclick = placer.build;
      bar.append(people.box, cultures.select, status, build);
      syncBar = () => {
        people.sync();
        cultures.sync(culture || undefined);
        const issue = placer.issue();
        setText(status, issue ? ISSUES[issue] : placer.ready() ? 'Ready to build' : 'Click on the map');
        status.dataset.state = issue ? 'refused' : '';
        build.disabled = !placer.ready() || state.busy;
      };
    } else {
      const apply = action('Apply', '#town-positions-apply', 'simple-gold');
      const cancel = make('button', 'simple-quiet', 'Cancel');
      cancel.onclick = () => choose('hand');
      bar.append(apply, cancel);
    }
    syncBar();
  }

  /** A hand-drawn relief is not in the map's code: said before the first stroke, and for as long as it holds. */
  function syncCode(): void {
    const broken = mapNotInCode(state.settings, state.world, state.mods),
      asked = tool !== 'hand' && LAND.some(entry => entry?.id === tool && entry.id !== 'river');
    code.hidden = !state.world || (!broken && !asked);
    code.dataset.state = broken ? 'broken' : 'whole';
    setText(code, broken ? 'Edited by hand: the code no longer gives this map back. Save the map to keep or share it.' : 'From the first stroke, the code will no longer give this map back.');
  }

  // ---- render
  function goTo(next: Step): void {
    if (next !== step) choose('hand');
    step = next;
    state.chain.selectFamily(next === 'terrain' ? 'region' : next === 'towns' ? 'cities' : 'map');
    render(true);
  }
  function render(panel = false): void {
    for (const button of stepButtons) button.setAttribute('aria-pressed', String(button.dataset.step === step));
    rail.replaceChildren(
      ...TOOLS[step].map(entry => {
        if (!entry) return make('hr');
        const button = make('button'),
          key = make('kbd');
        button.innerHTML = simpleIcon(entry.icon);
        key.textContent = entry.key.toUpperCase();
        key.dataset.l10nKeep = '';
        button.dataset.tool = entry.id;
        button.title = `${say(entry.label)} (${entry.key.toUpperCase()})`;
        button.setAttribute('aria-pressed', String(entry.id === tool));
        button.append(key, make('span', '', entry.label));
        button.onclick = () => choose(entry.id);
        return button;
      }),
    );
    buildBar();
    document.body.classList.toggle('simple-edit', !on && (editing || tool === 'place'));
    document.body.classList.toggle('simple-rail-open', !on && editing);
    // The brush settings are in the bar: the editor panel gives way to the map.
    document.body.classList.toggle('simple-brush', !on && tool !== 'hand' && !current().dock);
    if (panel && step !== 'edit') {
      if (dock.parentElement === side) dockHome.after(dock);
      side.replaceChildren(make('h2', '', step === 'terrain' ? 'Terrain' : step === 'towns' ? 'Towns' : 'Style'));
      const refreshers = step === 'terrain' ? terrainPanel() : step === 'towns' ? townsPanel() : stylePanel();
      syncSide = () => refreshers.forEach(refresh => refresh());
    }
    placeDock();
    sync();
  }
  function sync(): void {
    if (!on && !editing && tool === 'hand') return;
    if (on) {
      syncSide();
      // Mounted after this interface when the page starts with it.
      loan.take(query('#world-bar'), camera);
    }
    if (regional.element.isConnected) regional.sync();
    syncBar();
    syncCode();
    setText(note, current().hint ?? '');
    if (!on) {
      // The rail stands beside the map, whatever the heights of the bars above and below it.
      const map = query('.map-area')!.getBoundingClientRect();
      root.style.setProperty('--map-top', `${map.top}px`);
      root.style.setProperty('--map-bottom', `${innerHeight - map.bottom}px`);
      root.style.setProperty('--map-left', `${map.left}px`);
      root.style.setProperty('--map-width', `${map.width}px`);
      return;
    }
    for (const [button, source] of [
      [undo, '#history-undo'],
      [redo, '#history-redo'],
    ] as const)
      button.disabled = !!query<HTMLButtonElement>(source)?.disabled;
    root.querySelectorAll<HTMLButtonElement>('[data-run]').forEach(button => (button.disabled = state.busy));
    const three = !!state.world && isTilted(state.client.viewer.getView());
    flat.setAttribute('aria-pressed', String(!three));
    tilted.setAttribute('aria-pressed', String(three));
    // Modelled trees from the first tilt where the machine carries them; the switch beside 3D keeps the user's choice.
    if (three && !state.busy && state.settings.appearance?.city?.trees3d === undefined && machineDecision().tier === 'capable' && worldTreesAvailable(state.world!, state.settings)) showModelledTrees(state, actions, true);
    trees.hidden = !three || !worldTreesAvailable(state.world!, state.settings);
    trees.setAttribute('aria-pressed', String(modelledTrees(state)));
    roofs.textContent = translate(INSIDE.roofs);
    roofs.title = translate(INSIDE.roofsHelp);
    roofs.setAttribute('aria-pressed', String(!!liveRoofsOf(state)?.on));
    // Road and wall edits wait to be validated: the button says so in the page's own words.
    const done = query<HTMLButtonElement>('#edit-done')!;
    finish.disabled = done.disabled;
    finish.textContent = done.textContent;
    if (languages.options.length === 0) languages.innerHTML = query('#language-select')!.innerHTML;
    languages.value = query<HTMLSelectElement>('#language-select')!.value;
  }
  let queued = false;
  /** One refresh after the page's own controls have taken the change. */
  const later = (): void => {
    if ((!on && !editing && tool === 'hand') || queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      sync();
    });
  };

  // ---- page events
  for (const name of ['updateWorld', 'setBusy', 'syncControls', 'syncDisplayWidgets'] as const) {
    const run = actions[name] as (...args: unknown[]) => unknown;
    (actions as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
      const result = run(...args);
      later();
      return result;
    };
  }
  window.addEventListener('v2-recipe-change', later);
  state.client.viewer.onCamera(later);
  window.addEventListener('v2-edit-mode', event => {
    if (choosing || (!on && tool === 'hand')) return;
    const token = (event as CustomEvent<string>).detail;
    // Tilting keeps the brushes and the town outline; a run, Escape or another tool ends the tool.
    if (token === '3d' || (current().dock && (token === 'paths' || token.startsWith('network:')))) return later();
    if (token === 'busy' && (shoreStrokeApplying() || (on && tool === 'areas'))) return later();
    // The selected building or area stays in hand while its change is computed.
    if (on && current().dock && stickySelection(token, !!query<HTMLInputElement>('#inspect-mode')?.checked)) return later();
    placer.stop();
    if (tool !== 'hand' && (!on || ['navigate', 'busy', 'family'].includes(token))) {
      // In the full interface any other tool ends this one; the brush itself does not hear its neighbours of the Editor.
      if (!on && token === 'paths') press('#zone-layer-tool [data-zone-mode][aria-pressed="true"]');
      tool = 'hand';
      render();
    }
  });
  query('#map')!.addEventListener('click', event => {
    if (!on || !state.world || state.busy || step !== 'towns' || (tool !== 'remove' && tool !== 'hand')) return;
    const box = query('#map')!.getBoundingClientRect(),
      point = state.client.groundAt(event.clientX - box.left, event.clientY - box.top, box.width, box.height),
      hit = point && nearestSettlement(state.world, point);
    if (!hit) return;
    town = hit.key;
    sync();
    if (tool === 'remove') void removeSettlement(state, actions, hit.key);
  });
  window.addEventListener('keydown', event => {
    if ((!on && !editing && tool === 'hand') || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (document.querySelector('dialog[open]') || (event.target as Element | null)?.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable]')) return;
    if (event.key === 'Enter' && placer.ready()) return placer.build();
    const chosen = TOOLS[step].find(entry => entry?.key === event.key.toLowerCase());
    if (!chosen || event.shiftKey) return;
    event.preventDefault();
    choose(chosen.id);
  });
  const enterSimple = make('button', '', 'Simple interface');
  enterSimple.id = 'simple-enter';
  onLanguageChange(() => {
    root.querySelectorAll('[data-l10n-keep]').forEach(element => written.has(element) && setText(element, written.get(element)!));
    root.querySelectorAll<HTMLElement>('[data-simple-title]').forEach(element => setTitle(element, element.dataset.simpleTitle!));
    setText(enterSimple, 'Simple interface');
    setText(enterBeta, 'New interface');
    if (languages.options.length) languages.innerHTML = '';
    render(true);
  });

  // ---- the switch between both interfaces
  window.addEventListener(INTERFACE_EVENT, event => {
    const next = (event as CustomEvent<string>).detail;
    show(next === 'simple');
    if (next === 'beta') openEditor(false);
  });
  function show(next: boolean): void {
    next &&= !compact.matches;
    if (on === next) return;
    if (tool !== 'hand') choose('hand');
    on = next;
    step = on ? 'terrain' : 'edit';
    editing = false;
    document.body.classList.toggle('simple-ui', on);
    if (!on) loan.giveBack();
    if (!on && state.chain.family() === 'map') openEditor(true);
    render(true);
    window.dispatchEvent(new Event('resize'));
  }
  /** The Editor tab of the full interface: the land tools stand on the right of the map while it is open. */
  function openEditor(next: boolean): void {
    next &&= !on && !compact.matches && !document.body.classList.contains('beta-ui');
    if (editing === next) return;
    editing = next;
    render();
    window.dispatchEvent(new Event('resize'));
    sync();
  }
  window.addEventListener('v2-family', event => openEditor((event as CustomEvent<string>).detail === 'map'));
  new ResizeObserver(later).observe(query('.map-area')!);
  // The page's own button places a town as the simple interface does.
  query('#add-settlement')!.onclick = () => {
    if (state.previewBase) return;
    cancelStandalonePlacement();
    choose('place');
  };
  enterSimple.onclick = () => chooseInterface('simple');
  const enterBeta = make('button', '', 'New interface');
  enterBeta.id = 'beta-enter';
  enterBeta.onclick = () => chooseInterface('beta');
  query('.project-actions')!.before(enterSimple, enterBeta);
  const wanted = (): boolean => wantedInterface() === 'simple';
  compact.addEventListener('change', () => {
    show(wanted());
    openEditor(state.chain.family() === 'map');
  });
  show(wanted());
  render(true);
}
