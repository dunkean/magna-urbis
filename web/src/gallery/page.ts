/** The gallery: a bar that stays, a row of five buildings for every culture, and one canvas under them. */
import { LANGUAGES, getLanguage, numberLocale, onLanguageChange, setLanguage } from '../v2/i18n';
import { line, rose } from '../v2/beta/dom';
import { DETAILS, VIEWS, WEARS, readAddress, roofModeOf, writeAddress, type Detail, type GalleryState, type View } from './address';
import { Builder, isMade, type Failed, type Wanted } from './client';
import { el } from './element';
import { LargeView, type LargeHost } from './large';
import { GALLERY_TEXT, housesNote, houseTypeName, translate } from './messages';
import { openedHouse, Plans } from './opened';
import { openedBounds, ORBITS, rowBox } from './orbit';
import { Picker } from './picker';
import type { Made } from './protocol';
import { ReviewTools } from './reviewBar';
import { builds, buildingTypes, functionOfType, rolesIn, typeShowing, CULTURE_ROWS, FAMILIES, familySlug, shownRows, type CultureRow, type Family, type TypeChoice } from './rows';
import { freshBase, seedsOf } from './seeds';
import { LARGE, Stage, type Placed } from './stage';
import { roleLabel } from '../render/cityRoles';
import { equivalent, functionKindName, functionName, isPlace } from '../v2/buildingFunctions';

/** Canvas above and under the window, so that scrolling has pictures to show before the next frame (CSS px). */
const MARGIN = 420;
/** Rows are made this far ahead, and this far behind (CSS px). */
const AHEAD = 700,
  BEHIND = 260;
/** Drawing in one frame (ms): at least one picture, whatever it takes. */
const DRAW_MS = 7;

interface RowView {
  row: CultureRow;
  root: HTMLElement;
  note: HTMLElement;
  strip?: HTMLElement;
  cells: HTMLButtonElement[];
  seeds: string[];
  top: number;
  height: number;
  /** What its cells say now, and the buildings they say it of. */
  said?: string;
  captioned?: readonly (Made | Failed | undefined)[];
  /** Says whether its houses are documented. */
  judged?: HTMLElement;
}

export class GalleryPage {
  state: GalleryState;
  private readonly types = buildingTypes();
  private readonly bar = el('header', 'g-bar');
  private readonly main = el('main', 'g-main');
  private readonly canvas = el('canvas', 'g-canvas');
  private readonly status = el('p', 'g-status');
  private readonly chips = el('nav', 'g-chips');
  private readonly heads = new Map<Family, HTMLElement>();
  private readonly stage: Stage;
  private readonly builder: Builder;
  private readonly plans: Plans;
  private large?: LargeView;
  private tools?: ReviewTools;
  /** Seeds drawn again for one building of a row. */
  private readonly own = new Map<string, string>();
  /** The building chosen in a row among those its culture has for the same use. */
  private readonly picked = new Map<string, string>();
  /** The page was opened on its rows: closing the large view goes back to them in the history too. */
  private pushed = false;
  private rows: RowView[] = [];
  private cell = { left: 0, top: 0, width: 0, height: 0, step: 0 };
  private anchor = -1;
  private asked = 0;
  private stale = true;
  private shownFamily?: Family;
  private readonly started = performance.now();
  /** When the first row was whole on the screen (ms after the script started). */
  firstRow?: number;

  constructor(
    private readonly root: HTMLElement,
    worker: Worker,
  ) {
    this.state = this.read();
    this.canvas.setAttribute('aria-hidden', 'true');
    this.status.setAttribute('role', 'status');
    root.replaceChildren(this.bar, this.status, this.main);
    this.stage = new Stage(this.canvas, () => this.refresh());
    this.builder = new Builder(worker, () => this.request());
    this.plans = new Plans(() => this.request());
    worker.onerror = event => {
      this.builder.broken = event.message || 'worker';
      this.request();
    };
    this.write();
    onLanguageChange(() => this.write());
    addEventListener('scroll', () => this.request(), { passive: true });
    addEventListener('popstate', () => {
      const next = this.read(),
        rest = (state: GalleryState): string => writeAddress({ ...state, open: undefined, role: undefined });
      const only = rest(next) === rest(this.state);
      this.state = next;
      this.pushed = false;
      if (only) this.sync();
      else this.write();
    });
    document.addEventListener('keydown', event => this.key(event));
    new ResizeObserver(() => this.measure()).observe(this.main);
    addEventListener('resize', () => this.measure());
  }

  private read = (): GalleryState => readAddress(location.search, new Set(this.types.map(({ type }) => type)), typeShowing, new Set(CULTURE_ROWS.map(row => row.culture)));
  private address = (): string => location.pathname + writeAddress(this.state, location.search) + location.hash;
  /** Changes the state, its address and what depends on it. */
  private change(patch: Partial<GalleryState>, rows = true): void {
    Object.assign(this.state, patch);
    history.replaceState(null, '', this.address());
    if (rows) this.fill();
    else {
      if (patch.view) this.large?.look(this.state);
      this.refresh();
    }
  }

  // ---------------------------------------------------------------- the bar
  private write(): void {
    document.title = translate(GALLERY_TEXT.title);
    document.querySelector('meta[name="description"]')?.setAttribute('content', translate(GALLERY_TEXT.description));
    // Over the map in the desktop app (buildingGallery.ts), its window closes it.
    const inside = window.parent !== window,
      brand = el(inside ? 'span' : 'a', 'g-brand'),
      names = el('span', 'g-names');
    if (brand instanceof HTMLAnchorElement) {
      brand.href = './';
      brand.title = translate(GALLERY_TEXT.home);
      brand.append(line('right'));
    }
    names.append(el('strong', '', 'Magna Urbis'), el('span', '', translate(GALLERY_TEXT.buildings)));
    brand.append(rose(), names);
    const type = new Picker(
      this.types.map(one => ({ value: one.type, label: this.labelOf(one), group: one.group === 'housing' ? translate('Housing') : functionKindName(one.group, getLanguage()), also: [...new Set(one.roles.flatMap(role => [roleLabel(role), roleLabel(role, 'en'), role]))] })),
      this.state.type,
      { label: translate(GALLERY_TEXT.type), search: translate(GALLERY_TEXT.searchTypes), none: translate(GALLERY_TEXT.noType) },
      type => this.change({ type, role: undefined }),
    );
    const search = el('input', 'g-search');
    search.type = 'search';
    search.value = this.state.query;
    search.placeholder = translate(GALLERY_TEXT.searchCultures);
    search.setAttribute('aria-label', search.placeholder);
    search.oninput = () => this.change({ query: search.value });
    const more = el('button', 'g-more');
    more.append(line('more'));
    more.title = translate(GALLERY_TEXT.settings);
    more.setAttribute('aria-label', more.title);
    more.setAttribute('aria-expanded', 'false');
    more.onclick = () => more.setAttribute('aria-expanded', String(this.bar.classList.toggle('g-open')));
    const settings = el('div', 'g-settings');
    settings.append(
      this.choice<Detail>(
        GALLERY_TEXT.detail,
        DETAILS.map(detail => [detail, GALLERY_TEXT.details[detail]]),
        this.state.detail,
        detail => this.change({ detail }, false),
      ),
      this.wear(),
      this.choice<View>(
        GALLERY_TEXT.view,
        VIEWS.map(view => [view, GALLERY_TEXT.views[view]]),
        this.state.view,
        view => this.change({ view }, false),
      ),
    );
    const fresh = el('button', 'g-button');
    fresh.append(line('dice'), el('span', '', translate(GALLERY_TEXT.newSeeds)));
    fresh.onclick = () => this.change({ seeds: freshBase() });
    const hide = el('label', 'g-check'),
      box = el('input');
    box.type = 'checkbox';
    box.checked = this.state.hide;
    box.onchange = () => this.change({ hide: box.checked });
    hide.append(box, el('span', '', translate(GALLERY_TEXT.hide)));
    const language = el('select', 'g-language');
    language.id = 'language-select';
    language.setAttribute('aria-label', translate('Language'));
    language.append(...LANGUAGES.map(({ code, name }) => new Option(name, code)));
    language.value = getLanguage();
    language.onchange = () => setLanguage(language.value as (typeof LANGUAGES)[number]['code']);
    settings.append(fresh);
    const first = el('div', 'g-line'),
      second = el('div', 'g-second'),
      tail = el('div', 'g-tail');
    first.append(brand, type.root, search, more, settings);
    this.tools = this.state.review ? new ReviewTools() : undefined;
    tail.append(...(this.tools ? [this.tools.root] : []), hide, language);
    second.append(this.chips, tail);
    this.chips.setAttribute('aria-label', translate(GALLERY_TEXT.families));
    this.bar.replaceChildren(first, second);
    this.bar.classList.remove('g-open');
    this.large?.dispose();
    this.large = undefined;
    this.fill();
  }
  private wear(): HTMLElement {
    const label = el('label', 'g-wear'),
      select = el('select', 'g-language');
    select.append(...WEARS.map(wear => new Option(translate(GALLERY_TEXT.wears[wear]), wear)));
    select.value = this.state.wear;
    select.onchange = () => this.change({ wear: select.value as (typeof WEARS)[number] }, false);
    label.append(el('span', '', translate(GALLERY_TEXT.wear)), select);
    return label;
  }
  private choice<T extends string>(name: string, options: readonly (readonly [T, string])[], value: T, chosen: (value: T) => void): HTMLElement {
    const group = el('div', 'g-choice');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', translate(name));
    for (const [id, text] of options) {
      const button = el('button', '', translate(text));
      button.setAttribute('aria-pressed', String(id === value));
      button.onclick = () => {
        for (const other of Array.from(group.children)) other.setAttribute('aria-pressed', String(other === button));
        chosen(id);
      };
      group.append(button);
    }
    return group;
  }

  // ---------------------------------------------------------------- the rows
  private fill(): void {
    const { type, query, hide, seeds } = this.state,
      list = shownRows(type, query, hide, row => translate(row.label)),
      draws = seedsOf(seeds);
    this.heads.clear();
    this.rows = [];
    const sections: HTMLElement[] = [];
    for (const family of FAMILIES) {
      const members = list.filter(row => row.family === family);
      if (!members.length) continue;
      const section = el('section'),
        head = el('h2', 'g-family', translate(family));
      head.id = familySlug(family);
      this.heads.set(family, head);
      section.append(head, ...members.map(row => this.rowOf(row, draws)));
      sections.push(section);
    }
    this.main.replaceChildren(this.canvas, ...(sections.length ? sections : [el('p', 'g-none', translate(GALLERY_TEXT.noCulture))]));
    this.chips.replaceChildren(
      ...[...this.heads].map(([family, head]) => {
        const chip = el('button', '', translate(family));
        chip.dataset.family = familySlug(family);
        chip.onclick = () => scrollTo({ top: head.getBoundingClientRect().top + scrollY - this.bar.offsetHeight - 6 });
        return chip;
      }),
    );
    this.shownFamily = undefined;
    this.measure();
    this.sync();
  }
  private ownKey = (culture: string, i: number): string => [culture, this.state.type, this.state.seeds, i].join('|');
  private rowOf(row: CultureRow, draws: string[]): RowView['root'] {
    const seeds = draws.map((seed, i) => this.own.get(this.ownKey(row.culture, i)) ?? seed);
    const root = el('article', 'g-row'),
      head = el('div', 'g-head'),
      name = el('h3', '', translate(row.label)),
      note = el('p', 'g-note'),
      role = this.role(row.culture),
      view: RowView = { row, root, note, cells: [], seeds, top: 0, height: 0 };
    root.dataset.culture = row.culture;
    head.append(name);
    // What its people call it, where that is not the name of the type.
    const named = functionOfType(this.state.type) ? rolesIn(row.culture, this.state.type) : [];
    if (named.length) head.append(this.localNames(row.culture, role, named));
    if (!builds(row.culture, this.state.type)) head.append(el('p', 'g-foreign', translate(GALLERY_TEXT.missing)));
    head.append(note);
    root.append(head);
    const strip = (view.strip = el('div', 'g-strip'));
    seeds.forEach((seed, i) => {
      const cell = el('button', 'g-cell');
      cell.dataset.seed = seed;
      cell.setAttribute('aria-label', `${translate(row.label)}, ${i + 1}`);
      cell.onclick = () => this.open(row.culture, view.seeds[i]);
      view.cells.push(cell);
      const slot = el('div', 'g-slot');
      slot.append(cell);
      if (this.tools) slot.append(this.tools.flag({ culture: row.culture, type: role, seed }));
      strip.append(slot);
    });
    strip.addEventListener('scroll', () => this.refresh(), { passive: true });
    root.append(strip);
    if (this.tools) head.append(this.tools.flag({ culture: row.culture, type: role }));
    this.rows.push(view);
    return root;
  }
  /** What its people call the building, and the others they have for the same use. */
  private localNames(culture: string, shown: string, roles: readonly string[]): HTMLElement {
    const names = el('p', 'g-local');
    names.append(el('span', '', roleLabel(shown, undefined, culture)));
    for (const role of roles) {
      if (role === shown) continue;
      const other = el('button', 'g-other', roleLabel(role, undefined, culture));
      other.onclick = () => this.choose(culture, role);
      names.append(other);
    }
    return names;
  }
  /** Another building of the same use in one row. */
  private choose(culture: string, role: string): void {
    this.picked.set(`${culture}|${this.state.type}`, role);
    const at = this.rows.findIndex(view => view.row.culture === culture),
      before = this.rows[at];
    this.rowOf(before.row, seedsOf(this.state.seeds));
    const after = (this.rows[at] = this.rows.pop()!);
    before.root.replaceWith(after.root);
    this.measure();
    after.root.querySelector<HTMLElement>('.g-other')?.focus({ preventScroll: true });
  }
  /** Reads the places of the rows once: nothing else in the page asks for its layout. */
  private measure(): void {
    const origin = this.main.getBoundingClientRect(),
      sample = this.rows.find(view => view.cells.length);
    for (const view of this.rows) {
      const box = view.root.getBoundingClientRect();
      view.top = box.top - origin.top;
      view.height = box.height;
    }
    if (sample) {
      const a = sample.cells[0].getBoundingClientRect(),
        b = sample.cells[1].getBoundingClientRect();
      this.cell = { left: a.left - origin.left + sample.strip!.scrollLeft, top: a.top - origin.top - sample.top, width: a.width, height: a.height, step: b.left - a.left };
    }
    this.anchor = -1;
    this.refresh();
  }

  // ---------------------------------------------------------------- the pictures
  private refresh(): void {
    this.stale = true;
    this.request();
  }
  private request(): void {
    this.asked ||= requestAnimationFrame(() => {
      this.asked = 0;
      this.frame();
    });
  }
  /** What a culture shows: the building chosen in its row, its own for the one of the address, or its usual one. */
  private role(culture: string): string {
    const { type, role } = this.state,
      asked = role && equivalent(role, culture);
    return this.picked.get(`${culture}|${type}`) ?? (asked && !isPlace(asked) ? asked : rolesIn(culture, type)[0]);
  }
  private wanted = (view: RowView): Wanted[] => view.seeds.map(seed => ({ culture: view.row.culture, role: this.role(view.row.culture), seed, detail: roofModeOf(this.state.detail), wear: this.state.wear, ...(this.state.view === 'open' ? { inside: true } : {}) }));
  private frame(): void {
    if (this.stage.lost) return;
    this.say();
    if (this.large?.isOpen) {
      if (this.large.frame(this.state)) this.request();
      if (this.stage.has(LARGE)) this.opened();
      return;
    }
    const ratio = Math.min(2, devicePixelRatio || 1),
      bar = this.bar.offsetHeight,
      top = scrollY - this.main.offsetTop + bar,
      height = innerHeight - bar,
      whole = this.main.clientHeight;
    this.follow(top);
    // The canvas moves with the page and is drawn again, in the same frame, when the window comes near its edge.
    const tall = Math.min(whole, innerHeight + 2 * MARGIN);
    if (this.anchor < 0 || top < this.anchor + (this.anchor > 0 ? 40 : 0) || top + height > this.anchor + tall - (this.anchor + tall < whole ? 40 : 0)) {
      this.anchor = Math.round(Math.max(0, Math.min(whole - tall, top - MARGIN)));
      this.canvas.style.top = `${this.anchor}px`;
      this.stale = true;
    }
    const width = Math.round(this.main.clientWidth * ratio),
      pixels = Math.round(tall * ratio);
    if (this.canvas.width !== width || this.canvas.height !== pixels) {
      this.canvas.width = width;
      this.canvas.height = pixels;
      this.canvas.style.height = `${pixels / ratio}px`;
      this.stale = true;
    }
    const middle = top + height / 2,
      near = this.rows.filter(view => view.cells.length && view.top + view.height > top - BEHIND && view.top < top + height + AHEAD),
      far = (view: RowView): number => (view.top < top + height && view.top + view.height > top ? view.top - top - 1e6 : Math.abs(view.top - middle)),
      order = near.sort((a, b) => far(a) - far(b));
    this.builder.want(order.flatMap(this.wanted));
    const pending = this.draw(order, ratio);
    if (this.stale) this.compose(ratio, top, height);
    if (pending) this.request();
    if (this.waiting && this.builder.ready) {
      const first = order[0] && this.wanted(order[0]).filter(one => this.builder.get(one)).length;
      if (this.firstRow !== undefined || first === undefined) this.opened();
      else window.galleryStart.drawn(first, order[0].cells.length);
    }
  }
  /** The loading bar is there (start.ts) until the first row, or the building of the address, is on the screen. */
  private waiting = true;
  private opened(): void {
    if (this.waiting) window.galleryStart.done();
    this.waiting = false;
  }
  /** Draws what is ready and not drawn yet, nearest first. True while another frame can do more without waiting for the worker. */
  private draw(order: readonly RowView[], ratio: number): boolean {
    const until = performance.now() + DRAW_MS,
      detail = roofModeOf(this.state.detail),
      width = Math.round(this.cell.width * ratio),
      height = Math.round(this.cell.height * ratio);
    if (!width || !height) return false;
    const ready = this.stage.ready(detail, 0) || this.stage.work(detail, 0);
    let more = !ready || !this.stage.final(detail);
    for (const view of order) {
      const wanted = this.wanted(view),
        results = wanted.map(one => this.builder.get(one));
      if (results.some(result => !result) && !this.builder.isSlow(wanted[0])) continue;
      this.caption(view, results);
      const made = results.filter(isMade);
      if (!made.length) continue;
      // Without their roofs the buildings of a row are framed together, once their plans are all there.
      const plans = this.state.view === 'open' ? results.map(one => (isMade(one) ? this.plans.of(one) : null)) : undefined;
      if (plans?.includes(undefined)) continue;
      const box = rowBox(made.map(one => (plans?.[results.indexOf(one)] ? openedBounds(one.facts.plan) : one.bounds)));
      for (const [i, one] of results.entries()) {
        if (!isMade(one)) continue;
        const key = this.pictureKey(view, i, box, width, height);
        if (this.stage.has(key)) {
          if (view.cells[i].dataset.picture !== key) this.stale = true;
          view.cells[i].dataset.picture = key;
          continue;
        }
        const plan = plans?.[i],
          trees = !!one.trees && !plan;
        if (!this.stage.ready(detail, one.surfaces, trees)) {
          this.stage.work(detail, one.surfaces, trees);
          more = true;
          if (performance.now() >= until) return true;
          continue;
        }
        this.stage.take(key, { made: one, detail, orbit: ORBITS[this.state.view], box, width, height, opened: plan ? openedHouse(one, plan, 0) : undefined });
        // The one before it stays on the screen until now.
        view.cells[i].dataset.picture = key;
        this.stale = true;
        if (performance.now() >= until) return true;
      }
    }
    return more;
  }
  // ---------------------------------------------------------------- one building, large
  private open(culture: string, seed: string): void {
    const was = !!this.state.open;
    this.state.open = { culture, seed };
    // The address names the building itself, where it is not the one its people would show first.
    const role = this.role(culture);
    if (role !== rolesIn(culture, this.state.type)[0]) this.state.role = role;
    if (was) history.replaceState(null, '', this.address());
    else {
      history.pushState(null, '', this.address());
      this.pushed = true;
    }
    this.sync();
  }
  private shut(): void {
    if (this.pushed) return history.back();
    this.state.open = undefined;
    history.replaceState(null, '', this.address());
    this.sync();
  }
  /** Shows or hides the large view as the state says. */
  private sync(): void {
    const { open, type } = this.state,
      row = open && CULTURE_ROWS.find(one => one.culture === open.culture);
    this.main.inert = !!row;
    if (!open || !row) {
      if (!this.large?.isOpen) return;
      this.large.hide();
      this.main.prepend(this.canvas);
      this.anchor = -1;
      this.refresh();
      this.cellOf(this.last)?.focus();
      return;
    }
    if (!this.large) {
      const host: LargeHost = { stage: this.stage, builder: this.builder, plans: this.plans, request: () => this.request(), step: (r, d) => this.step(r, d), another: () => this.another(), close: () => this.shut() };
      this.large = new LargeView(this.canvas, host);
      this.root.append(this.large.root);
    }
    this.last = open;
    this.root.style.setProperty('--bar', `${this.bar.offsetHeight}px`);
    const role = this.role(open.culture);
    this.large.show({ ...open, role, name: translate(row.label), type: roleLabel(role, undefined, open.culture), house: type.startsWith('dwelling'), flag: this.tools?.flag({ ...open, type: role }) }, this.state);
  }
  private labelOf = ({ type, label }: TypeChoice): string => (label ? translate(label) : functionName(functionOfType(type)!, getLanguage()));
  private last?: GalleryState['open'];
  private cellOf = (open: GalleryState['open']): HTMLButtonElement | undefined => {
    const view = this.rows.find(one => one.row.culture === open?.culture);
    return view?.cells[view.seeds.indexOf(open!.seed)];
  };
  /** The building `draws` further in its row, or the same place `rows` further down. */
  private step(rows: number, draws: number): void {
    const list = this.rows.filter(view => view.cells.length),
      { culture, seed } = this.state.open!,
      row = Math.max(
        0,
        list.findIndex(view => view.row.culture === culture),
      ),
      draw = Math.max(0, list[row]?.seeds.indexOf(seed) ?? 0),
      count = list[row]?.seeds.length ?? 0,
      at = (row + rows) * count + draw + draws,
      view = list[Math.floor(at / count)];
    if (!view) return;
    this.open(view.row.culture, view.seeds[at % count]);
    this.cellOf(this.state.open)?.scrollIntoView({ block: 'center' });
  }
  /** Another draw for this building alone: the row keeps it. */
  private another(): void {
    const { culture, seed } = this.state.open!,
      view = this.rows.find(one => one.row.culture === culture),
      i = view?.seeds.indexOf(seed) ?? -1,
      fresh = `${freshBase()}-1`;
    if (view && i >= 0) {
      view.seeds[i] = view.cells[i].dataset.seed = fresh;
      this.own.set(this.ownKey(culture, i), fresh);
      const flag = this.tools?.flag({ culture, type: this.role(culture), seed: fresh });
      if (flag) view.cells[i].nextElementSibling?.replaceWith(flag);
    }
    this.open(culture, fresh);
  }
  private key(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || target.closest('input, textarea, select, .g-panel')) return;
    if (!this.large?.isOpen) {
      // Over the map, in the desktop app: the window that holds this page closes (v2/page/buildingGallery.ts).
      if (event.key === 'Escape' && parent !== window) parent.postMessage('mu-gallery-close', location.origin);
      return;
    }
    const step = ({ ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] } as Record<string, [number, number]>)[event.key];
    if (event.key === 'Escape') this.shut();
    else if (step) this.step(...step);
    else return;
    event.preventDefault();
  }

  private pictureKey(view: RowView, i: number, box: Made['bounds'], width: number, height: number): string {
    return [this.stage.final(roofModeOf(this.state.detail)) ? '' : 'first', view.row.culture, this.role(view.row.culture), view.seeds[i], this.state.detail, this.state.wear, this.state.view, width, height, box.map(v => v.toFixed(1)).join()].join('|');
  }
  private compose(ratio: number, top: number, height: number): void {
    const placed: Placed[] = [];
    let whole = false;
    for (const view of this.rows) {
      if (!view.cells.length || view.top + view.height < this.anchor || view.top > this.anchor + this.canvas.height / ratio) continue;
      const slid = view.strip!.scrollLeft;
      let shown = 0;
      view.cells.forEach((cell, i) => {
        const key = cell.dataset.picture;
        if (cell.disabled) shown++;
        if (!key || !this.stage.has(key)) return;
        shown++;
        cell.classList.add('g-drawn');
        placed.push({ key, x: Math.round((this.cell.left + i * this.cell.step - slid) * ratio), y: Math.round((view.top + this.cell.top - this.anchor) * ratio) });
      });
      whole ||= shown === view.cells.length && view.top < top + height && view.top + view.height > top;
    }
    this.stage.compose(placed);
    this.stale = false;
    if (whole) this.firstRow ??= performance.now() - this.started;
  }
  /** The words of a row once its buildings are known: the types of its houses, and the lots that stay empty. */
  private caption(view: RowView, results: readonly (Made | Failed | undefined)[]): void {
    if (view.captioned && results.every((result, i) => result === view.captioned![i])) return;
    view.captioned = results;
    const metres = this.metres();
    const made = results.filter(isMade),
      names = [...new Set(made.flatMap(one => (one.facts.houseType ? [translate(houseTypeName(one.facts.houseType))] : [])))],
      failed = results.every(result => result && !isMade(result)),
      said = failed ? translate(GALLERY_TEXT.empty) : names.join(', ');
    if (view.said !== said) view.note.textContent = view.said = said;
    if (made.length && !view.judged && this.state.type.startsWith('dwelling')) view.note.after((view.judged = housesNote(made.some(one => one.facts.redrawn))));
    results.forEach((result, i) => {
      const cell = view.cells[i],
        empty = !!result && !isMade(result);
      if (cell.classList.contains('g-empty') !== empty) {
        cell.classList.toggle('g-empty', empty);
        cell.disabled = empty;
      }
      if (empty) cell.title = translate((result as Failed).failed);
      else if (isMade(result)) cell.title = `${result.facts.size.map(metres.format).join(' × ')} m`;
    });
  }
  /** Making one takes the browser far longer than using it. */
  private numbersOf?: { locale: string; format: Intl.NumberFormat };
  private metres(): Intl.NumberFormat {
    const locale = numberLocale();
    if (this.numbersOf?.locale !== locale) this.numbersOf = { locale, format: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }) };
    return this.numbersOf.format;
  }
  private follow(top: number): void {
    let family: Family | undefined;
    for (const view of this.rows) {
      if (view.top > top + 60 && family) break;
      family = view.row.family;
    }
    if (family === this.shownFamily) return;
    this.shownFamily = family;
    for (const chip of Array.from(this.chips.children) as HTMLElement[]) {
      const on = !!family && chip.dataset.family === familySlug(family);
      chip.setAttribute('aria-current', String(on));
      if (on) this.chips.scrollTo({ left: chip.offsetLeft - 40 });
    }
  }
  private say(): void {
    const text = this.builder.broken ? translate(GALLERY_TEXT.broken) : '';
    if (text) this.opened();
    if (this.status.textContent !== text) this.status.textContent = text;
    this.status.hidden = !text;
  }

  /** For screenshots and checks: nothing left to make or draw around the window. */
  get settled(): boolean {
    return this.builder.ready && !this.builder.busy && !this.plans.busy && !this.asked && (!this.stale || !!this.large?.isOpen);
  }
  get numbers() {
    return { firstRow: this.firstRow, meshBytes: this.builder.held, pictureBytes: this.stage.held, rows: this.rows.length };
  }
}
