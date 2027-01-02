/**
 * What the short card of each kind of object shows: a few of its settings, taken from the page's own form, and its
 * usual actions. A row writes in the live control of the form, which stays whole under Advanced.
 */
import { massingRoofs } from '../../../../rust/bridge/urbanHouseEdits';
import type { EntityKind } from '../entityPick';
import type { IconId } from '../stageIcons';
import { enter, line, make, setPlain, setText, setTitle, type LineIcon } from './dom';
import { M as INSIDE } from '../interiors/messages';
import type { ToolId } from './slots';

export type CardAction = {
  label: string;
  icon: LineIcon;
  /** The page's own button. */
  press?: string;
  /** That button opens and closes: it is left alone when what it opens is there. */
  opens?: true;
  /** It asks for more in the form: Advanced opens at this part. */
  shows?: string;
  tool?: ToolId;
  /** A group of the settings panel. */
  settings?: ['land' | 'places' | 'town' | 'look', string];
  edit?: true;
  /** A copy of the house follows the pointer. */
  copy?: true;
  workshop?: true;
  /** Said on hover, when the name is not enough. */
  title?: string;
  /** Takes the roof off the house. */
  inside?: true;
  /** Opens the export of a table of squares, framed there. */
  battle?: true;
};
export interface CardRow {
  /** The live control, and what draws it: a list (default), pictures, or a few numbers side by side. */
  from: string;
  as?: 'roofs' | 'patterns' | 'numbers' | 'choices' | 'switch';
  /** Said instead of the caption of the form. */
  label?: string;
}
export interface CardDef {
  icon: IconId;
  rows?: CardRow[];
  actions?: CardAction[];
  /** The button of the form that draws the object again with its settings. */
  apply?: string;
  /** What that replaces. */
  replaces?: string;
}
const field = (path: string): string => `#inspector [data-setting-path="${path}"]`;
// Its outline is pulled on the map as soon as it is selected; the page's outline editor stays under Advanced.
const AREA_ACTIONS: CardAction[] = [
  { label: 'Other houses', icon: 'dice', press: '#inspector .subdivision-reroll-houses' },
  { label: 'Add to selection', icon: 'plus', press: '#inspector #selection-add', shows: '#selection-status' },
  { label: 'Delete', icon: 'trash', press: '#inspector [data-subdivision-delete]' },
];
const area = (icon: IconId, rows: CardRow[]): CardDef => ({ icon, rows, actions: AREA_ACTIONS, apply: '#subdivision-apply', replaces: 'the buildings of this area' });
const DEFENCE: CardDef = {
  icon: 'family-city',
  actions: [
    { label: 'Edit the wall', icon: 'move', edit: true },
    { label: INSIDE.open, title: INSIDE.openHelp, icon: 'door', inside: true },
    { label: 'Fortification settings', icon: 'menu', settings: ['town', ''] },
  ],
};
const WATER: CardDef = { icon: 'family-water', actions: [{ label: 'Paint water', icon: 'brush', tool: 'water' }] };
export const CARDS: Record<EntityKind | 'land', CardDef> = {
  building: {
    icon: 'display-buildings',
    rows: [
      { from: field('role') },
      { from: field('culture') },
      { from: `${field('overrides.roof')}, #inspector #house-roof`, as: 'roofs' },
      { from: `${field('overrides.floors')}, #inspector #house-storeys`, as: 'numbers' },
      { from: '#inspector [data-house-protect]', as: 'switch', label: 'Protect' },
    ],
    actions: [
      { label: 'Edit in workshop', icon: 'move', workshop: true },
      { label: 'Another house', icon: 'dice', press: '#inspector #house-reroll' },
      { label: 'Duplicate', icon: 'copy', copy: true },
      { label: INSIDE.open, title: INSIDE.openHelp, icon: 'door', inside: true },
      { label: 'Building window', icon: 'eye', press: '#building-window-tool', opens: true },
      { label: 'Frame a battle', icon: 'fit', battle: true },
      { label: 'Delete house', icon: 'trash', press: '#inspector [data-house-op="delete"]' },
    ],
    apply: '#house-native-apply, #house-apply',
    replaces: 'this building',
  },
  parcel: { ...area('display-ground', [{ from: field('role') }, { from: field('culture') }, { from: field('enclosure') }]), actions: [{ label: 'Move a lot boundary', icon: 'move', edit: true }, ...AREA_ACTIONS] },
  block: area('display-ground', [{ from: field('culture') }, { from: field('density') }, { from: field('operator') }]),
  quarter: area('family-city', [{ from: field('tissue'), as: 'patterns' }, { from: field('culture') }, { from: field('zone') }, { from: field('density') }]),
  settlement: {
    icon: 'family-settlements',
    rows: [{ from: '#inspector #local-population' }, { from: '#inspector [data-setting-path$="tissue"]', as: 'patterns' }, { from: '#inspector #local-culture' }, { from: '#inspector #local-walls', as: 'choices' }],
    actions: [
      { label: 'New plan for this town', title: 'New streets, lots and houses for this town, drawn by chance. Undo brings this one back.', icon: 'dice', press: '#inspector #reroll-town' },
      { label: 'Move the town', icon: 'move', press: '#move-towns' },
      { label: 'History', icon: 'restore', press: '#inspector .town-timeline-open', shows: '[id^="local-town"]' },
      { label: 'Frame a battle', icon: 'fit', battle: true },
      { label: 'Illustrated battlemaps', icon: 'brush', press: '#battlemaps-open' },
    ],
    apply: '#inspector #build-town',
    replaces: 'streets, lots and buildings of this town',
  },
  wall: DEFENCE,
  gate: DEFENCE,
  tower: DEFENCE,
  moat: DEFENCE,
  fort: DEFENCE,
  road: {
    icon: 'display-roads',
    actions: [
      { label: 'Edit this road', icon: 'move', edit: true },
      { label: 'Road settings', icon: 'menu', settings: ['places', 'row-settle-roads'] },
    ],
  },
  street: {
    icon: 'display-roads',
    actions: [
      { label: 'Edit this street', icon: 'move', edit: true },
      { label: 'Street settings', icon: 'menu', settings: ['town', 'row-city-roads'] },
    ],
  },
  bridge: { icon: 'display-roads', actions: [{ label: 'Streets and roads', icon: 'move', tool: 'road' }] },
  river: {
    icon: 'family-water',
    actions: [
      { label: 'Reroute or delete a river', icon: 'move', edit: true },
      { label: 'River settings', icon: 'menu', settings: ['land', 'relief-theme-water-hydrology'] },
    ],
  },
  lake: WATER,
  sea: WATER,
  harbour: { icon: 'family-water', actions: [{ label: 'Town settings', icon: 'menu', settings: ['town', ''] }] },
  farm: {
    icon: 'display-ground',
    actions: [
      { label: INSIDE.open, title: INSIDE.openHelp, icon: 'door', inside: true },
      { label: 'Paint land use', icon: 'brush', tool: 'land' },
      { label: 'Farms and fields', icon: 'menu', settings: ['places', ''] },
    ],
  },
  isolated: {
    icon: 'display-buildings',
    actions: [
      { label: INSIDE.open, title: INSIDE.openHelp, icon: 'door', inside: true },
      { label: 'Place settings', icon: 'menu', settings: ['places', ''] },
    ],
  },
  land: {
    icon: 'display-ground',
    actions: [
      { label: 'Paint land use', icon: 'brush', tool: 'land' },
      { label: 'Farms and fields', icon: 'menu', settings: ['places', ''] },
    ],
  },
};

/** A building placed by hand, outside the towns. */
export const PLACED: CardDef = {
  icon: 'display-buildings',
  actions: [
    { label: 'Edit in workshop', icon: 'move', workshop: true },
    { label: 'Building window', icon: 'eye', press: '#building-window-tool', opens: true },
  ],
};

const ROOFS: Record<string, string> = {
  gable: '<path fill="#c4663f" d="M3 5h42v12H3z"/><path fill="#a94f30" d="M3 17h42v12H3z"/><path d="M3 17h42"/>',
  hip: '<path fill="#c4663f" d="M3 5h42L33 17H15z"/><path fill="#a94f30" d="M3 29h42L33 17H15z"/><path fill="#b65a38" d="M3 5l12 12L3 29zM45 5L33 17l12 12z"/>',
  flat: '<path fill="#cfc4a8" d="M3 5h42v24H3z"/><path fill="#ddd3ba" d="M8 10h32v14H8z"/>',
  shed: '<path fill="#b9583a" d="M3 5h42v24H3z"/><path d="M12 5v24M21 5v24M30 5v24M39 5v24"/>',
};
function roofPicture(shape: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 48 34');
  svg.setAttribute('class', 'bt-roof');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ROOFS[shape];
  return svg;
}
type Live = HTMLInputElement | HTMLSelectElement;
/** The caption the form gives this control, in the page's language. */
function captionOf(source: Live): string {
  const own =
    source.closest('.parameter-field')?.querySelector('.parameter-caption') ??
    (source.id ? document.querySelector(`label[for="${CSS.escape(source.id)}"]`) : null) ??
    source.closest('label')?.querySelector('span') ??
    source.closest('label') ??
    (source.previousElementSibling?.matches('label') ? source.previousElementSibling : null);
  return own?.textContent?.replace(/\s+/g, ' ').trim() || source.getAttribute('aria-label') || '';
}
/** The caption of a row, as the form says it. */
export function rowCaption(row: CardRow): string {
  const source = document.querySelector<Live>(row.from);
  return source ? captionOf(source) : '';
}
const picture = (value: string, name: string, ...art: Node[]): HTMLButtonElement => {
  const item = make('button', 'bt-pic'),
    text = make('span');
  item.dataset.value = value;
  setPlain(text, name);
  item.append(...art, text);
  return item;
};

/** Draws `row` from its live control; nothing when the form has none. `changed` runs after each write. */
export function cardRow(row: CardRow, changed: () => void): HTMLElement | undefined {
  const source = document.querySelector<Live>(row.from);
  if (!source) return;
  const element = make('div', 'bt-row'),
    name = make('span', 'bt-row-name'),
    write = (value: string): void => {
      enter(source, value);
      changed();
    };
  if (source.dataset.settingPath) element.dataset.cardSetting = source.dataset.settingPath;
  if (row.label) setText(name, row.label);
  else setPlain(name, captionOf(source));
  element.append(name);
  const pressed = (box: HTMLElement, value: string): void => Array.from(box.querySelectorAll<HTMLElement>('[data-value]')).forEach(item => item.setAttribute('aria-pressed', String(item.dataset.value === value)));
  const list = (): HTMLSelectElement => {
    const select = make('select');
    select.innerHTML = source.innerHTML;
    select.value = source.value;
    select.disabled = source.disabled;
    select.setAttribute('aria-label', name.textContent!);
    select.onchange = () => write(select.value);
    return select;
  };
  if (row.as === 'patterns') {
    const own = source.closest('.parameter-field, div')?.parentElement?.querySelector('.city-pattern-choices');
    if (!own) return ((row.as = undefined), cardRow({ from: row.from }, changed));
    const box = make('div', 'bt-pics');
    for (const button of Array.from(own.querySelectorAll<HTMLButtonElement>('[data-city-pattern]'))) {
      const art = button.querySelector('svg, img, i')?.cloneNode(true),
        item = picture(button.dataset.cityPattern!, button.textContent?.trim() || button.title, ...(art ? [art] : []));
      item.onclick = () => {
        button.click();
        pressed(box, button.dataset.cityPattern!);
        changed();
      };
      box.append(item);
    }
    pressed(box, source.dataset.resolvedValue ?? source.value);
    element.classList.add('bt-row-wide');
    element.append(box);
  } else if (row.as === 'roofs' && source instanceof HTMLSelectElement) {
    const box = make('div', 'bt-pics'),
      seen = new Set<string>(),
      more = list();
    for (const option of Array.from(source.options)) {
      const shape = massingRoofs[option.value] ?? option.value;
      if (!ROOFS[shape] || seen.has(shape)) continue;
      seen.add(shape);
      const item = picture(option.value, option.textContent?.trim() ?? '', roofPicture(shape));
      item.onclick = () => {
        more.value = option.value;
        write(option.value);
        pressed(box, option.value);
      };
      box.append(item);
    }
    pressed(box, source.value);
    more.addEventListener('change', () => pressed(box, more.value));
    element.classList.add('bt-row-roofs');
    const both = make('div', 'bt-stack');
    both.append(box, more);
    element.append(both);
  } else if (row.as === 'numbers' || (row.as === 'choices' && source instanceof HTMLSelectElement)) {
    const box = make('div', 'bt-segments'),
      entries = source instanceof HTMLSelectElement ? Array.from(source.options).map(option => [option.value, option.textContent?.trim() ?? ''] as const) : ['1', '2', '3', '4', '5'].map(value => [value, value] as const);
    for (const [value, text] of entries) {
      const item = make('button');
      item.dataset.value = value;
      setPlain(item, text);
      item.onclick = () => {
        write(value);
        pressed(box, value);
      };
      box.append(item);
    }
    pressed(box, source.value);
    element.append(box);
  } else if (row.as === 'switch' && source instanceof HTMLInputElement) {
    const toggle = make('button', 'bt-switch');
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', String(source.checked));
    toggle.setAttribute('aria-label', name.textContent!);
    toggle.onclick = () => source.click();
    const note = make('small', '', 'Stays as it is when the town is redrawn');
    const both = make('div', 'bt-line-up');
    both.append(toggle, note);
    element.append(both);
  } else if (source instanceof HTMLSelectElement) element.append(list());
  else {
    const slider = source.closest('.parameter-field')?.querySelector<HTMLInputElement>('.parameter-slider'),
      input = make('input');
    input.type = 'number';
    for (const key of ['min', 'max', 'step'] as const) input[key] = source[key];
    input.value = source.value;
    input.setAttribute('aria-label', name.textContent!);
    const both = make('div', 'bt-number');
    if (slider) {
      const range = make('input');
      range.type = 'range';
      for (const key of ['min', 'max', 'step', 'value'] as const) range[key] = slider[key];
      range.setAttribute('aria-label', name.textContent!);
      range.oninput = () => (input.value = range.value);
      range.onchange = () => write(range.value);
      input.addEventListener('change', () => (range.value = input.value));
      both.append(range);
    }
    input.onchange = () => input.checkValidity() && write(input.value);
    both.append(input);
    element.append(both);
  }
  return element;
}
export function cardAction(action: CardAction, run: (action: CardAction) => void): HTMLButtonElement | undefined {
  const source = action.press ? document.querySelector<HTMLButtonElement>(action.press) : undefined;
  if (action.press && !source && !action.shows) return;
  const item = make('button', 'bt-action');
  item.append(line(action.icon), make('span', '', action.label));
  if (action.title) setTitle(item, action.title);
  item.disabled = !!source?.disabled;
  item.onclick = () => run(action);
  return item;
}
