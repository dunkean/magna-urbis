/** One building, large: it turns under the hand, its floors open, its plans and its facts stand beside it. It borrows the page's canvas. */
import { numberLocale } from '../v2/i18n';
import { formatDistance, getDistanceUnit } from '../v2/units';
import { line } from '../v2/beta/dom';
import { paintPlanCanvas } from '../v2/interiors/sheet';
import { storeyName } from '../v2/interiors/rooms';
import type { PlacedPlan } from '../v2/interiors/housePlan';
import { roofModeOf, type GalleryState } from './address';
import { isMade, type Builder, type Wanted } from './client';
import { el, iconButton } from './element';
import { GALLERY_TEXT, housesNote, houseTypeName, translate } from './messages';
import { openedHouse, type OpenedHouse, type Plans } from './opened';
import { openedBounds, ORBITS, type Orbit } from './orbit';
import type { Made } from './protocol';
import { LARGE, type Stage } from './stage';

/** One slow turn (s), then it rests. */
const TURN_S = 16;
/** Device pixels of the view: a large screen is drawn a little softer, never slower. */
const MOST_PIXELS = 3.2e6;
export interface LargeHost {
  stage: Stage;
  builder: Builder;
  plans: Plans;
  request(): void;
  step(row: number, draw: number): void;
  another(): void;
  close(): void;
}
export interface Shown {
  culture: string;
  /** What its culture builds for the type of the page. */
  role: string;
  seed: string;
  /** Its culture and its type, in the page's language. */
  name: string;
  type: string;
  /** A dwelling: says when its drawing is not final yet. */
  house: boolean;
  flag?: HTMLElement;
}

export class LargeView {
  readonly root = el('div', 'g-large');
  private readonly view = el('div', 'g-view');
  private readonly message = el('p', 'g-wait');
  private readonly name = el('h2');
  private readonly kind = el('p', 'g-kindline');
  private readonly facts = el('dl', 'g-facts');
  private readonly plans = el('div', 'g-plans');
  private readonly roof = el('button', 'g-button');
  private readonly spin = el('button', 'g-button');
  private readonly marks = el('div', 'g-marks');
  private shown?: Shown;
  private orbit: Orbit = { ...ORBITS.quarter };
  private zoom = 1;
  /** -1 under its roof, or the storey that is open. */
  private level = -1;
  /** What is left of its turn (radians), and when it last moved. */
  private left = 0;
  private then = 0;
  private stale = true;
  private made?: Made;
  private told?: Made;
  private plan?: PlacedPlan | null;
  private opened?: { made: Made; level: number; house: OpenedHouse };
  /** The canvas outlives this view. */
  private readonly end = new AbortController();
  private readonly watch = new ResizeObserver(() => {
    this.touch();
    this.paintPlans();
  });

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly host: LargeHost,
  ) {
    this.root.setAttribute('role', 'dialog');
    this.root.tabIndex = -1;
    this.root.hidden = true;
    const panel = el('aside', 'g-sheet'),
      buttons = el('div', 'g-buttons'),
      another = el('button', 'g-button');
    another.append(line('dice'), el('span', '', translate(GALLERY_TEXT.another)));
    another.onclick = () => host.another();
    this.spin.append(line('redo'), el('span', '', translate(GALLERY_TEXT.turn)));
    this.spin.onclick = () => this.turn(this.left ? 0 : Math.PI * 2);
    this.roof.onclick = () => this.open(this.level < 0 ? 0 : -1);
    buttons.append(this.roof, this.spin, another);
    panel.append(this.name, this.kind, this.marks, this.facts, buttons, this.plans);
    const back = iconButton(line('right'), translate(GALLERY_TEXT.previous), () => host.step(0, -1), 'g-icon g-back'),
      next = iconButton(line('right'), translate(GALLERY_TEXT.next), () => host.step(0, 1), 'g-icon g-next'),
      close = iconButton(line('close'), translate(GALLERY_TEXT.back), () => host.close(), 'g-icon g-close');
    this.message.setAttribute('role', 'status');
    this.view.append(this.message, back, next, close);
    this.root.append(this.view, panel);
    this.gestures();
    this.watch.observe(this.view);
  }
  get isOpen(): boolean {
    return !this.root.hidden;
  }
  show(shown: Shown, state: GalleryState): void {
    const first = !this.isOpen;
    this.root.hidden = false;
    this.shown = shown;
    this.root.setAttribute('aria-label', `${shown.name}, ${shown.type}`);
    this.name.textContent = shown.name;
    this.kind.textContent = shown.type;
    this.marks.replaceChildren(...(shown.flag ? [shown.flag] : []));
    // The list takes the canvas back whenever its rows are written again.
    if (this.canvas.parentElement !== this.view) {
      this.view.prepend(this.canvas);
      this.canvas.style.top = '0';
    }
    if (first) {
      this.look(state);
      this.root.focus({ preventScroll: true });
    }
    this.touch();
  }
  /** The view chosen in the bar. */
  look(state: GalleryState): void {
    this.orbit = { ...ORBITS[state.view] };
    this.zoom = 1;
    this.level = state.view === 'open' ? 0 : -1;
    this.turn(state.view === 'quarter' && !matchMedia('(prefers-reduced-motion: reduce)').matches ? Math.PI * 2 : 0);
    this.say();
  }
  hide(): void {
    this.root.hidden = true;
    this.made = this.told = this.opened = this.shown = undefined;
    this.plan = undefined;
    this.plans.replaceChildren();
    this.facts.replaceChildren();
    this.host.stage.small();
  }
  dispose(): void {
    this.watch.disconnect();
    this.end.abort();
    this.root.remove();
  }
  private touch(): void {
    this.stale = true;
    this.host.request();
  }
  private turn(angle: number): void {
    this.left = angle;
    this.then = 0;
    this.spin.setAttribute('aria-pressed', String(angle > 0));
    this.touch();
  }
  private open(level: number): void {
    this.level = level;
    if (level >= 0) this.orbit.pitch = Math.max(this.orbit.pitch, 0.85);
    else this.orbit.pitch = Math.min(this.orbit.pitch, ORBITS.quarter.pitch);
    this.say();
    this.touch();
  }
  private say(): void {
    this.roof.textContent = translate(this.level < 0 ? GALLERY_TEXT.roofOff : GALLERY_TEXT.roofOn);
    this.roof.disabled = !this.plan;
    Array.from(this.plans.children).forEach((figure, i) => figure.setAttribute('aria-pressed', String(i === this.level)));
  }

  /** One frame. True while there is more to do without waiting for the workers. */
  frame(state: GalleryState): boolean {
    const shown = this.shown;
    if (!shown || this.host.stage.lost) return false;
    const { stage, builder, plans } = this.host,
      detail = roofModeOf(state.detail),
      wanted: Wanted = { culture: shown.culture, role: shown.role, seed: shown.seed, detail, wear: state.wear, inside: true };
    builder.want([wanted]);
    const result = builder.get(wanted);
    this.message.textContent = result && !isMade(result) ? translate(GALLERY_TEXT.empty) : result || this.made ? '' : translate(GALLERY_TEXT.loading);
    if (!result) return false;
    if (!isMade(result)) {
      this.made = this.told = undefined;
      this.facts.replaceChildren();
      this.plans.replaceChildren();
      stage.compose([]);
      return false;
    }
    if (this.made !== result) {
      this.made = result;
      this.stale = true;
      this.write(result, shown);
    }
    const plan = plans.of(result);
    if (this.told !== result && plan !== undefined) {
      this.told = result;
      this.plan = plan;
      this.writePlans(plan);
      this.say();
      this.stale = true;
    }
    const inside = this.level >= 0 && !!plan,
      trees = !!result.trees && !inside;
    if (!stage.ready(detail, result.surfaces, trees)) {
      stage.work(detail, result.surfaces, trees);
      return true;
    }
    // Drawn with the first program there was: once more with the best one.
    const final = stage.final(detail);
    if (!final) stage.work(detail, result.surfaces, trees);
    this.stale ||= final !== this.final;
    this.final = final;
    const now = performance.now();
    if (this.left > 0) {
      const step = Math.min(this.left, this.then ? ((Math.min(100, now - this.then) / 1000) * Math.PI * 2) / TURN_S : 0);
      this.orbit.yaw += step;
      this.left -= step;
      this.then = now;
      this.stale = true;
      if (this.left <= 1e-4) this.turn(0);
    }
    if (this.stale) this.draw(result, detail, plan);
    return this.left > 0 || !final;
  }
  private final = false;
  private draw(made: Made, detail: ReturnType<typeof roofModeOf>, plan: PlacedPlan | null | undefined): void {
    const { stage } = this.host,
      wide = this.view.clientWidth,
      tall = this.view.clientHeight;
    if (!wide || !tall) return;
    const ratio = Math.min(2, devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (wide * tall))),
      width = Math.round(wide * ratio),
      height = Math.round(tall * ratio);
    if (this.canvas.width !== width || this.canvas.height !== height) Object.assign(this.canvas, { width, height });
    this.canvas.style.height = '100%';
    if (this.level >= 0 && plan && (this.opened?.made !== made || this.opened.level !== this.level)) this.opened = { made, level: this.level, house: openedHouse(made, plan, this.level) };
    const opened = this.level >= 0 && plan ? this.opened?.house : undefined,
      // The trees of a home are not drawn round its rooms.
      b = opened && made.trees ? openedBounds(made.facts.plan) : made.bounds,
      half = [(b[3] - b[0]) / 2, (b[4] - b[1]) / 2];
    stage.turn(LARGE, { made, detail, orbit: this.orbit, box: [-half[0], -half[1], 0, half[0], half[1], b[5]], width, height, zoom: this.zoom, opened });
    stage.compose([{ key: LARGE, x: 0, y: 0 }]);
    this.stale = false;
  }
  private write({ facts }: Made, { seed, type, house, flag }: Shown): void {
    this.marks.replaceChildren(...(house && !facts.redrawn ? [housesNote(false)] : []), ...(flag ? [flag] : []));
    const metres = (value: number): string => formatDistance(value, getDistanceUnit(), numberLocale()),
      rows: [string, string][] = [
        [GALLERY_TEXT.size, `${metres(facts.size[0])} × ${metres(facts.size[1])}`],
        [GALLERY_TEXT.height, metres(facts.height)],
        [GALLERY_TEXT.storeys, facts.floors.toLocaleString(numberLocale())],
        ...(facts.trade ? [[GALLERY_TEXT.trade, translate(facts.trade[0].toUpperCase() + facts.trade.slice(1))] as [string, string]] : []),
        [GALLERY_TEXT.lot, `${metres(facts.lot[0])} × ${metres(facts.lot[1])}`],
        [GALLERY_TEXT.seed, seed],
      ];
    this.kind.textContent = [facts.houseType && translate(houseTypeName(facts.houseType)), type].filter(Boolean).join(' · ');
    this.facts.replaceChildren(...rows.flatMap(([name, value]) => [el('dt', '', translate(name)), el('dd', '', value)]));
  }
  private writePlans(plan: PlacedPlan | null): void {
    this.plans.replaceChildren(
      ...(plan?.storeys ?? []).map((_, i) => {
        const button = el('button', 'g-plan');
        button.append(el('canvas'), el('span', '', translate(storeyName(plan!, i))));
        button.onclick = () => this.open(this.level === i ? -1 : i);
        return button;
      }),
    );
    this.paintPlans();
  }
  private paintPlans(): void {
    const card = this.told?.inside?.house.card;
    if (card && this.plan) this.plans.querySelectorAll('canvas').forEach((canvas, i) => paintPlanCanvas(canvas, card, this.plan!, i));
  }

  private gestures(): void {
    const view = this.canvas,
      { signal } = this.end,
      held = new Map<number, { x: number; y: number }>();
    let spread = 0;
    const width = (): number => {
      const [a, b] = [...held.values()];
      return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const near = (by: number): void => {
      this.zoom = Math.max(0.35, Math.min(1.8, this.zoom * by));
      this.touch();
    };
    view.addEventListener(
      'pointerdown',
      event => {
        if (!this.isOpen) return;
        view.setPointerCapture(event.pointerId);
        held.set(event.pointerId, { x: event.clientX, y: event.clientY });
        spread = width();
        if (this.left) this.turn(0);
      },
      { signal },
    );
    view.addEventListener(
      'pointermove',
      event => {
        const was = held.get(event.pointerId);
        if (!was) return;
        held.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (held.size > 1) {
          const now = width();
          if (spread && now) near(spread / now);
          spread = now;
          return;
        }
        this.orbit.yaw -= (event.clientX - was.x) * 0.008;
        this.orbit.pitch = Math.max(0.03, Math.min(1.45, this.orbit.pitch + (event.clientY - was.y) * 0.006));
        this.touch();
      },
      { signal },
    );
    for (const type of ['pointerup', 'pointercancel'] as const)
      view.addEventListener(
        type,
        event => {
          held.delete(event.pointerId);
          spread = width();
        },
        { signal },
      );
    view.addEventListener(
      'wheel',
      event => {
        if (!this.isOpen) return;
        event.preventDefault();
        near(Math.exp(Math.max(-120, Math.min(120, event.deltaY)) * 0.0016));
      },
      { passive: false, signal },
    );
  }
}
