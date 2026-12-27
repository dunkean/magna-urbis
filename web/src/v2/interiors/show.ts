/** The building of a card, in 3D and turning: whole with its roof, or opened at one of its storeys. Nothing is loaded or
 * drawn before a card shows it, and one pair of canvases serves every card. */
import type { BuildingTurntable } from '../buildingPreview';
import { onLanguageChange, translate } from '../i18n';
import type { Inside } from './open';
import type { InteriorPlan } from './contract';
import { M } from './messages';
import { houseModel, rgb } from './model';
import { interiorPlan } from './plans';
import { storeyName } from './rooms';
import type { HouseView } from './view';
import './interiors.css';

/** The whole house, roof on. */
const ROOF = -1;
/** A card that is only passed through asks for nothing. */
const WAIT_MS = 160;

export class HouseShow {
  readonly element = document.createElement('div');
  private readonly shell = document.createElement('canvas');
  private readonly rooms = document.createElement('canvas');
  private readonly storeys = document.createElement('div');
  private readonly said = document.createElement('p');
  private turntable?: BuildingTurntable;
  private view?: HouseView;
  private inside?: Inside;
  private plan?: InteriorPlan;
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
    this.element.append(this.shell, this.rooms, this.storeys, this.said);
    this.offLanguage = onLanguageChange(() => this.name());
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
      this.inside = this.plan = undefined;
      return;
    }
    const same = this.inside?.house.card.id === inside.house.card.id;
    if (!same) this.level = ROOF;
    this.element.hidden = false;
    this.timer = window.setTimeout(() => void this.load(inside, draws[inside.house.card.id] ?? 0, mine), same ? 0 : WAIT_MS);
  }

  private async load(inside: Inside, draw: number, mine: number): Promise<void> {
    const old = this.inside?.house.card.id;
    try {
      const [{ BuildingTurntable }, { HouseView }] = await Promise.all([import('../buildingPreview'), import('./view')]);
      if (mine !== this.asked) return;
      this.inside = inside;
      const failed = (): void => void (this.element.hidden = true);
      if (inside.outside) {
        this.turntable ??= new BuildingTurntable(this.shell, failed);
        this.turntable.show(inside.outside.scene, inside.outside.appearance);
      }
      const plan = inside.closed ? undefined : await interiorPlan(inside.house.card, draw);
      if (mine !== this.asked) return;
      this.plan = plan && plan.fallback !== 2 && plan.storeys[0]?.rooms.length ? plan : undefined;
      if (!this.plan && !inside.outside) return failed();
      this.view ??= new HouseView(this.rooms, () => {}, failed);
      this.level = Math.min(this.level, (this.plan?.storeys.length ?? 0) - 1);
      if (!inside.outside) this.level = Math.max(0, this.level);
      this.open(this.level, old !== inside.house.card.id);
    } catch {
      if (mine === this.asked) this.element.hidden = true;
    }
  }

  private open(level: number, fresh: boolean): void {
    const { inside, plan, view, turntable } = this;
    if (!inside) return;
    const roofed = level === ROOF,
      from = this.shell.hidden ? view?.orbit : turntable?.orbit;
    this.level = level;
    this.shell.hidden = !roofed;
    this.rooms.hidden = roofed;
    turntable?.setSpinning(roofed);
    if (view) view.spinning = !roofed;
    if (roofed) {
      if (from && turntable && !fresh) turntable.orbit = from;
    } else if (view && plan) {
      view.show(houseModel(inside.house, plan, level, rgb(inside.facade)), fresh);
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
        item.setAttribute('aria-pressed', String(level === this.level));
        item.onclick = () => this.open(level, false);
        return item;
      };
    this.storeys.replaceChildren(...(inside?.outside ? [chip(M.roof, ROOF)] : []), ...(plan?.storeys.map((_, i) => chip(storeyName(plan, i), i)).reverse() ?? []));
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.asked++;
    this.offLanguage();
    this.turntable?.dispose();
    this.view?.dispose();
  }
}
