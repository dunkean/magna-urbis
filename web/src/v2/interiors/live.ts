import type { StandaloneSettings } from '../standaloneBuildings';
import { workshopPlan } from './workshop';
/**
 * "Roofs off" on the map in use: the buildings of a view near enough to read a room show their rooms in place of their
 * roof, in 2D and in 3D, storey by storey, in the towns and outside them, over the whole view or as far from its middle as
 * the slider says. The plans are drawn by the workers of plans.ts and kept. Off, it listens to nothing and costs nothing.
 */
import type { PageActions, PageState } from '../page/contract';
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { OPEN_HOUSE_STRIDE, type OpenHouseMesh } from '../../render/world/openHousesLayer';
import { isTilted } from '../../render/world/camera';
import type { OpenedHouses } from '../battlemap/scene';
import { onLanguageChange, translate } from '../i18n';
import { nativeCityRecords } from '../nativeProducts';
import { formatDistance, getDistanceUnit, onUnitsChange } from '../units';
import { hasRoof, loneBuildings, placedHouse, shownScene } from './card';
import type { Point } from './contract';
import { M } from './messages';
import { houseModel, rgb } from './model';
import { facadeOf, workshopSites } from './open';
import { planForDisplay, plansMissing } from './plans';
import './live.css';

/** Pixels per metre from which the roofs come off, under which they are back, and the view a first press goes to. */
const NEAR = 4,
  FAR = 3.4,
  SHOWN = 7;
/** How far from the middle of the view (m) the roofs come off: the least, and the most, which is the whole view and the usual one. */
const DEPTHS = [30, 380] as const,
  DEPTH_KEY = 'magna-urbis-v2-roofs-reach';
/** Buildings opened at once, how far a neighbour matters, the plans asked together, and the rest asked of the camera. */
const MOST = 1500,
  BESIDE = 60,
  TOGETHER = 9,
  REST_MS = 160,
  /** Milliseconds of house building before the page gets its turn. */
  SLICE_MS = 8;
const STOREYS = [M.ground, M.first, M.second, M.third];

interface Near {
  building: PlacedBuilding;
  at: Point;
  away: number;
}

export interface LiveRoofs {
  readonly on: boolean;
  toggle(on?: boolean): void;
  /** Houses open now, and those whose plan is still drawn. */
  count(): { open: number; waiting: number };
  /** What a picture of the map shows now: the storey, and the plan drawn for each house. */
  opened(): OpenedHouses | undefined;
}
const tools = new WeakMap<PageState, LiveRoofs>();
export const liveRoofsOf = (state: PageState): LiveRoofs | undefined => tools.get(state);
export const ROOFS_EVENT = 'v2-roofs';

/** The triangles by their height, lowest first: the top view draws them in this order, without a depth buffer. */
function risen(data: Float32Array): Float32Array {
  const size = OPEN_HOUSE_STRIDE * 3,
    count = data.length / size,
    top = (i: number): number => Math.max(data[i * size + 1], data[i * size + 1 + OPEN_HOUSE_STRIDE], data[i * size + 1 + 2 * OPEN_HOUSE_STRIDE]),
    tops = Float32Array.from({ length: count }, (_, i) => top(i)),
    order = Uint32Array.from({ length: count }, (_, i) => i).sort((a, b) => tops[a] - tops[b]),
    out = new Float32Array(data.length);
  order.forEach((from, to) => out.set(data.subarray(from * size, (from + 1) * size), to * size));
  return out;
}

export function mountLiveRoofs(state: PageState, actions: PageActions): LiveRoofs {
  const map = document.querySelector<HTMLElement>('#map')!,
    { viewer } = state.client;
  let on = false,
    open = false,
    storey = 0,
    timer = 0,
    turn = 0,
    waiting = 0,
    shown: OpenHouseMesh[] = [],
    release: (() => void) | undefined,
    meshes = new WeakMap<PlacedBuilding, Map<string, OpenHouseMesh | null>>();

  // ---- the storey in sight, on the map
  const bar = document.createElement('div'),
    name = document.createElement('span'),
    part = (text: string, act: () => void): HTMLButtonElement => {
      const item = document.createElement('button');
      item.type = 'button';
      item.textContent = text;
      item.onclick = act;
      return item;
    },
    down = part('−', () => climb(-1)),
    up = part('+', () => climb(1)),
    close = part('✕', () => toggle(false));
  const reachOf = (value: number): number => (value >= DEPTHS[0] && value < DEPTHS[1] ? value : Infinity);
  let depth = Infinity;
  try {
    depth = reachOf(Number(localStorage.getItem(DEPTH_KEY)));
  } catch {
    /* Private mode: the usual depth. */
  }
  const far = document.createElement('input'),
    farSaid = document.createElement('output');
  Object.assign(far, { type: 'range', min: String(DEPTHS[0]), max: String(DEPTHS[1]), step: '10', value: String(Math.min(depth, DEPTHS[1])) });
  far.oninput = () => {
    depth = reachOf(Number(far.value));
    try {
      localStorage.setItem(DEPTH_KEY, far.value);
    } catch {
      /* Private mode: the depth lasts as long as the page. */
    }
    label();
    later();
  };
  bar.className = 'v2-roofs';
  bar.hidden = true;
  bar.setAttribute('role', 'group');
  bar.append(down, name, up, far, farSaid, close);
  for (const type of ['pointerdown', 'click', 'dblclick', 'wheel']) bar.addEventListener(type, event => event.stopPropagation());
  map.append(bar);
  function label(): void {
    bar.hidden = !on;
    bar.setAttribute('aria-label', translate(M.roofs));
    name.textContent = translate(open || !state.world ? STOREYS[storey] : M.nearer);
    for (const [item, text] of [
      [down, M.lower],
      [up, M.higher],
      [close, M.roofsBack],
    ] as const) {
      item.title = translate(text);
      item.setAttribute('aria-label', item.title);
    }
    far.title = translate(M.roofsDepth);
    far.setAttribute('aria-label', far.title);
    farSaid.textContent = depth === Infinity ? translate(M.roofsWhole) : formatDistance(depth, getDistanceUnit());
    down.disabled = !storey;
    up.disabled = storey === STOREYS.length - 1;
  }
  function climb(by: number): void {
    storey = Math.max(0, Math.min(STOREYS.length - 1, storey + by));
    label();
    look();
  }

  let sites: { list: PlacedBuilding[]; source: unknown; grouped: PlacedBuilding[] } | undefined;
  /** The buildings of the towns and of the countryside near a point, the closest first. */
  function near(x: number, y: number, reach: number): Near[] {
    const world = state.world;
    if (!world) return [];
    const list = loneBuildings(world),
      source = (state.settings as StandaloneSettings).standaloneBuildings;
    if (list !== sites?.list || sites.source !== source) sites = { list, source, grouped: workshopSites(list, state.settings) };
    return [...Object.keys(nativeCityRecords(world) ?? {}).map(town => shownScene(world, town)?.buildings ?? []), sites.grouped]
      .flat()
      .flatMap(building => {
        const at = building.footprint[0]?.outer[0];
        if (!at || building.function === 'open_space') return [];
        const away = Math.hypot(at.x - x, at.y - y);
        return away < reach ? [{ building, at, away }] : [];
      })
      .sort((a, b) => a.away - b.away);
  }
  /** Opens what the view shows, once it rests. */
  function look(): void {
    clearTimeout(timer);
    timer = 0;
    if (!on) return;
    const view = viewer.getView(),
      own = ++turn,
      was = open;
    open = viewer.navigation() !== 'walk' && !!state.world && view.scale >= (open ? FAR : NEAR);
    if (was !== open) label();
    if (!open) {
      waiting = 0;
      return show([]);
    }
    const [wide, high] = [map.clientWidth / 2 / view.scale, map.clientHeight / 2 / view.scale],
      tilted = isTilted(view),
      reach = tilted ? Math.min(depth, Math.hypot(wide, high) * 4) : Math.min(depth, Math.hypot(wide, high) + 12),
      turned = tilted || !!view.yaw,
      around = near(view.cx, view.cy, reach + BESIDE),
      screen = viewer.projection(),
      px: [number, number] = [0, 0],
      // Tilted, the ground in sight goes much further than the middle distance: each house is looked for on the screen.
      inSight = ({ x, y }: Point): boolean => screen.project(x, y, px) && px[0] > -60 && px[0] < map.clientWidth + 60 && px[1] > -60 && px[1] < map.clientHeight + 120,
      // Towards the horizon a bed is no bigger than a dot: no furniture is made there.
      tiny = ({ x, y }: Point): boolean => {
        if (!tilted || !screen.project(x, y, px)) return false;
        const [left, top] = px;
        return screen.project(x + 1, y, px) && Math.hypot(px[0] - left, px[1] - top) < FAR && screen.project(x, y + 1, px) && Math.hypot(px[0] - left, px[1] - top) < FAR;
      },
      seen = ({ at, away }: Near): boolean => away < reach && (tilted ? inSight(at) : turned || (Math.abs(at.x - view.cx) < wide + 25 && Math.abs(at.y - view.cy) < high + 25)),
      found = around.filter(one => seen(one) && hasRoof(one.building)).slice(0, MOST),
      ready = new Map<string, OpenHouseMesh>(),
      asked: { one: Near; draw: number; bare: boolean; key: string; kept: Map<string, OpenHouseMesh | null> }[] = [];
    let telling = 0;
    const tell = (): void => {
      telling = 0;
      if (own === turn) show([...ready.values()]);
    };
    for (const one of found) {
      const { building } = one,
        bare = tiny(one.at),
        draw = state.settings.interiors?.[building.id] ?? 0,
        whole = `${storey}/${draw}/false`,
        key = bare ? `${storey}/${draw}/true` : whole,
        kept = meshes.get(building) ?? new Map<string, OpenHouseMesh | null>(),
        // A furnished house already made stays so from afar.
        known = kept.get(whole) ?? kept.get(key);
      meshes.set(building, kept);
      if (known) ready.set(building.id, known);
      if (known === undefined) asked.push({ one, draw, bare, key, kept });
    }
    waiting = asked.length;
    let spent = performance.now();
    // A few at a time, so that a view one leaves does not keep the workers from the next one.
    const next = async (): Promise<void> => {
      for (let job = asked.shift(); job && own === turn; job = asked.shift()) {
        const { building, at } = job.one,
          beside = around.filter(other => Math.abs(other.at.x - at.x) < BESIDE && Math.abs(other.at.y - at.y) < BESIDE).map(other => other.building),
          house = placedHouse(building, beside),
          frame = (building as { programme?: { workshopFrame?: { center: { x: number; y: number }; angle: number } } }).programme?.workshopFrame,
          workshop = house?.atelier && frame ? await import('../atelier/placement').then(async m => m.planAt(await workshopPlan(house.atelier!), frame.center, frame.angle)).catch(() => undefined) : undefined,
          plan = house?.atelier && frame ? workshop : house && (await planForDisplay(house.card, job.draw));
        // The plans already known come all at once: the page is not held while their houses are built.
        if (performance.now() - spent > SLICE_MS) {
          await new Promise(resolve => setTimeout(resolve));
          spent = performance.now();
        }
        if (own !== turn) return;
        // Better its roof than a bare room.
        if (plan && plansMissing()) {
          asked.length = waiting = 0;
          busy();
          actions.toast(translate(M.noPlans));
          return;
        }
        if (!house || !plan || plan.storeys[0].wall === 0) job.kept.set(job.key, null);
        else {
          const level = Math.min(storey, plan.storeys.length - 1),
            model = workshop?.cutaway(level, job.bare) ?? houseModel(house, plan, level, rgb(facadeOf(building)), true, job.bare),
            mesh: OpenHouseMesh = {
              id: building.id,
              parts: (building as { programme?: { workshopParts?: string[] } }).programme?.workshopParts,
              key: `${job.key}/${meshKey++}`,
              data: risen(model.data),
              count: model.count,
              x: model.centre.x,
              y: model.centre.y,
              radius: model.radius,
              corners: model.corners,
            };
          job.kept.set(job.key, mesh);
          ready.set(building.id, mesh);
        }
        waiting--;
        telling ||= window.setTimeout(tell, waiting ? 250 : 0);
      }
    };
    for (let k = 0; k < TOGETHER; k++) void next();
    // Those still being drawn keep what they show meanwhile.
    const here = new Set(found.map(({ building }) => building.id));
    for (const mesh of shown) if (here.has(mesh.id) && !ready.has(mesh.id) && waiting) ready.set(mesh.id, mesh);
    tell();
  }
  let meshKey = 0;
  function show(houses: OpenHouseMesh[]): void {
    const same = houses.length === shown.length && houses.every((house, i) => house === shown[i]);
    shown = houses;
    busy();
    if (same) return;
    state.client.openHouses(houses);
  }
  /** For the tests and the reader of the screen: the plans still being drawn. */
  const busy = (): void => {
    bar.setAttribute('aria-busy', String(waiting > 0));
    bar.dataset.houses = `${shown.length}/${shown.length + waiting}`;
  };
  const later = (): void => {
    if (!on) return;
    clearTimeout(timer);
    timer = window.setTimeout(look, REST_MS);
  };
  function toggle(next = !on): void {
    if (next === on) return;
    on = next;
    turn++;
    open = false;
    release?.();
    release = undefined;
    if (on) {
      // The camera tells its turns alone; the map tells every move, and another world.
      const turned = viewer.onCamera(() => (viewer.navigation() === 'walk' ? look() : later())),
        moved = (): void => {
          if (viewer.navigation() !== 'walk') later();
        };
      map.addEventListener('v2-map-view', moved);
      release = () => {
        turned();
        map.removeEventListener('v2-map-view', moved);
      };
      const view = viewer.getView();
      // From afar there is no room to see: the view comes down on the building nearest to its middle.
      if (view.scale < NEAR) {
        const [first] = near(view.cx, view.cy, Infinity);
        if (first) viewer.setView({ ...view, cx: first.at.x, cy: first.at.y, scale: SHOWN });
        else actions.toast(translate(M.noTown));
      }
      look();
    } else {
      clearTimeout(timer);
      show([]);
      sites = undefined;
      meshes = new WeakMap();
    }
    label();
    window.dispatchEvent(new Event(ROOFS_EVENT));
  }
  // Another map, or an edit of this one.
  const refresh = actions.refreshEntitySheet;
  actions.refreshEntitySheet = () => {
    refresh();
    later();
  };
  onLanguageChange(label);
  onUnitsChange(label);

  // ---- the button of the full interface, beside 3D
  const button = part('', () => toggle());
  button.id = 'roofs-off';
  document.querySelector('#view3d')?.after(button);
  const press = (): void => {
    button.textContent = translate(M.roofs);
    button.title = translate(M.roofsHelp);
    button.setAttribute('aria-pressed', String(on));
  };
  // A tabletop scene opens the houses that the map shows open.
  window.addEventListener(ROOFS_EVENT, () => {
    const inside = document.querySelector<HTMLInputElement>('#export-vtt-inside');
    if (!inside || inside.checked === on) return;
    inside.checked = on;
    inside.dispatchEvent(new Event('change', { bubbles: true }));
  });
  window.addEventListener(ROOFS_EVENT, press);
  onLanguageChange(press);
  press();

  const live: LiveRoofs = {
    get on() {
      return on;
    },
    toggle,
    count: () => ({ open: shown.length, waiting }),
    opened: () => (shown.length ? { storey, draws: Object.fromEntries(shown.map(({ id }) => [id, state.settings.interiors?.[id] ?? 0])) } : undefined),
  };
  tools.set(state, live);
  return live;
}
