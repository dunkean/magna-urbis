/**
 * The tool bar at the bottom of the map: ten tools, each with a tray of pictures and sliders. Every tool drives the
 * page's own one (brushes, networks, walls, names, town placement); its longer panel opens beside the map.
 */
import type { PageActions, PageState } from '../page/contract';
import type { IconId } from '../stageIcons';
import { CULTURE_LABELS } from '../../gen/options';
import { formatDistance, getDistanceUnit } from '../units';
import { numberLocale, translate } from '../i18n';
import { ADDED_SETTLEMENT_POPULATION } from '../settlementAdd';
import { placeSettlement } from '../page/settlementAdd';
import { stickySelection } from '../editingTools';
import { landShapes } from '../landShapes';
import { shoreStrokeApplying } from '../page/reshore';
import { mountTownPlacer, type PlacementIssue } from '../simple/townPlacer';
import { button, enter, legend, line, make, painted, press, query, setPlain, setText, setTitle, square, type LineIcon } from './dom';
import type { Loan } from './loan';
import { fillTray, onSlotsChange, type ToolId } from './slots';
import type { SettingsPanel } from './settings';

interface ToolDef {
  id: ToolId;
  label: string;
  icon: IconId | LineIcon;
  key: string;
}
const TOOLS: ToolDef[] = [
  { id: 'select', label: 'Select', icon: 'cursor', key: 'v' },
  { id: 'ground', label: 'Ground', icon: 'family-relief', key: 't' },
  { id: 'water', label: 'Water', icon: 'family-water', key: 'w' },
  { id: 'land', label: 'Land use', icon: 'display-ground', key: 'f' },
  { id: 'town', label: 'Town', icon: 'family-settlements', key: 'n' },
  { id: 'road', label: 'Road', icon: 'display-roads', key: 'r' },
  { id: 'wall', label: 'Wall', icon: 'family-city', key: 'g' },
  { id: 'building', label: 'Building', icon: 'display-buildings', key: 'b' },
  { id: 'name', label: 'Name', icon: 'display-labels', key: 'l' },
  { id: 'more', label: 'More', icon: 'more', key: '' },
];
const LINE_ICONS = new Set<string>(['cursor', 'more']);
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
const POPULATION_TOP = 50000;
const populationAt = (position: number): number => {
  const raw = ADDED_SETTLEMENT_POPULATION.min * (POPULATION_TOP / ADDED_SETTLEMENT_POPULATION.min) ** (position / 100),
    unit = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
  return Math.max(ADDED_SETTLEMENT_POPULATION.min, Math.round(raw / unit) * unit);
};
const positionOf = (population: number): number => (100 * Math.log(Math.max(1, population / ADDED_SETTLEMENT_POPULATION.min))) / Math.log(POPULATION_TOP / ADDED_SETTLEMENT_POPULATION.min);

/** The tools whose panel says everything: it stands beside the map and there is no tray. */
const SIDED: Partial<Record<ToolId, { title: string; start: string }>> = { road: { title: 'Streets and roads', start: '[data-network-quick="roads"]' }, wall: { title: 'Walls', start: '[data-wall-tool]' }, name: { title: 'Names', start: '#labels-open' } };

export interface Tools {
  dock: HTMLElement;
  /** The longer panel of the tool in use, beside the map. */
  side: HTMLElement;
  current(): ToolId | 'new';
  choose(id: ToolId | 'new'): void;
  sync(): void;
  start(): void;
  stop(): void;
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
    sideTitle = make('h2'),
    help = square('help', 'How it works', () => side.classList.toggle('bt-help-open'));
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
  side.hidden = tray.hidden = true;
  dock.append(tray, bar);
  let current: ToolId | 'new' = 'select',
    /** The open tray may be folded to leave the map: the tool stays in hand. */
    choosing = false,
    refresh: (() => void)[] = [],
    leaveTray = (): void => {},
    population = 800,
    culture = '';

  const buttons = TOOLS.map(tool => {
    const item = make('button', 'bt-tool'),
      key = make('kbd');
    item.dataset.betaTool = tool.id;
    setPlain(key, tool.key.toUpperCase());
    item.append(LINE_ICONS.has(tool.icon) ? line(tool.icon as LineIcon) : painted(tool.icon as IconId), make('span', '', tool.label), key);
    setTitle(item, tool.label);
    item.onclick = () => choose(current === tool.id && tool.id !== 'select' ? 'select' : tool.id);
    bar.append(item);
    return item;
  });

  const placer = mountTownPlacer({
    map: query('#map')!,
    canvas: state.canvas,
    groundAt: (sx, sy) => state.client.groundAt(sx, sy, query('#map')!.clientWidth, query('#map')!.clientHeight),
    projection: () => state.client.viewer.projection(),
    getWorld: () => state.world,
    busy: () => state.busy,
    population: () => population,
    build(point) {
      const connect = !!state.world?.settlements?.length && state.settings.runtime?.backend !== 'typescript' && state.settings.region?.roads !== null;
      const known = new Set(state.world?.settlements?.map(place => place.key));
      void placeSettlement(state, actions, { population, culture: culture || state.settings.options.culture, name: '', connect }, point)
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
    landShapes(state, actions).stop();
    choosing = true;
    try {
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
  const advanced = (note: string, ...content: Node[]): HTMLElement => {
    const box = make('div', 'bt-advanced'),
      title = row('bt-advanced-head', make('h3', '', 'Advanced'));
    if (note) title.append(make('small', '', note));
    box.append(title, row('bt-chips', ...content));
    return box;
  };
  const go = (label: string, run: () => void, ...pictures: Node[]): HTMLButtonElement => button(label, run, '', ...pictures);
  /** Opens a control of the page that lives in a panel lent only while it is used. */
  const page = (label: string, selector: string, icon?: IconId): HTMLButtonElement => {
    const item = go(label, () => press(selector), ...(icon ? [painted(icon)] : []));
    refresh.push(() => (item.disabled = !!query<HTMLButtonElement>(selector)?.disabled));
    return item;
  };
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
  }
  /** A tool that has no tray ends with its panel; the others get their tray back. */
  function closeSide(): void {
    choose(SIDED[current as ToolId] ? 'select' : current);
  }
  const noWorld = (): HTMLElement => make('p', 'bt-note', 'Draw a map first.');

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
        item.setAttribute('aria-pressed', String(source.getAttribute('aria-checked') === 'true' || source.getAttribute('aria-pressed') === 'true'));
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
      if (from && from.innerHTML !== shown) select.innerHTML = shown = from.innerHTML;
      const wanted = read();
      if (wanted && !select.querySelector(`option[value="${CSS.escape(wanted)}"]`)) select.add(new Option(translate(CULTURE_LABELS.find(([id]) => id === wanted)?.[1] ?? wanted), wanted), 0);
      select.value = wanted;
    });
    return box;
  }

  const TRAYS: Record<ToolId | 'new', () => Node[]> = {
    select: () => [],
    new: () => {
      const people = query<HTMLInputElement>('[data-demographic-field="population"] input'),
        width = query<HTMLInputElement>('#terrain-width-slider');
      const main = row(
        'bt-new',
        block(
          'Biome',
          pictured('[data-climate]', '.landscape-art', source => source.dataset.climate!),
        ),
        block(
          'Relief',
          pictured('.relief-strip [data-relief]', '.landscape-art', source => source.dataset.relief!),
        ),
        block(
          'Coast',
          pictured('.terrain-coast-compass button', '.coast-art', source => source.id),
        ),
        block(
          'Size and people',
          ...(width
            ? [
                slider(
                  'Map width',
                  0,
                  100,
                  () => scaled(width),
                  value => enter(width, String(unscaled(width, value))),
                  () => query('#terrain-width-slider')!.getAttribute('aria-valuetext') || formatDistance(Number(width.value), getDistanceUnit()),
                ),
              ]
            : []),
          cultures(
            () => state.settings.options.culture,
            value => enter(query<HTMLSelectElement>('#option-culture'), value),
          ),
        ),
      );
      void people;
      const draw = button('Draw the map', () => void actions.runFullGeneration(), 'bt-main-button bt-draw'),
        random = square('dice', 'Another land', () => {
          press('#random-seed');
          void actions.runFullGeneration();
        });
      refresh.push(() => (draw.disabled = random.disabled = state.busy));
      const more = advanced(
        '',
        ...(['land', 'places', 'town'] as const).map(id => go({ land: 'Land', places: 'Places', town: 'Town' }[id], () => settings.open(id, ''), painted(({ land: 'family-relief', places: 'family-settlements', town: 'family-city' } as const)[id]))),
        page('Open a map', '#import-open'),
        page('Open a code', '#city-code-import'),
        page('Import a real place', '#osm-open'),
        go('Azgaar map', () => press(AZGAAR)),
        go('Heightmap', () => (press('#source-heightmap'), settings.open('land', '')), painted('source-heightmap')),
      );
      more.append(row('bt-run', random, draw));
      return [main, more];
    },
    ground: () => [
      block(
        'Ground',
        choices(
          RELIEF.filter(([value]) => zone('relief')?.querySelector(`option[value="${value}"]`)).map(([value, label, icon]) => [value, label, line(icon)] as const),
          () => zone('relief')?.value,
          value => brush('relief', value),
        ),
      ),
      row(
        'bt-sliders',
        zoneSlider('Radius', 'radius', value => formatDistance(Math.round(value), getDistanceUnit())),
        zoneSlider('Amount', 'amount', value => `${Math.round(value)} m`),
        zoneSlider('Edge', 'hardness', value => `${Math.round(value)} %`),
      ),
      advanced(
        'Water, farms and towns keep their ground. Rivers are not rerouted.',
        page('Paint the map', '#relief-modify-open', 'family-relief'),
        page('Trace coastline', '#terrain-coast-trace', 'family-water'),
        go('Import a heightmap', () => (press('#source-heightmap'), settings.open('land', '')), painted('source-heightmap')),
        go('Diagnostic layers', layers, painted('display-layers')),
        go('All land settings', () => settings.open('land')),
      ),
    ],
    water: () => [
      block(
        'Water',
        choices(
          WATER.map(([value, label, colour]) => [value, label, swatch(colour, value)] as const),
          () => zone('water')?.value,
          value => brush('water', value),
        ),
      ),
      row(
        'bt-sliders',
        zoneSlider('Radius', 'radius', value => formatDistance(Math.round(value), getDistanceUnit())),
      ),
      advanced(
        'Shores and rivers are computed when you release.',
        go('River from a source', () => openSide('Rivers', () => press('[data-network-tool="riverDraw"]')), painted('family-water')),
        go('Reroute or delete a river', () => openSide('Rivers', () => press('#rivers-open')), painted('family-water')),
        go('River settings', () => settings.open('land', 'relief-theme-water-hydrology')),
      ),
    ],
    land: () => [
      block(
        'Land use',
        choices(
          LAND.filter(([value]) => zone('land')?.querySelector(`option[value="${value}"]`)).map(([value, label, colour]) => [value, label, swatch(colour, value)] as const),
          () => zone('land')?.value,
          value => brush('land', value),
        ),
      ),
      row(
        'bt-sliders',
        zoneSlider('Radius', 'radius', value => formatDistance(Math.round(value), getDistanceUnit())),
      ),
      advanced(
        'Water, farms and towns are left out.',
        go('Diagnostic layers', layers, painted('display-layers')),
        go('Farms and fields', () => settings.open('places', '')),
      ),
    ],
    town: () => {
      const status = make('span', 'bt-status'),
        build = button('Build', placer.build, 'bt-main-button');
      refresh.push(() => {
        const issue = placer.issue();
        setText(status, issue ? ISSUES[issue] : placer.ready() ? 'Ready to build' : 'Click on the map');
        status.dataset.state = issue ? 'refused' : '';
        build.disabled = !placer.ready() || state.busy;
      });
      return [
        block(
          'New town',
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
            status,
            build,
          ),
        ),
        advanced(
          '',
          go('Places', () => openSide('Places', () => {}, query('#places-panel')), painted('family-settlements')),
          go('Edit positions', () => ((side.hidden = true), press('#move-towns')), line('move')),
          page('Apply positions', '#town-positions-apply'),
          page('Build targeted cities', '#towns-only'),
          go('Place settings', () => settings.open('places')),
          go('Town settings', () => settings.open('town')),
        ),
      ];
    },
    road: () => {
      const shortcuts = make('div', 'bt-borrowed');
      loan.take(query('.v2-network-shortcuts'), shortcuts);
      return [
        block('', shortcuts, make('p', 'bt-note', 'Click a street or a road to edit it. Finish computes the towns it crosses once.')),
        advanced(
          '',
          go('Regional entries', () => settings.open('places', '')),
          go('Road settings', () => settings.open('places', 'row-settle-roads')),
          go('Street settings', () => settings.open('town', 'row-city-roads')),
        ),
      ];
    },
    wall: () => [
      block('', make('p', 'bt-note', 'Click a town wall to edit it: its line, its gates, its posterns.')),
      advanced(
        '',
        go('Fortification settings', () => settings.open('town', '')),
      ),
    ],
    building: () => {
      const search = make('div', 'bt-borrowed');
      loan.take(query('#building-place-search'), search);
      return [
        block('Buildings', search),
        advanced(
          'Click a building on the map to open its card.',
          go('Building window', () => press('#building-window-tool'), painted('display-3d')),
          go('House settings', () => settings.open('town', 'row-city-houses')),
        ),
      ];
    },
    name: () => [
      block('', make('p', 'bt-note', 'Click a name on the map to edit it.')),
      advanced(
        '',
        go('Drop a pin', () => press('#pin-tool'), line('pin')),
        page('Pins', '#pins-open'),
        go('Origin and culture of names', () => settings.open('places', '')),
        go('Label styles', () => settings.open('look', 'render-theme-text')),
        go('Map title', () => settings.open('look', 'render-theme-map-naming')),
      ),
    ],
    more: () => [
      block(
        'More tools',
        row(
          'bt-chips',
          go('Measure', () => press('#measure-tool'), line('measure')),
          go('Drop a pin', () => press('#pin-tool'), line('pin')),
          go('Building window', () => press('#building-window-tool'), painted('display-3d')),
          go('Diagnostic layers', layers, painted('display-layers')),
          page('Crop map', '#extent-open'),
          page('Battlemaps', '#battlemaps-open'),
          go('Import a real place', () => press('#osm-open')),
          go('Azgaar map', () => press(AZGAAR)),
          page('JSON recipe', '#expert-open'),
          go('Lock the view', () => press('#view-lock2d')),
          go('Settings and engines', () => press('#hardware-open'), painted('settings-gear')),
        ),
      ),
    ],
  };
  const AZGAAR = '#city-code-open';
  const layers = (): void => openSide('Diagnostic layers', () => press('[data-editor-open="zones"]'));
  /** The width slider of the page counts metres over a wide range: equal steps of ours multiply the width. */
  const scaled = (input: HTMLInputElement): number => (100 * Math.log(Number(input.value) / Number(input.min))) / Math.log(Number(input.max) / Number(input.min));
  const unscaled = (input: HTMLInputElement, at: number): number => {
    const raw = Number(input.min) * (Number(input.max) / Number(input.min)) ** (at / 100),
      unit = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
    return Math.round(raw / unit) * unit;
  };

  function leave(): void {
    placer.stop();
    leaveTray();
    leaveTray = () => {};
    side.hidden = true;
    side.classList.remove('bt-help-open', 'bt-is-blocked');
    // What is lent goes back before the panes are emptied.
    for (const node of [query('#editor-dock'), query('.v2-network-shortcuts'), query('#building-place-search'), query('#places-panel'), query('.v2-road-session')]) if (node) loan.giveBack(node);
    sideTop.replaceChildren();
    sideFoot.replaceChildren();
    for (const id of ['#pin-tool', '#measure-tool']) if (query(id)?.getAttribute('aria-pressed') === 'true') press(id);
    if (current !== 'select') edit('navigate');
  }
  function draw(): void {
    refresh = [];
    const content = !state.world && current !== 'new' && current !== 'select' && current !== 'more' ? [noWorld()] : TRAYS[current]();
    const sided = !!state.world && !!SIDED[current as ToolId];
    tray.replaceChildren(...(sided ? [] : content));
    if (sided) {
      sideTop.replaceChildren(...content.filter(node => !(node as HTMLElement).matches('.bt-advanced')));
      // The full instructions of the page's panel.
      if (current === 'road') sideTop.firstElementChild?.append(help);
      sideFoot.replaceChildren(...content.filter(node => (node as HTMLElement).matches('.bt-advanced')));
    }
    if (current !== 'new' && state.world) {
      const extra = make('div', 'bt-tray-parts');
      leaveTray = fillTray(extra, current);
      if (extra.childElementCount) (sided ? sideTop : tray).insertBefore(extra, sided ? null : tray.querySelector(':scope > .bt-advanced'));
    }
    tray.hidden = !tray.childElementCount;
    tray.dataset.tray = current;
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
    if (id === 'road') {
      const session = make('div', 'bt-session');
      sideFoot.prepend(session);
      loan.take(query('.v2-road-session'), session);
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
  function choose(id: ToolId | 'new'): void {
    if (state.busy && id !== 'select' && id !== 'new') return;
    choosing = true;
    try {
      if (id !== current) closeCard();
      leave();
      current = id;
      draw();
      if (state.world) {
        if (id === 'ground') brush('relief', zone('relief')?.value || 'raise');
        else if (id === 'water') brush('water', zone('water')?.value || 'land');
        else if (id === 'land') brush('land', zone('land')?.value || 'forest');
        else if (id === 'town') (edit('placement'), placer.start());
        else if (id === 'building') press('[data-editor-open="city"]');
        else openSided(id as ToolId, true);
      }
    } finally {
      choosing = false;
    }
    sync();
  }
  /** Clicking an object opens its card: the selection is on whenever no other tool holds the map. */
  function select(): void {
    // A place being moved, a land shape in hand or the question of a new building's road keep the map.
    if (state.pendingSettlement || landShapes(state, actions).active() || query('[data-building-road-question]')) return;
    if ((current !== 'select' && current !== 'building') || !state.world || state.busy || query<HTMLInputElement>('#inspect-mode')?.checked || query('#select-tool')?.hasAttribute('disabled')) return;
    for (const id of ['#pin-tool', '#measure-tool', '#move-towns', '#building-window-tool']) if (query(id)?.getAttribute('aria-pressed') === 'true') return;
    choosing = true;
    try {
      press('#select-tool');
    } finally {
      choosing = false;
    }
  }
  function sync(): void {
    if (!active()) return;
    document.body.dataset.betaUse = current;
    buttons.forEach(item => item.setAttribute('aria-pressed', String(item.dataset.betaTool === current)));
    for (const run of refresh) run();
    const now = SIDED[current as ToolId];
    if (now && side.classList.contains('bt-is-blocked') && query<HTMLButtonElement>(now.start)?.disabled === false) return choose(current);
    const done = query<HTMLButtonElement>('#edit-done');
    // A road session has its own button, beside Cancel.
    finish.hidden = !done || done.hidden || current === 'road';
    finish.disabled = !!done?.disabled;
    if (done) setPlain(finish.firstElementChild as HTMLElement, done.textContent ?? '');
    select();
  }
  window.addEventListener('v2-edit-mode', event => {
    if (!active() || choosing) return;
    const token = (event as CustomEvent<string>).detail;
    if (token === '3d' || (token === 'busy' && shoreStrokeApplying()) || token === 'family') return;
    if ((current === 'road' || current === 'water' || current === 'name' || current === 'wall') && (token === 'paths' || token.startsWith('network:') || token === 'walls' || token === 'labels')) return;
    if ((current === 'building' || current === 'select') && stickySelection(token, true)) return;
    if (current === 'select' || current === 'building') {
      const started = token.startsWith('network:river') || token === 'network:addRiver' ? 'water' : token.startsWith('network:') ? 'road' : token === 'walls' ? 'wall' : token === 'labels' ? 'name' : undefined;
      // After the editor has drawn its panel.
      if (started) queueMicrotask(() => (current === 'select' || current === 'building') && adopt(started));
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
    if (document.querySelector('dialog[open]') || (event.target as Element | null)?.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea, [contenteditable]')) return;
    if (event.key === 'Enter' && placer.ready()) return placer.build();
    const tool = TOOLS.find(entry => entry.key && entry.key === event.key.toLowerCase());
    if (!tool) return;
    event.preventDefault();
    choose(tool.id);
  });
  onSlotsChange(() => active() && draw());

  return {
    dock,
    side,
    current: () => current,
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
