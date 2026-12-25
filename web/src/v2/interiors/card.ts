/** What the planner needs to know of a building of the map, or of one drawn in the building window. */
import type { World } from '../../gen/types';
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { polygonArea, polygonContains } from '../../gen/core/geom';
import { readMassing } from '../../render/cityMassing';
import { orientedBox } from '../../render/city3d/roofGeometry';
import { nativeCityRecords } from '../nativeProducts';
import { townUrban } from '../edits';
import type { TownHit } from '../entityPick';
import type { InteriorCard, Point } from './contract';

/** Uses that have a table of rooms (rust/crates/interiors/src/recipes.rs). */
const PLANNED = /^(dwelling|craft)\.|\b(inn|tavern|alehouse)\b/;
/** Left closed: nobody lives in a ruin, and a kiln is all fire. */
const CLOSED = /\.(ruin|abandoned|kiln)$/;
export const hasInterior = (role: string): boolean => PLANNED.test(role) && !CLOSED.test(role);

export type Home = Pick<PlacedBuilding, 'id' | 'footprint' | 'entrance'> & { programme?: unknown; cartographic?: PlacedBuilding['cartographic'] };
/** A building to open: what the planner reads, and the heights its walls are drawn with. */
export interface House {
  card: InteriorCard;
  /** Height (m) of the walls of each body, up to its roof. */
  eaves: number[];
  /** What it covers on the map, courts left out. */
  footprint: Home['footprint'];
}

type Box = [number, number, number, number];
const boxOf = (ring: readonly Point[]): Box => [Math.min(...ring.map(p => p.x)), Math.min(...ring.map(p => p.y)), Math.max(...ring.map(p => p.x)), Math.max(...ring.map(p => p.y))];
const meet = (a: Box, b: Box, pad: number): boolean => a[0] < b[2] + pad && a[2] > b[0] - pad && a[1] < b[3] + pad && a[3] > b[1] - pad;
/** The part of a ring on one side of a line: `n` · p <= d. */
function side(ring: readonly Point[], n: Point, d: number): Point[] {
  const out: Point[] = [],
    over = (p: Point): number => p.x * n.x + p.y * n.y - d;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length],
      [s, t] = [over(a), over(b)];
    if (s <= 0) out.push(a);
    if (s < 0 !== t < 0 && s !== t) out.push({ x: a.x + ((b.x - a.x) * s) / (s - t), y: a.y + ((b.y - a.y) * s) / (s - t) });
  });
  return out;
}
/** A house around its court, as four ranges. */
function ranges(outer: Point[], court: readonly Point[]): Point[][] {
  const box = orientedBox([...court]);
  if (!box) return [outer];
  const { axis } = box,
    across = { x: -axis.y, y: axis.x },
    span = (n: Point): [number, number] => [Math.min(...court.map(p => p.x * n.x + p.y * n.y)), Math.max(...court.map(p => p.x * n.x + p.y * n.y))],
    back = (n: Point): Point => ({ x: -n.x, y: -n.y }),
    [u0, u1] = span(axis),
    [v0, v1] = span(across),
    middle = side(side(outer, axis, u1), back(axis), -u0);
  return [side(outer, axis, u0), side(outer, back(axis), -u1), side(middle, across, v0), side(middle, back(across), -v1)].filter(ring => ring.length > 2 && Math.abs(polygonArea(ring)) > 4);
}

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
  home.footprint.forEach(({ outer, holes }, i) => {
    if (outer.length < 3) return;
    const levels = Math.max(1, Math.round(massing?.[i]?.floors ?? floors)),
      eave = massing?.[i]?.eave_m ?? height ?? levels * 2.8,
      court = [...holes].sort((a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a)))[0];
    for (const outline of court && Math.abs(polygonArea(court)) > 4 ? ranges(outer, court) : [outer]) {
      bodies.push({ outline: outline.map(({ x, y }) => ({ x, y })), floors: levels });
      eaves.push(Math.max(2.2 * levels, eave));
    }
  });
  if (!bodies.length) return;
  const entrance =
    home.entrance ??
    doorstep(
      bodies.map(body => body.outline),
      neighbours,
    );
  return { card: { id: home.id, role, bodies, entrance: { x: entrance.x, y: entrance.y }, neighbours }, eaves, footprint: home.footprint };
}

const around = (rings: readonly Point[][], others: Iterable<readonly Point[]>): Point[][] => {
  const boxes = rings.map(boxOf);
  return [...others].filter(ring => ring.length > 2 && boxes.some(box => meet(box, boxOf(ring), 1))).map(ring => ring.map(({ x, y }) => ({ x, y })));
};

export const roleOf = (building: object): string => (building as { programme?: { role?: string | null } }).programme?.role ?? '';

/** The building of a town under a click; undefined for a use without rooms yet. */
export function houseAt(world: World, hit: TownHit): House | undefined {
  const b = hit.building as TownHit['building'] & { nativeId?: string },
    scene = b.nativeId ? nativeCityRecords(world)?.[hit.settlement]?.scene : undefined,
    placed = scene?.buildings.find(building => building.id === b.nativeId);
  if (placed) return placedHouse(placed, scene!.buildings);
  // Imported towns say little of a building: a house, unless it is a shed.
  const role = b.kind === 'house' || b.kind === 'domestic' ? 'dwelling.house' : b.kind === 'mixed' ? 'dwelling.shop' : b.kind === 'workshop' ? 'craft.workshop' : '';
  if (!hasInterior(role)) return;
  const footprint = [{ outer: b.poly, holes: b.courtyards ?? [] }],
    neighbours = around(
      [b.poly],
      (townUrban(world, hit.settlement)?.buildings ?? []).filter(other => other !== b).map(other => other.poly),
    ),
    height = b.height && b.roof !== 'flat' ? b.height * 0.65 : b.height;
  return houseOf({ id: `${hit.settlement}:${hit.index}`, footprint, entrance: undefined as unknown as Point }, role, neighbours, b.storeys ?? 1, height);
}
/** `others`: the buildings of the same town. */
export function placedHouse(placed: PlacedBuilding, others: readonly PlacedBuilding[]): House | undefined {
  const role = roleOf(placed);
  if (!hasInterior(role)) return;
  const rings = placed.footprint.map(shape => shape.outer),
    walls = function* () {
      for (const other of others) if (other !== placed && other.function !== 'open_space') for (const shape of other.footprint) yield shape.outer;
    };
  return houseOf(placed, role, around(rings, walls()));
}
