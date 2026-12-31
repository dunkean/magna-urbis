import { editOnMap } from './editOnMap';
/**
 * The inside of a house: its storeys in 3D with the roof taken off, and the plan of the storey shown. Opened from a
 * house of the map or of the building window; nothing is computed or drawn before, or once it is closed.
 */
import type { PageActions, PageState } from '../page/contract';
import type { Building3dScene } from '../../render/urbanBuildingGeometry';
import type { UrbanBuildingAppearance } from '../../render/urbanBuildingStyle';
import type { BuildingTurntable } from '../buildingPreview';
import { button, fileName, openDialog, saveFile } from '../battlemap/dom';
import { onLanguageChange, translate } from '../i18n';
import { getDistanceUnit } from '../units';
import { tokenCell, uvttImageData } from '../uvtt';
import type { House } from './card';
import type { InteriorPlan } from './contract';
import { heart, named } from './draw';
import { M } from './messages';
import { houseModel, rgb, type HouseModel } from './model';
import { planForDisplay } from './plans';
import { storeyName } from './rooms';
import { layOf, nameRoom, paintSheet, storeySheet } from './sheet';
import { HouseView } from './view';
import { editWorkshopCopy, workshopLevelName, workshopPlan } from './workshop';
import './interiors.css';

export interface Opened {
  house: House;
  /** What the house is called. */
  title: string;
  /** Colour of its outer walls, "#rrggbb". */
  facade?: string;
  /** The house from outside, as the building window shows it. */
  outside?: { scene: Building3dScene; appearance: UrbanBuildingAppearance };
  /** Frames a battle around it on the map. */
  battle?: () => void;
  mapEntity?: import('../entityPick').Entity;
}
const PAPER = '#f3ead6';
/** The whole house, roof on. */
const ROOF = -1;

export function openInterior(state: PageState, actions: PageActions, { house, title, facade = '#c9b793', outside, battle, mapEntity }: Opened): void {
  let card = house.card;
  let workshop: Awaited<ReturnType<typeof workshopPlan>> | undefined;
  const { dialog, body, tell } = openDialog('interior-dialog', title, close),
    storeys = document.createElement('div'),
    views = document.createElement('div'),
    solid = document.createElement('div'),
    canvas = document.createElement('canvas'),
    shell = document.createElement('canvas'),
    words = document.createElement('canvas'),
    sheet = document.createElement('canvas'),
    bar = document.createElement('div'),
    shown = { names: true, squares: true };
  let plan: InteriorPlan | undefined,
    level = 0,
    model: HouseModel | undefined,
    view: HouseView | undefined,
    turntable: BuildingTurntable | undefined,
    asked = 0,
    alive = true;
  storeys.className = 'interior-storeys';
  views.className = 'interior-views';
  solid.className = 'interior-3d';
  words.className = 'interior-words';
  sheet.className = 'interior-plan';
  shell.className = 'interior-shell';
  bar.className = 'interior-actions';
  canvas.tabIndex = 0;
  for (const [element, label] of [
    [canvas, M.turn],
    [shell, M.turn],
    [sheet, M.plan],
  ] as const) {
    element.setAttribute('aria-label', translate(label));
    element.title = translate(label);
  }
  shell.hidden = true;
  solid.append(canvas, shell, words);
  views.append(solid, sheet);
  body.className = 'interior-body';
  body.append(storeys, views, bar);

  const square = (): number => tokenCell(getDistanceUnit()),
    draw = (): number => state.settings.interiors?.[card.id] ?? 0,
    toggle = (label: string, key: keyof typeof shown): HTMLButtonElement => {
      const item = button(label, () => {
        shown[key] = !shown[key];
        item.setAttribute('aria-pressed', String(shown[key]));
        paint();
        view?.request();
      });
      item.setAttribute('aria-pressed', 'true');
      return item;
    },
    another = button(M.another, () => {
      const { [card.id]: _, ...others } = state.settings.interiors ?? {};
      state.settings.interiors = { ...others, [card.id]: draw() + 1 };
      actions.touchRecipe();
      void load();
    }),
    copy = button(M.editCopy, () => {
      if (mapEntity) {
        editOnMap(state, actions, mapEntity, title);
        return;
      }
      if (plan) void editWorkshopCopy(title, house.atelier ?? { card, plan }, tell);
    }),
    picture = button(M.picture, () => void save('png')),
    table = button(M.table, () => void save('dd2vtt'));
  another.title = translate(M.anotherHelp);
  table.title = translate(M.tableHelp);
  bar.append(toggle(M.names, 'names'), toggle(M.squares, 'squares'), another, copy, picture, table);
  another.hidden = !!house.atelier;
  if (battle)
    bar.append(
      button(M.battle, () => {
        dialog.close();
        battle();
      }),
    );

  function levelName(i: number): string {
    if (!workshop) return storeyName(plan!, i);
    return workshopLevelName(i - workshop.ground);
  }
  function drawStoreys(): void {
    if (!plan) return;
    const chip = (name: string, index: number): HTMLButtonElement => {
      const item = button(name, () => {
        level = index;
        render(false);
      });
      item.setAttribute('aria-pressed', String(index === level));
      return item;
    };
    // From the roof down, as one opens the house.
    storeys.replaceChildren(...(outside ? [chip(M.exterior, ROOF)] : []), ...plan.storeys.map((_, i) => chip(levelName(i), i)).reverse());
    if (workshop && storeys.scrollHeight > storeys.clientHeight) storeys.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
  }
  const index = (): number => (level === ROOF ? (workshop?.ground ?? 0) : level);
  function paint(): void {
    const dpr = Math.min(2, devicePixelRatio || 1),
      [w, h] = [Math.round(sheet.clientWidth * dpr), Math.round(sheet.clientHeight * dpr)];
    if (!w || !h) return;
    Object.assign(sheet, { width: w, height: h });
    if (!plan) return;
    const lay = layOf(card, plan, 0.5),
      scale = Math.min(w / lay.width, h / lay.height);
    paintSheet(sheet.getContext('2d')!, card, plan, index(), lay, scale, (w - lay.width * scale) / 2, (h - lay.height * scale) / 2, { names: shown.names, squares: shown.squares ? square() : undefined });
  }
  function nameRooms(project: (p: { x: number; y: number }, height: number) => [number, number]): void {
    const dpr = Math.min(2, devicePixelRatio || 1),
      ctx = words.getContext('2d')!;
    Object.assign(words, { width: Math.round(words.clientWidth * dpr), height: Math.round(words.clientHeight * dpr) });
    if (!plan || !model || !shown.names || level === ROOF) return;
    ctx.scale(dpr, dpr);
    for (const room of named(plan.storeys[level])) {
      const at = heart(room.outline),
        [x, y] = project(at, model.floor + 0.3),
        [x1, y1] = project({ x: at.x + 1, y: at.y }, model.floor + 0.3),
        [x2, y2] = project({ x: at.x, y: at.y + 1 }, model.floor + 0.3),
        metre = Math.max(Math.hypot(x1 - x, y1 - y), Math.hypot(x2 - x, y2 - y));
      nameRoom(ctx, plan, room, x, y, Math.max(10, Math.min(15, metre * 0.45)), room.area * Math.abs((x1 - x) * (y2 - y) - (x2 - x) * (y1 - y)));
    }
  }
  function render(fresh: boolean): void {
    if (!plan || !alive) return;
    drawStoreys();
    paint();
    const roofed = level === ROOF && !!outside;
    solid.hidden = false;
    if (roofed) void showRoof();
    else if (turntable && view && !shell.hidden) {
      const { yaw, pitch } = turntable.orbit;
      Object.assign(view.orbit, { yaw, pitch });
    }
    shell.hidden = !roofed;
    canvas.hidden = words.hidden = roofed;
    if (roofed) return;
    try {
      view ??= new HouseView(canvas, nameRooms, () => tell(translate(M.no3d), true));
      model = workshop ? workshop.model(level) : houseModel(house, plan, level, rgb(facade));
      view.show(model, fresh);
    } catch {
      if (outside) {
        level = ROOF;
        render(false);
      } else solid.hidden = true;
      tell(translate(M.no3d), true);
    }
  }
  async function showRoof(): Promise<void> {
    if (!turntable) {
      const { BuildingTurntable } = await import('../buildingPreview');
      if (!alive || turntable) return;
      try {
        turntable = new BuildingTurntable(shell, () => tell(translate(M.no3d), true));
      } catch {
        return tell(translate(M.no3d), true);
      }
      turntable.setSpinning(false);
      turntable.show(outside!.scene, outside!.appearance);
    }
    if (view) turntable.orbit = view.orbit;
  }
  async function load(): Promise<void> {
    const mine = ++asked;
    tell(translate(M.drawing));
    copy.disabled = another.disabled = picture.disabled = table.disabled = true;
    try {
      workshop = house.atelier && (await workshopPlan(house.atelier));
      const next = workshop?.plan ?? (await planForDisplay(card, draw()));
      if (mine !== asked || !alive) return;
      if (workshop) {
        card = workshop.card;
        level = workshop.ground;
      }
      const fresh = !plan,
        { width, height } = layOf(card, next);
      plan = next;
      views.classList.toggle('is-long', width > 1.7 * height);
      level = Math.min(level, plan.storeys.length - 1);
      tell(next.faults.length ? translate(M.tight) : '');
      another.disabled = !!workshop || plan.storeys[0].wall === 0;
      copy.disabled = picture.disabled = table.disabled = false;
      render(fresh);
    } catch (error) {
      if (mine !== asked || !alive) return;
      another.disabled = !!house.atelier;
      tell(String(error instanceof Error ? error.message : error), true);
    }
  }
  async function save(format: 'png' | 'dd2vtt'): Promise<void> {
    if (!plan) return;
    const at = index(),
      name = fileName(`${title}-${translate(levelName(at))}`),
      paper = format === 'png' ? PAPER : '#1c1712',
      { canvas: picture, scene } = storeySheet(card, plan, at, square(), { floors: true, paper, names: format === 'png' && shown.names, squares: format === 'png' && shown.squares ? square() : undefined, leaves: format === 'png' }),
      png = await new Promise<Blob | null>(done => picture.toBlob(done, 'image/png'));
    picture.width = picture.height = 0;
    if (!png) return tell(translate(M.unsaved), true);
    if (format === 'png') saveFile(png, `${name}.png`);
    else saveFile(new Blob([JSON.stringify(scene(await uvttImageData(png)))], { type: 'application/json' }), `${name}.dd2vtt`);
  }
  const resize = new ResizeObserver(paint);
  resize.observe(sheet);
  const offLanguage = onLanguageChange(() => {
    drawStoreys();
    paint();
    view?.request();
  });
  function close(): void {
    alive = false;
    resize.disconnect();
    offLanguage();
    view?.dispose();
    turntable?.dispose();
  }
  // What the tests and the probes read.
  Object.assign(dialog, { interior: { plan: () => plan, view: () => view } });
  void load();
}
