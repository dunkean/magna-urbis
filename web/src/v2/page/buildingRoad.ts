import { getLanguage, translate } from '../i18n';
import { editableRuralRoads } from '../ruralRoadEditing';
import { editableUrbanRoads } from '../urbanRoadEditing';
import { roadOverridesOn } from '../roadOverrides';
import { roadMap } from '../roadMap';
/**
 * The road of a building placed by hand: a small choice after placing it (road, path or nothing), the last answer
 * offered first. The road is an ordinary drawn road of the map (`draw:<building>`): it can be edited like the others,
 * follows the building when it moves and leaves with it.
 */
import type { PageActions, PageState } from './contract';
import type { Polyline, Vec2, World } from '../../gen/types';
import { editFeedback } from '../editFeedback';
import type { V2Settings } from '../contracts';
import { registerTexts } from '../editTexts';
import { setText } from '../i18n';
import { addRoad, deleteRoads, nearestOnPolyline, roadClassOf } from '../networkEdits';
import { placedEntrance, standaloneBuildingsOf, type StandaloneBuilding } from '../standaloneBuildings';
import { endAtFirstRoad, withRoadRouter } from '../townRoads';
import { editHistoryOf } from './editHistory';
import { saveStandalone } from './standalonePlacement';

export type BuildingRoad = 'road' | 'path' | 'none';
const CHOICES: Record<BuildingRoad, string> = { road: 'Road', path: 'Path', none: 'No road' };
const NO_WAY = 'No road or path can reach this building.';
registerTexts(['Link this building to the nearest road?', 'The map changed meanwhile. Try again.', 'Close', 'The road follows the building when it moves.', NO_WAY, ...Object.values(CHOICES)]);

const MEMORY = 'magna.building-road';
export function lastBuildingRoad(): BuildingRoad {
  try {
    const kept = localStorage.getItem(MEMORY);
    return kept === 'road' || kept === 'none' ? kept : 'path';
  } catch {
    return 'path';
  }
}
const remember = (choice: BuildingRoad): void => {
  try {
    localStorage.setItem(MEMORY, choice);
  } catch {
    // Private windows refuse storage: the question starts from its default there.
  }
};

/** The nearest point of the road network, streets included; `ways`: others that lead there (the drives of farms). */
export function nearestRoad(world: World, from: Vec2, ways: readonly Polyline[] = []): Vec2 | undefined {
  let best: Vec2 | undefined,
    near = Infinity;
  for (const path of [...(world.roads ?? []).map(road => road.path), ...ways]) {
    if (path.length < 2) continue;
    const hit = nearestOnPolyline(path, from);
    if (hit.distance < near) [best, near] = [{ x: hit.point.x, y: hit.point.y }, hit.distance];
  }
  return best;
}
/** The course from a door to the nearest road, ending on the first road met; nothing when no land route exists. */
export async function wayToRoad(settings: V2Settings, world: World, from: Vec2, cls: 'local' | 'track', ways: readonly Polyline[] = []): Promise<Polyline | undefined> {
  const target = nearestRoad(world, from, ways);
  if (!target) return undefined;
  const distance = (p: Vec2) => Math.hypot(p.x - from.x, p.y - from.y);
  if (distance(target) < 3) return [from, target];
  return withRoadRouter(settings, async route => {
    const targets = [target];
    for (const point of targets) {
      try {
        const { path } = await route(world, [from, point], cls);
        if (path.length > 1) return endAtFirstRoad(world, { center: from, radius: 6 }, path, 4);
      } catch (e) {
        // Only a failed route can be cured by another destination. Worker
        // and data errors must be reported instead of being called an island.
        if (!/unreachable|route could be found|cannot reach|no path|no route|water|steep|cross|tunnel|slope|blocked/i.test(String(e))) throw e;
      }
      if (point !== target) continue;
      const near = [...(world.roads ?? []).map(r => r.path), ...ways]
        .filter(p => p.length > 1)
        .map(p => nearestOnPolyline(p, from))
        .sort((a, b) => a.distance - b.distance);
      for (const { point: p, distance: d } of near) {
        if (targets.length >= 5 || d > Math.max(120, distance(target) * 3)) break;
        if (targets.every(q => Math.hypot(q.x - p.x, q.y - p.y) > 8)) targets.push({ x: p.x, y: p.y });
      }
    }
    return undefined;
  });
}

const sourceOf = (id: string): string => `draw:${id}`;
/** The map and the recipe without the road of building `id`. */
export function withoutBuildingRoad(settings: V2Settings, world: World, id: string): World {
  const source = sourceOf(id),
    own = (world.roads ?? []).flatMap((road, i) => (road.editorSource === source && !road.urban ? [i] : []));
  if (settings.roadOverrides?.routes?.[source]) {
    const { [source]: _gone, ...routes } = settings.roadOverrides.routes,
      { routes: _routes, ...rest } = settings.roadOverrides;
    const next = Object.keys(routes).length ? { ...rest, routes } : rest;
    if (Object.keys(next).some(key => key !== 'on')) settings.roadOverrides = next;
    else delete settings.roadOverrides;
  }
  return own.length ? deleteRoads(world, own) : world;
}
/** The map with the road the building asks for, laid again from its door. */
export async function withBuildingRoad(state: PageState, actions: PageActions, world: World, building: StandaloneBuilding): Promise<World> {
  const bare = withoutBuildingRoad(state.settings, world, building.id);
  if (!building.road) return bare;
  // Generated streets and farm drives are not necessarily in world.roads.
  // Read them from the editor graph, without committing its temporary roads.
  const network = editableUrbanRoads(editableRuralRoads(bare));
  const nativePaths = new Set((bare.roads ?? []).map(r => r.path));
  const ways = network === bare ? [] : (network.roads ?? []).filter(r => !nativePaths.has(r.path)).map(r => r.path);
  const cls = building.road === 'road' ? 'local' : 'track',
    path = await editFeedback.update('roads', () => wayToRoad(state.settings, bare, placedEntrance(building) ?? building.center, cls, ways));
  if (!path) {
    if (!ways.length && !bare.roads?.length) throw Error(getLanguage() === 'fr' ? 'Aucune route sur la carte. Tracez d’abord une route.' : 'Draw a road on the map first.');
    throw Error(translate(NO_WAY));
  }
  const source = sourceOf(building.id),
    { world: next } = addRoad(bare, path, { snap: Math.min(5, Math.hypot(path[0].x - path.at(-1)!.x, path[0].y - path.at(-1)!.y) * 0.35), cls, editorSource: source }),
    pieces = (next.roads ?? []).flatMap((road, i) => (road.editorSource === source ? [{ path: road.path, width: road.width, cls: roadClassOf(next, i) }] : []));
  if (pieces.length) {
    const previous = roadOverridesOn(world, state.settings.roadOverrides);
    state.settings.roadOverrides = { ...previous, on: roadMap(world), routes: { ...previous?.routes, [source]: pieces } };
  }
  return next;
}

/** The three answers for the placed building `id`, the one in force pressed. Returns its clean-up. */
export function mountBuildingRoadChoice(host: HTMLElement, state: PageState, actions: PageActions, id: string, answered?: () => void): () => void {
  const root = document.createElement('div'),
    question = document.createElement('p'),
    row = document.createElement('div'),
    building = (): StandaloneBuilding | undefined => standaloneBuildingsOf(state.settings).find(b => b.id === id);
  root.className = 'building-road-choice';
  question.className = 'hint';
  question.style.margin = '0 0 6px';
  setText(question, 'Link this building to the nearest road?');
  row.style.cssText = 'display:flex;gap:6px';
  row.setAttribute('role', 'group');
  const buttons = (Object.keys(CHOICES) as BuildingRoad[]).map(choice => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.buildingRoad = choice;
    setText(button, CHOICES[choice]);
    if (choice !== 'none') button.title = 'The road follows the building when it moves.';
    button.onclick = async () => {
      const now = building();
      if (!now || state.busy) return;
      remember(choice);
      const { road: _road, ...rest } = now;
      buttons.forEach(node => (node.disabled = true));
      const done = choice === (now.road ?? 'none') || (await saveStandalone(state, actions, choice === 'none' ? rest : { ...rest, road: choice }));
      buttons.forEach(node => (node.disabled = false));
      sync();
      if (done) answered?.();
    };
    return button;
  });
  function sync(): void {
    const road = building()?.road,
      offered = road ?? lastBuildingRoad();
    for (const button of buttons) {
      button.className = button.dataset.buildingRoad === offered ? 'primary small' : 'small';
      button.setAttribute('aria-pressed', String(button.dataset.buildingRoad === (road ?? 'none')));
    }
  }
  sync();
  row.append(...buttons);
  root.append(question, row);
  host.append(root);
  return () => root.remove();
}

let asked: (() => void) | undefined;
/** The question on the map after placing a building; any other tool or an answer closes it, nothing waits for it. */
export function askBuildingRoad(state: PageState, actions: PageActions, id: string): void {
  asked?.();
  const host = document.createElement('div'),
    close = document.createElement('button');
  host.dataset.buildingRoadQuestion = '';
  host.className = 'glass';
  host.style.cssText = 'position:absolute;z-index:60;width:max-content;max-width:280px;padding:10px 34px 10px 12px;border-radius:10px';
  close.type = 'button';
  close.className = 'quiet small';
  close.textContent = '×';
  close.style.cssText = 'position:absolute;right:4px;top:4px';
  setTimeout(() => close.setAttribute('aria-label', 'Close'));
  let unlisten: (() => void) | undefined;
  const shut = (): void => {
    host.remove();
    window.removeEventListener('v2-edit-mode', onMode);
    unlisten?.();
    if (asked === shut) asked = undefined;
  };
  /** The building was taken back: nothing left to link. */
  const onMap = (): void => {
    if (!standaloneBuildingsOf(state.settings).some(b => b.id === id)) shut();
  };
  const onMode = (event: Event): void => {
    if ((event as CustomEvent<string>).detail !== 'busy') shut();
  };
  close.onclick = shut;
  host.append(close);
  mountBuildingRoadChoice(host, state, actions, id, shut);
  const map = document.querySelector<HTMLElement>('#map'),
    building = standaloneBuildingsOf(state.settings).find(b => b.id === id),
    at: [number, number] = [0, 0];
  if (!map || !building || !state.client.viewer.projection().project(building.center.x, building.center.y, at)) return;
  map.parentElement!.append(host);
  // Beside the building, inside the map.
  host.style.left = `${map.offsetLeft + Math.max(8, Math.min(map.clientWidth - host.offsetWidth - 8, at[0] - host.offsetWidth / 2))}px`;
  host.style.top = `${map.offsetTop + Math.max(8, Math.min(map.clientHeight - host.offsetHeight - 8, at[1] + 28))}px`;
  // The placement that just ended still tells its own mode.
  setTimeout(() => window.addEventListener('v2-edit-mode', onMode));
  unlisten = editHistoryOf(state)?.onChange(onMap);
  asked = shut;
}
