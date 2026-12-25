/** The session book: the notes in order, to find, filter, put in order and print. */
import type { MapPin } from '../../contracts';
import { hasSecret, isSealed, sharedPin } from '../../gameNotes';
import { button, line, make, setPlain, setText, setTitle, square, words } from '../dom';
import { goTo, type Desk } from './desk';
import { sealOf, sealSvg } from './seal';

export type BookFilter = 'all' | 'secret' | 'shared';
/** What is printed: every note, or only what may be shared. */
export type BookVersion = 'all' | 'shared';
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** The numbers (from 0) of the notes that hold these words. */
export function findNotes(pins: readonly MapPin[], wanted: string, filter: BookFilter = 'all'): number[] {
  const words = plain(wanted.trim());
  return pins.flatMap((pin, i) => {
    const own = !!pin.hidden || isSealed(pin);
    if ((filter === 'secret' && !own) || (filter === 'shared' && own)) return [];
    return !words || plain([pin.text, pin.note, pin.secret].filter(Boolean).join('\n')).includes(words) ? [i] : [];
  });
}
/** The note `from` put before the place `to` (the length: at the end). */
export function reordered<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list],
    [item] = out.splice(from, 1);
  out.splice(to > from ? to - 1 : to, 0, item);
  return out;
}

const escape = (text: string): string => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const paragraphs = (text: string): string =>
  text
    .split(/\n{2,}/)
    .map(part => `<p>${escape(part).replace(/\n/g, '<br>')}</p>`)
    .join('');
/** The printed page. A book without the private notes is made of what may be shared, never of the whole with parts hidden. */
export function bookPage(pins: readonly MapPin[], version: BookVersion, { title, heading, secret, unnamed, lang }: { title: string; heading: string; secret: string; unnamed: string; lang: string }): string {
  const notes = pins.flatMap((pin, i) => {
    const shown = version === 'shared' ? sharedPin(pin) : pin;
    if (!shown) return [];
    const sealed = version === 'all' && isSealed(shown),
      known = [shown.note, !sealed && hasSecret(shown) ? shown.secret : undefined].filter((text): text is string => !!text);
    return [`<article><h2><b>${i + 1}</b>${escape(shown.text || unnamed)}</h2>${known.map(paragraphs).join('')}${sealed ? `<aside><h3>${escape(secret)}</h3>${paragraphs(shown.secret!)}</aside>` : ''}</article>`];
  });
  return `<!doctype html><html lang="${escape(lang)}"><head><meta charset="utf-8"><title>${escape(title)}</title><style>
@page{margin:18mm}body{font:11.500pt/1.45 Georgia,serif;color:#2a2622;margin:0}h1{font-weight:400;font-size:24pt;margin:0}header{border-bottom:3px double #76583a;padding-bottom:3mm;margin-bottom:7mm}header p{margin:1mm 0 0;color:#5b5144}
article{break-inside:avoid;margin:0 0 6mm}h2{font-weight:400;font-size:14.500pt;margin:0 0 1mm;display:flex;gap:3mm;align-items:baseline}h2 b{font-size:10pt;border:1px solid #2a2622;border-radius:50%;min-width:5.500mm;line-height:5.500mm;text-align:center}p{margin:0 0 1.500mm;white-space:normal}
aside{border-inline-start:3px solid #a3322f;padding-inline-start:4mm;margin-top:2mm}h3{font-size:9pt;letter-spacing:.08em;text-transform:uppercase;color:#a3322f;margin:0}
</style></head><body dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><header><h1>${escape(title)}</h1><p>${escape(heading)}</p></header>${notes.join('')}</body></html>`;
}

export interface Book {
  element: HTMLElement;
  toggle(open?: boolean): void;
  sync(): void;
}
export function mountBook(desk: Desk, open: (index: number) => void, place: () => void): Book {
  const element = make('aside', 'bt-pane bt-book'),
    field = make('input'),
    list = make('ol'),
    empty = make('p', 'bt-note'),
    filters = make('div', 'bt-segments');
  element.hidden = true;
  element.id = 'beta-book';
  field.type = 'search';
  let filter: BookFilter = 'all',
    built = '';
  for (const [value, label] of [
    ['all', 'All notes'],
    ['secret', 'Secret'],
    ['shared', 'Shared'],
  ] as const) {
    const item = button(label, () => {
      filter = value;
      sync();
    });
    item.dataset.value = value;
    filters.append(item);
  }
  const head = make('header');
  head.append(
    make('h2', '', 'Session book'),
    square('close', 'Close', () => toggle(false)),
  );
  const look = make('label', 'bt-n-find');
  look.append(line('find'), field);
  const foot = make('footer');
  foot.append(
    button('Drop a note', place, 'bt-main-button', line('pin')),
    make('span', '', 'Print the book'),
    button('All notes', () => print('all'), 'bt-quiet'),
    button('Without private notes', () => print('shared'), 'bt-quiet'),
  );
  element.append(head, look, filters, list, empty, foot);
  field.oninput = () => sync();
  element.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    toggle(false);
  });

  function move(from: number, to: number): void {
    if (from === to || from + 1 === to) return;
    desk.showing.selected = undefined;
    desk.change(words('Order of the notes'), settings => (settings.pins = reordered(settings.pins ?? [], from, to)));
  }
  let dragged = -1;
  function row(pin: MapPin, index: number): HTMLElement {
    const item = make('li'),
      go = make('button'),
      text = make('span'),
      name = make('b'),
      line = make('small');
    item.draggable = true;
    setPlain(name, pin.text || words('Note'));
    setPlain(line, (pin.note || (isSealed(pin) ? pin.secret : '') || '').split('\n')[0]);
    text.append(name, line);
    go.append(sealSvg(sealOf(pin), String(index + 1)), text);
    setTitle(go, 'Go there. Drag, or Alt and an arrow, to change the order');
    go.onclick = () => {
      goTo(desk, index);
      open(index);
    };
    go.onkeydown = event => {
      const to = !event.altKey ? undefined : event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 2 : undefined;
      if (to === undefined || to < 0 || to > desk.pins().length) return;
      event.preventDefault();
      move(index, to);
      list.querySelectorAll('button')[to > index ? index + 1 : index - 1]?.focus();
    };
    item.ondragstart = event => {
      dragged = index;
      event.dataTransfer?.setData('text/plain', name.textContent ?? '');
    };
    item.ondragover = event => {
      if (dragged < 0) return;
      event.preventDefault();
      const box = item.getBoundingClientRect();
      item.dataset.drop = event.clientY > box.top + box.height / 2 ? 'after' : 'before';
    };
    item.ondragleave = () => delete item.dataset.drop;
    item.ondrop = event => {
      event.preventDefault();
      const to = item.dataset.drop === 'after' ? index + 1 : index,
        from = dragged;
      dragged = -1;
      delete item.dataset.drop;
      if (from >= 0) move(from, to);
    };
    item.ondragend = () => (dragged = -1);
    item.append(go);
    return item;
  }
  function print(version: BookVersion): void {
    const frame = make('iframe'),
      map = document.querySelector('#beta-menu-open')?.textContent?.trim() || words('This map');
    frame.className = 'bt-n-print';
    frame.srcdoc = bookPage(desk.pins(), version, { title: map, heading: words('Session book'), secret: words('Secret'), unnamed: words('Note'), lang: document.documentElement.lang || 'en' });
    frame.onload = () => {
      const page = frame.contentWindow!;
      page.onafterprint = () => frame.remove();
      page.focus();
      page.print();
    };
    document.body.append(frame);
  }
  function sync(): void {
    if (element.hidden) return;
    const pins = desk.pins(),
      found = findNotes(pins, field.value, filter),
      key = JSON.stringify([found, pins]);
    field.placeholder = words('Find a note');
    field.setAttribute('aria-label', field.placeholder);
    for (const item of Array.from(filters.children)) item.setAttribute('aria-pressed', String((item as HTMLElement).dataset.value === filter));
    empty.hidden = found.length > 0;
    setText(empty, pins.length ? 'No note here.' : 'No note yet. Press M over the map, or right-click it.');
    if (key === built) return;
    built = key;
    list.replaceChildren(...found.map(index => row(pins[index], index)));
  }
  function toggle(next = element.hidden): void {
    element.hidden = !next;
    built = '';
    sync();
  }
  return { element, toggle, sync };
}
