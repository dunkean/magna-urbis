/** The building of a card, in 3D and turning: whole with its roof, or opened at one of its storeys. Nothing is loaded or
 * drawn before a card shows it, and one set of canvases serves every card. */
import type { BuildingTurntable } from '../buildingPreview';
import { onLanguageChange, translate } from '../i18n';
import type { Inside } from './open';
import type { InteriorPlan } from './contract';
import { M } from './messages';
import { houseModel, rgb } from './model';
import { paintPlanCanvas } from './sheet';
import { planForDisplay } from './plans';
import { storeyName } from './rooms';
import { workshopLevelName, workshopPlan } from './workshop';
import type { HouseView } from './view';
import './interiors.css';

/** The whole house, roof on. */
const ROOF = -1;
/** A card that is only passed through asks for nothing. */
const WAIT_MS = 160;

export class HouseShow {
  readonly element = document.createElement('div');
  private readonly shell = document.createElement('canvas');
  private readonly paper = document.createElement('canvas');
  private readonly resize = new ResizeObserver(() => this.paint());
  private flat = false;
  private exterior = false;
  private readonly rooms = document.createElement('canvas');
  private readonly storeys = document.createElement('div');
  private readonly said = document.createElement('p');
  private turntable?: BuildingTurntable;
  private view?: HouseView;
  private inside?: Inside;
  private plan?: InteriorPlan;
  private workshop?: Awaited<ReturnType<typeof workshopPlan>>;
  private level = ROOF;
  private timer = 0;
  private asked = 0;
  private readonly offLanguage: () => void;

  constructor() {
    this.element.className = 'interior-show';
    this.element.hidden = true;
    this.storeys.className = 'interior-show-storeys';
    this.rooms.tabIndex = 0;
    this.said.className = 'interior-show-said';
    this.said.setAttribute('role', 'status');
    this.said.hidden = true;
    this.paper.hidden = this.rooms.hidden = true;
    this.element.append(this.shell, this.rooms, this.paper, this.storeys, this.said);
    this.resize.observe(this.paper);
    this.offLanguage = onLanguageChange(() => {
      this.name();
      this.paint();
    });
  }

  /** A word over the view: the building shown is not on the map yet, or why it cannot be. */
  say(text = '', refused = false): void {
    if (this.said.textContent !== text) this.said.textContent = text;
    this.said.hidden = !text;
    this.said.classList.toggle('refused', refused);
  }

  /** `inside`: the building to show; undefined hides the view and stops it. `draws`: the layout chosen for each house. */
  show(inside: Inside | undefined, draws: Record<string, number> = {}): void {
    clearTimeout(this.timer);
    const mine = ++this.asked;
    if (!inside) {
      this.element.hidden = true;
      this.inside = this.plan = this.workshop = undefined;
      return;
    }
    const same = this.inside?.house.card.id === inside.house.card.id && this.inside?.house.atelier?.source === inside.house.atelier?.source;
    if (same && this.inside?.house.footprint !== inside.house.footprint) {
      // The lot ID survives a reroll. Don't leave stale floor buttons active
      // while the replacement's floor plan is being computed.
      this.plan = this.workshop = undefined;
      this.storeys.replaceChildren();
    }
    if (!same) {
      this.level = ROOF;
      this.flat = false;
      this.plan = this.workshop = undefined;
      this.storeys.replaceChildren();
      this.rooms.hidden = this.paper.hidden = this.shell.hidden = true;
    }
    this.element.hidden = false;
    const load = () => void this.load(inside, draws[inside.house.card.id] ?? 0, mine);
    // A variation keeps the lot identity. Only debounce navigation between lots.
    const building = inside.outside?.scene.buildings[0];
    if (building && building.id === this.inside?.outside?.scene.buildings[0]?.id) load();
    else this.timer = window.setTimeout(load, same ? 0 : WAIT_MS);
  }

  private async load(inside: Inside, draw: number, mine: number): Promise<void> {
    const fresh = this.inside?.house.card.id !== inside.house.card.id;
    this.inside = inside;
    this.exterior = false;
    if (inside.outside) {
      try {
        const { BuildingTurntable } = await import('../buildingPreview');
        if (mine !== this.asked) return;
        this.turntable ??= new BuildingTurntable(this.shell, () => {
          this.exterior = false;
          this.showPaper();
        });
        this.turntable.show(inside.outside.scene, inside.outside.appearance);
        this.exterior = true;
        if (!this.flat && this.level === ROOF) this.open(ROOF, fresh);
      } catch {
        // The plan canvas is independent of WebGL.
      }
    }
    let plan: InteriorPlan;
    try {
      const workshop = inside.house.atelier && (await workshopPlan(inside.house.atelier));
      if (mine !== this.asked) return;
      this.workshop = workshop;
      plan = workshop?.plan ?? (await planForDisplay(inside.house.card, draw));
    } catch (error) {
      if (mine === this.asked) this.say(String(error), true);
      return;
    }
    if (mine !== this.asked) return;
    this.plan = plan;
    if (this.flat) {
      this.level = Math.min(this.level, plan.storeys.length - 1);
      return this.showPaper();
    }
    try {
      const { HouseView } = await import('./view');
      if (mine !== this.asked) return;
      this.view ??= new HouseView(
        this.rooms,
        () => {},
        () => this.showPaper(),
      );
      this.open(!this.exterior && this.level === ROOF ? (this.workshop?.ground ?? 0) : Math.min(this.level, plan.storeys.length - 1), fresh);
    } catch {
      if (mine === this.asked) {
        if (this.exterior) this.open(ROOF, fresh);
        else this.showPaper();
      }
    }
  }

  private paint(): void {
    if (this.inside && this.plan && this.flat) paintPlanCanvas(this.paper, this.workshop?.card ?? this.inside.house.card, this.plan, this.level === ROOF ? (this.workshop?.ground ?? 0) : this.level);
  }
  private showPaper(): void {
    if (!this.plan) return;
    this.flat = true;
    this.shell.hidden = this.rooms.hidden = true;
    this.paper.hidden = false;
    this.turntable?.setSpinning(false);
    if (this.view) this.view.spinning = false;
    this.paint();
    this.name();
  }

  private open(level: number, fresh: boolean): void {
    const { inside, plan, view, turntable } = this;
    if (!inside) return;
    const roofed = level === ROOF,
      from = this.shell.hidden ? view?.orbit : turntable?.orbit;
    this.level = level;
    this.flat = false;
    this.paper.hidden = true;
    if (!roofed && !view) return this.showPaper();
    this.shell.hidden = !roofed;
    this.rooms.hidden = roofed;
    turntable?.setSpinning(roofed);
    if (view) view.spinning = !roofed;
    if (roofed) {
      if (from && turntable && !fresh) turntable.orbit = from;
    } else if (view && plan) {
      try {
        view.show(this.workshop ? this.workshop.model(level) : houseModel(inside.house, plan, level, rgb(inside.facade)), fresh);
      } catch {
        return this.showPaper();
      }
      if (from && !fresh) view.orbit.yaw = from.yaw;
    }
    this.name();
  }
  /** From the roof down, as one opens the house. */
  private name(): void {
    const { plan, inside } = this,
      chip = (name: string, level: number): HTMLButtonElement => {
        const item = document.createElement('button');
        item.type = 'button';
        item.textContent = translate(name);
        item.setAttribute('aria-pressed', String(level === -2 ? this.flat : !this.flat && level === this.level));
        item.onclick = () => (level === -2 ? this.showPaper() : this.open(level, false));
        return item;
      };
    this.storeys.replaceChildren(...(inside && this.exterior ? [chip(M.exterior, ROOF)] : []), ...(plan ? [chip(M.planTab, -2)] : []), ...(plan?.storeys.map((_, i) => chip(this.workshop ? workshopLevelName(i - this.workshop.ground) : storeyName(plan, i), i)).reverse() ?? []));
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.asked++;
    this.resize.disconnect();
    this.offLanguage();
    this.turntable?.dispose();
    this.view?.dispose();
  }
}
