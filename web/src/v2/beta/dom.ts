/** Elements, texts and pictures of the new interface. Texts are English keys, written again when the language changes. */
import { onLanguageChange } from '../i18n';
import { say } from '../simple/messages';
import { iconUrl, type IconId } from '../stageIcons';

export const query = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
export const press = (selector: string): void => query<HTMLButtonElement>(selector)?.click();
/** Gives a control of the page a value, as if it had been typed or chosen there. */
export function enter(field: HTMLInputElement | HTMLSelectElement | null, value: string): void {
  if (!field) return;
  if (field instanceof HTMLInputElement && field.type === 'checkbox') {
    if (field.checked !== (value === 'true')) field.click();
    return;
  }
  field.value = value;
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

const fill = (key: string, values?: Record<string, string | number>): string => say(key).replace(/\{(\w+)\}/g, (whole, name: string) => String(values?.[name] ?? whole));
/** `key` in the page's language, with its `{values}`. */
export const words = fill;
const written = new WeakMap<Element, { text?: [string, Record<string, string | number>?]; title?: string }>();
function write(element: Element, shown: string): void {
  const only = element.firstChild;
  // Through the one text node: replacing children makes the page's `:has()` rules look at everything again.
  if (only instanceof Text && element.childNodes.length === 1) {
    if (only.data !== shown) only.data = shown;
  } else element.textContent = shown;
}
export function setText(element: HTMLElement, key: string, values?: Record<string, string | number>): void {
  written.set(element, { ...written.get(element), text: [key, values] });
  element.dataset.bt = '';
  element.dataset.l10nKeep = '';
  write(element, key ? fill(key, values) : '');
}
export function setTitle(element: HTMLElement, key: string): void {
  written.set(element, { ...written.get(element), title: key });
  element.dataset.bt = '';
  element.title = say(key);
  element.setAttribute('aria-label', element.title);
}
/** A text that is already a name, a number or in the page's language. */
export function setPlain(element: HTMLElement, text: string): void {
  written.delete(element);
  element.dataset.l10nKeep = '';
  write(element, text);
}
onLanguageChange(() => {
  for (const element of Array.from(document.querySelectorAll<HTMLElement>('[data-bt]'))) {
    const { text, title } = written.get(element) ?? {};
    if (text) write(element, text[0] ? fill(...text) : '');
    if (title) setTitle(element, title);
  }
});

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) setText(element, text);
  if (element instanceof HTMLButtonElement) element.type = 'button';
  return element;
}
export function button(text: string, run: () => void, className = '', ...before: Node[]): HTMLButtonElement {
  const element = make('button', className);
  element.append(...before);
  if (text) element.append(make('span', '', text));
  element.onclick = run;
  return element;
}
export function square(icon: LineIcon, title: string, run: () => void): HTMLButtonElement {
  const element = button('', run, 'bt-sq', line(icon));
  setTitle(element, title);
  return element;
}

const LINES = {
  cursor: 'M5 3l14 8-6 2-3 6z',
  hand: 'M8 12V6a1.5 1.5 0 0 1 3 0v5V4.5a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v6V9a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7c-3 0-4.5-1.200-6-3.5L4 13.5a1.5 1.5 0 0 1 2.5-1.5L8 14z',
  undo: 'M9 6L4 11l5 5M4 11h10a6 6 0 0 1 0 9',
  redo: 'M15 6l5 5-5 5M20 11H10a6 6 0 0 0 0 9',
  find: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L21 21',
  close: 'M6 6l12 12M18 6L6 18',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  check: 'M4 12l5 6L20 6',
  warn: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  dice: 'M4 4h16v16H4zM8.5 8.5h.01M15.5 15.5h.01M12 12h.01M15.5 8.5h.01M8.5 15.5h.01',
  rough: 'M2 18l3-7 3 4 3-9 3 8 3-5 5 9z',
  smooth: 'M2 17c4 0 5-8 10-8s6 8 10 8',
  level: 'M2 18h20M5 18l3-7h8l3 7',
  raise: 'M2 20l7-11 4 6 3-4 6 9zM12 6V2M10 4l2-2 2 2',
  lower: 'M2 8c5 0 5 11 10 11S17 8 22 8M12 3v9M10 10l2 2 2-2',
  restore: 'M4 12a8 8 0 1 0 3-6M4 4v5h5M12 8v5l3 2',
  brush: 'M20 4L10 14M9 13c-4 0-3 5-7 6 4 3 10 1 10-3z',
  export: 'M12 15V3M8 7l4-4 4 4M4 14v7h16v-7',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  menu: 'M4 7h16M4 12h16M4 17h16',
  camera: 'M3 8h4l2-3h6l2 3h4v11H3zM12 17a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z',
  pin: 'M9 3h6l-1 7 4 4H6l4-4zM12 14v7',
  copy: 'M8 8h12v12H8zM16 8V4H4v12h4',
  measure: 'M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2',
  move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
  door: 'M6 21V4h12v17M3 21h18M14.500 12.500h.01',
  eye: 'M2 12c5-8 15-8 20 0-5 8-15 8-20 0zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  'eye-off': 'M2 12c5-8 15-8 20 0-5 8-15 8-20 0zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 20L20 4',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  layers: 'M12 3l9 5-9 5-9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5',
  pencil: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  left: 'M15 6l-6 6 6 6',
  folder: 'M3 19V5h6l2 3h10v11z',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  book: 'M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  grid: 'M4 4h16v16H4zM4 9.300h16M4 14.700h16M9.300 4v16M14.700 4v16',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .800-1 1.700M12 17h.01',
} as const;
export type LineIcon = keyof typeof LINES;
export const isLine = (icon: string): icon is LineIcon => Object.hasOwn(LINES, icon);
const NS = 'http://www.w3.org/2000/svg';
export function line(icon: LineIcon): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg'),
    path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'bt-line');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', LINES[icon]);
  svg.append(path);
  return svg;
}
export function painted(icon: IconId): HTMLImageElement {
  const image = make('img', 'bt-art');
  image.src = iconUrl(icon) ?? '';
  image.alt = '';
  return image;
}
/** The compass rose of the title and of the scale. */
export function rose(): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 60 60');
  svg.setAttribute('class', 'bt-rose');
  svg.setAttribute('aria-hidden', 'true');
  const needle = (turn: number): string => `<g transform="rotate(${turn} 30 30)"><path class="light" d="M30 2l5 23-5 5z"/><path class="dark" d="M30 2l-5 23 5 5z"/></g>`,
    ray = (turn: number): string => `<path class="light" transform="rotate(${turn} 30 30)" d="M30 12l3.5 14.5L30 30l-3.5-3.5z"/>`;
  svg.innerHTML = `<circle cx="30" cy="30" r="19"/><circle cx="30" cy="30" r="16"/>${[45, 135, 225, 315].map(ray).join('')}${[0, 90, 180, 270].map(needle).join('')}`;
  return svg;
}
/** A heading drawn as the entry of a map legend: the title, then a double line. */
export const legend = (text: string): HTMLHeadingElement => make('h3', 'bt-legend', text);
