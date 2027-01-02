/** What the planner needs to know of a building of the map, or of one drawn in the building window. */
import type { World } from '../../gen/types';
import type { PlacedBuilding, PlacementBatch } from '../../../../rust/bridge/urbanArchitecture';
import { polygonArea, polygonContains } from '../../gen/core/geom';
import { readMassing } from '../../render/cityMassing';
import { houseLayout, houseRecord, sideLayouts } from '../../render/houseTypes';
import { ranges } from './courtRanges';
import { farmId } from '../../render/farmTrees';
import { farmPlacedBuildings, placeholderPlacedBuildings } from '../../render/farmRoofs';
import { activityScene } from '../activitySites';
import { nativeCityRecords } from '../nativeProducts';
import { editedNativeCities } from '../nativeSceneEdits';
import { townUrban } from '../edits';
import { ringCentroid } from '../buildingPlacement';
import type { TownHit } from '../entityPick';
import { isRoofless, rampartBuildings } from './ramparts';
import type { InteriorCard, Point } from './contract';
import { familyOf, isSite } from './families';
import { outsideOf } from './outside';
import { streetFront } from './streetDoor';
import { houseKey } from '../../render/buildingPalette';

export type Home = Pick<PlacedBuilding, 'id' | 'footprint'> & { entrance?: Point; programme?: unknown; cartographic?: PlacedBuilding['cartographic']; culture?: { culture: string } };
/** A building to open: what the planner reads, and the heights its walls are drawn with. */
export interface House {
  card: InteriorCard;
  /** The document of a building drawn in the workshop, and where the map shows it. */
  atelier?: import('../standaloneBuildings').StandaloneBuilding['atelier'];
  frame?: { center: Point; angle: number };
  /** Height (m) of the walls of each body, up to its roof. */
  eaves: number[];
  /** Walls that hold no room, drawn full. */
  solids?: import('./outside').Solid[];
  /** What it covers on the map, courts left out. */
  footprint: Home['footprint'];
}

type Box = [number, number, number, number];
const boxOf = (ring: readonly Point[]): Box => [Math.min(...ring.map(p => p.x)), Math.min(...ring.map(p => p.y)), Math.max(...ring.map(p => p.x)), Math.max(...ring.map(p => p.y))];
const meet = (a: Box, b: Box, pad: number): boolean => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;
/** The middle of the longest wall, a step outside, away from the neighbours. */
function doorstep(rings: readonly Point[][], neighbours: readonly Point[][]): Point {
  const walls = rings.flatMap(ring => {
    const out = polygonArea(ring) > 0 ? 1 : -1;
    return ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length],
        length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { length, at: { x: (a.x + b.x) / 2 + ((b.y - a.y) / length) * out, y: (a.y + b.y) / 2 - ((b.x - a.x) / length) * out } };
    });
  });
  walls.sort((a, b) => b.length - a.length);
  return (walls.find(({ at }) => ![...rings, ...neighbours].some(ring => polygonContains(ring, at))) ?? walls[0]).at;
}

/** `floors`: of a building that does not say it itself. */
export function houseOf(home: Home, role: string, neighbours: Point[][] = [], floors = 1, height?: number): House | undefined {
  const massing = readMassing(home.programme, home.footprint, home.id),
    bodies: InteriorCard['bodies'] = [],
    eaves: number[] = [];
  home.footprint.forEach(({ outer, holes = [] }, i) => {
    if (outer.length < 3) return;
    const levels = Math.max(1, Math.round(massing?.[i]?.floors ?? floors)),
      eave = massing?.[i]?.eave_m ?? height ?? levels * 2.8,
      parts = ranges({ outer, holes });
    for (const { outer: outline } of parts) {
      bodies.push({ outline: outline.map(({ x, y }) => ({ x, y })), floors: levels, eave: massing?.[i]?.eave_m ?? height });
      eaves.push(Math.max(2.2 * levels, eave));
    }
  });
  if (!bodies.length) return;
  const entrance =
    home.entrance && Number.isFinite(home.entrance.x) && Number.isFinite(home.entrance.y)
      ? home.entrance
      : doorstep(
          bodies.map(body => body.outline),
          neighbours,
        );
  return { card: { id: home.id, role, culture: home.culture?.culture, bodies, entrance: { x: entrance.x, y: entrance.y }, neighbours }, eaves, footprint: home.footprint };
}

const around = (rings: readonly Point[][], others: Iterable<readonly Point[]>): Point[][] => {
  const boxes = rings.map(boxOf);
  // A yard, a pen or a platform that holds the house is not a wall beside it.
  return [...others].filter(ring => ring.length > 2 && boxes.some(box => meet(box, boxOf(ring), 1)) && !rings.some(own => polygonContains(ring as Point[], ringCentroid(own)))).map(ring => ring.map(({ x, y }) => ({ x, y })));
};

const byFunction = (purpose?: string): string => {
  switch (purpose) {
    case 'house':
    case 'domestic':
      return 'dwelling.house';
    case 'mixed':
      return 'dwelling.shop';
    case 'workshop':
      return 'craft.workshop';
    case 'outbuilding':
    case 'warehouse':
      return 'storage.barn';
    case 'open_space':
      return 'open.common';
    case 'religious':
      return 'worship.temple';
    case 'defensive':
      return 'defence.tower';
    case 'market':
      return 'commerce.market';
    default:
      return purpose?.includes('.') ? purpose : 'civic.hall';
  }
};
interface Described {
  /** `use`: of a building of a real town, which has no programme of ours. */
  programme?: { role?: string | null; use?: string; archetype?: string; state?: string };
  sitePart?: { use?: string; installation?: boolean };
  function?: string;
  variant_id?: string;
}
export function roleOf(building: object): string {
  const { programme, sitePart, function: purpose, variant_id } = building as Described;
  if (programme?.state === 'ruined' || programme?.state === 'abandoned') return 'ruin';
  if (programme?.role?.endsWith('.ruin') || programme?.role?.endsWith('.abandoned')) return programme.role;
  const use = sitePart?.use || (programme?.role === 'craft.activity' && programme.archetype) || (['platform', 'threshing-floor', 'fence', 'wall', 'hedge', 'bank'].includes(variant_id ?? '') ? variant_id : undefined);
  if (use) return use.includes('.') ? use : 'rural.' + use;
  return programme?.role || programme?.use || (programme?.use === '' ? 'rural.wall' : byFunction(purpose));
}

/** Only an actual roof may be replaced on the map or battlemap. */
export const hasRoof = (b: PlacedBuilding): boolean => b.function !== 'open_space' && !isRoofless(b) && !(b as Described).sitePart?.installation && !isSite(familyOf(roleOf(b)));

const lone = new WeakMap<object, { key: unknown[]; list: PlacedBuilding[] }>();
/** The buildings that are not on the lots of a town: farms, mills and other sites, the houses that stand for a place not built yet, the towers and gates of the walls. */
export function loneBuildings(world: World): PlacedBuilding[] {
  const farms = world.landuse?.farmsteads,
    key = [farms, activityScene(world), placeholderPlacedBuildings(world), nativeCityRecords(world)],
    held = lone.get(world);
  if (held && key.every((part, i) => part === held.key[i])) return held.list;
  const ruins = new Set(farms?.filter(f => f.tags?.includes('ruin')).map(farmId));
  const farmParts = farms?.length ? farmPlacedBuildings(farms, () => 0) : [];
  // The standalone ruin flag lives on the farm record, outside the massing.
  for (const part of farmParts) if (ruins.has(part.parcel_id)) Object.assign(part, { sitePart: { use: 'ruin' } });
  const list: PlacedBuilding[] = [...farmParts, ...((key[1] as PlacementBatch | undefined)?.buildings ?? []), ...((key[2] as PlacedBuilding[] | undefined) ?? []), ...rampartBuildings(world)];
  lone.set(world, { key, list });
  return list;
}
/** The buildings of a town as the map shows them: with the houses moved, copied, resized or given other storeys. */
export function shownScene(world: World, town: string): PlacementBatch | undefined {
  const records = nativeCityRecords(world),
    city = records?.[town];
  return city && editedNativeCities(world, [city], records)[0].scene;
}
/** The building of the 3D town that a building of the map stands for. */
export function placedAt(scene: PlacementBatch | undefined, b: TownHit['building'] & { nativeId?: string }): PlacedBuilding | undefined {
  const own = b.nativeId && scene?.buildings.find(building => building.id === b.nativeId);
  if (own || !scene) return own || undefined;
  // A copy has an identity of its own: it is known by where it stands.
  const at = ringCentroid(b.poly);
  return scene.buildings.find(building =>
    building.footprint.some(({ outer }) => {
      const c = ringCentroid(outer);
      return Math.hypot(c.x - at.x, c.y - at.y) < 0.1;
    }),
  );
}

/** A town without a placement scene has no persistent building id. The card id is both the
 * planner seed and the saved draw key. An array slot can belong to a different house after a rebuild.
 * Keep each ring independent of the starting corner and winding, at map edit precision (mm). */
function ringKey(ring: readonly Point[]): string {
  const points = ring.map(p => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`);
  if (points.length > 1 && points[0] === points[points.length - 1]) points.pop();
  let first = 0;
  for (let i = 1; i < points.length; i++) if (points[i] < points[first]) first = i;
  const ordered = points.slice(first).concat(points.slice(0, first));
  if (ordered.length > 2 && ordered[1] > ordered[ordered.length - 1]) return [ordered[0], ...ordered.slice(1).reverse()].join(';');
  return ordered.join(';');
}

/** The building of a town under a click. */
export function houseAt(world: World, hit: TownHit): House | undefined {
  const b = hit.building as TownHit['building'] & { nativeId?: string },
    height = b.height && b.roof !== 'flat' ? b.height * 0.65 : b.height,
    scene = shownScene(world, hit.settlement),
    placed = placedAt(scene, b);
  if (placed) return placedHouse(placed, scene!.buildings, b.storeys, height);
  const role = b.historicalCondition === 'ruined' || b.historicalCondition === 'partial-ruin' ? 'ruin' : b.arch?.includes('.') ? b.arch : b.kind.includes('.') ? b.kind : b.roof === 'none' ? 'open.common' : byFunction(b.kind);
  const footprint = [{ outer: b.poly, holes: b.courtyards ?? [] }],
    neighbours = around(
      [b.poly],
      (townUrban(world, hit.settlement)?.buildings ?? []).filter(other => other !== b).map(other => other.poly),
    );
  const id = 'outline:' + JSON.stringify([hit.settlement, role, ringKey(b.poly), ...(b.courtyards ?? []).map(ringKey).sort()]);
  return houseOf({ id, footprint, entrance: undefined, culture: { culture: world.settlements?.find(place => place.key === hit.settlement)?.culture ?? '' } }, role, neighbours, b.storeys ?? 1, height);
}
/** A documented house gives the planner the street wall it is drawn with, and the trade that fills its rooms. */
function typedCard(card: InteriorCard, placed: PlacedBuilding): boolean {
  const record = houseRecord(placed)?.record,
    layout = record && houseLayout(record, card.culture ?? '', houseKey(placed)),
    door = layout?.openings.find(o => o.kind === 'door' || o.kind === 'portal');
  if (!record || !layout || !door) return false;
  const [ax, ay, bx, by] = record.edge,
    t = 0.5 + door.x / layout.width;
  card.role = layout.trade.plan ?? (record.shop ? 'dwelling.shop' : card.role);
  card.entrance = { x: ax + (bx - ax) * t, y: ay + (by - ay) * t };
  card.front = {
    edge: [
      { x: ax, y: ay },
      { x: bx, y: by },
    ],
    insets: layout.insets,
    walk: !!record.walk,
    openings: layout.openings.filter(o => o.floor < record.floors).map(({ kind, floor, x, width }) => ({ kind, floor, x, width })),
    stacks: (record.stacks ?? []).map(([x, y]) => ({ x, y })),
    fires: (record.fires ?? []).map(([x, y]) => ({ x, y })),
    sides: sideLayouts(layout, card.culture ?? '', houseKey(placed)).map(({ record: { edge, floors }, openings }) => ({
      edge: [
        { x: edge[0], y: edge[1] },
        { x: edge[2], y: edge[3] },
      ],
      openings: openings.filter(o => o.floor < floors).map(({ floor, x, width }) => ({ floor, x, width })),
    })),
    units: record.units ?? 1,
    attic: layout.attic && { ...layout.attic, lights: layout.openings.filter(o => o.floor >= record.floors).map(({ kind, floor, x, width, behind, bay }) => ({ kind, level: floor - record.floors, x, width, behind, bay })) },
  };
  return true;
}
/** `others`: the buildings of the same town. `floors` and `height` (m, of the walls) serve a building that does not say its own. */
export function placedHouse(placed: PlacedBuilding, others: readonly PlacedBuilding[], floors?: number, height?: number): House | undefined {
  const role = roleOf(placed);
  const rings = placed.footprint.map(shape => shape.outer),
    walls = function* () {
      for (const other of others) if (other !== placed && other.function !== 'open_space') for (const shape of other.footprint) yield shape.outer;
    };
  // The import knows no door.
  const doorless = (placed as Described).programme?.use !== undefined;
  const neighbours = around(rings, walls());
  const front = streetFront(placed, neighbours);
  const house = houseOf({ ...placed, entrance: front ?? (doorless ? undefined : placed.entrance) }, role, neighbours, floors, height);
  if (!house) return undefined;
  const typed = typedCard(house.card, placed),
    drawn = (placed as { programme?: { workshop?: House['atelier']; workshopFrame?: House['frame'] } }).programme;
  if (drawn?.workshop) return Object.assign(house, { atelier: drawn.workshop, frame: drawn.workshopFrame });
  const seen = isSite(familyOf(house.card.role)) ? undefined : outsideOf(placed, typed ? house.card : undefined);
  if (seen) {
    Object.assign(house.card, { outside: seen.outside, bodies: seen.bodies });
    // A house drawn as a shape has the walls of the shape, not those of its record.
    if (seen.eaves.length) {
      house.eaves = seen.eaves;
      house.solids = seen.solids;
      delete house.card.front;
    }
  } else if (!typed && front) house.card.facadeWidth = front.width;
  return house;
}
