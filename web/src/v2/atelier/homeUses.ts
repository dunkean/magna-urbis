/** The uses of a home. Its planner has already given every room a use that suits
 * its place, its size and its doors. Keep them, and change a room only when its
 * route crosses private quarters or when the household lacks something. */
import { polygonContains } from '../../gen/core/geom';
import type { PlanRoom, PlanStorey, RoomUse } from '../interiors/contract';
import { accessGraph, circulationRoom, serviceHost, servicePair, type AccessNode } from './accessGraph';
import type { Habitat } from './habitat';
import { outdoorAreas } from './courts';
import { common, sleeping, unsuitableNeighbours } from './roomRoles';
import type { AnnexUse } from './types';

interface Household {
  habitat: Habitat;
  fantasy: boolean;
  /** Services standing in the yard, which the house need not repeat. */
  yard: AnnexUse[];
}
type Wish = { kind: RoomUse; purpose?: string; area: [number, number] };
const wishes = {
  dormitory: { kind: 'dormitory', area: [14, 60] },
  bath: { kind: 'hall', purpose: 'bath', area: [5, 26] },
  study: { kind: 'parlour', purpose: 'study', area: [5, 26] },
  store: { kind: 'store', area: [3, 20] },
  parlour: { kind: 'parlour', area: [9, 40] },
  divination: { kind: 'parlour', purpose: 'divination', area: [8, 40] },
  reagents: { kind: 'store', purpose: 'reagents', area: [5, 30] },
} satisfies Record<string, Wish>;
// What a home can spare first when a kitchen or a bedroom is missing.
const spareOrder: RoomUse[] = ['store', 'workshop', 'servants', 'buttery', 'parlour', 'closet', 'chamber'];

function wished({ habitat, fantasy }: Household, rooms: number): Wish[] {
  const { communal, wealth, court, row } = habitat;
  const own = communal ? wishes.dormitory : wealth >= 0.72 ? (court ? wishes.bath : wishes.study) : row ? wishes.store : court ? wishes.parlour : undefined;
  return [...(own ? [own] : []), ...(fantasy ? [wishes.divination, ...(rooms >= 12 ? [wishes.reagents] : [])] : [])];
}

/** Storeys from the ground up. The first `kept` rooms of each are accepted and
 * never change. Returns the rooms given another use, floor by floor. */
export function settleHome(storeys: PlanStorey[], kept: number[], household: Household): number[][] {
  const before = storeys.map(s => s.rooms.map(r => r.kind + '/' + (r.purpose ?? '')));
  const { habitat, yard } = household;
  const fixed = (n: AccessNode) => n.index < (kept[n.level] ?? 0) || n.room.zone !== undefined;
  // A furnished plan is held to looser rules. Its yard is not surveyed, so any
  // outside door will do, and a bedroom may adjoin a service room.
  const strict = !!storeys[0].checkedAccess;
  const outdoor = (n: AccessNode) => !n.level && !strict && storeys[0].doors.some(d => d.rooms[0] === n.index && d.rooms[1] === null);
  const entry = (n: AccessNode) => !n.level && storeys[0].doors.some(d => d.front && d.rooms[0] === n.index);
  const hasStairs = (n: AccessNode) => storeys[n.level].stairs.some(f => polygonContains(n.room.outline, f.foot) || polygonContains(n.room.outline, f.head));
  const leaf = (n: AccessNode) => n.edges.size <= 1 && !hasStairs(n) && !entry(n);
  const served = (n: AccessNode) => Number.isFinite(n.depth) || !!serviceHost(n);
  const use = (room: PlanRoom, kind: RoomUse, purpose?: string) => {
    room.kind = kind;
    if (purpose) room.purpose = purpose;
    else delete room.purpose;
  };
  // Rooms are shared with the caller. Halls are public on a furnished plan too.
  const surveyed = storeys.map(s => ({ ...s, checkedAccess: true as const }));
  // Uses change here, walls and doors do not. Survey the yard once.
  const outside = storeys[0].doors.some(d => d.courtDoor) ? { outdoor: outdoorAreas(storeys[0]) } : undefined;
  const graph = () => accessGraph(surveyed, 0, outside).flat();
  // A through-room is shared by the whole household.
  const share = (n: AccessNode) => use(n.room, n.level ? 'landing' : n.room.area < 9 ? 'passage' : 'hall');

  for (const n of graph()) {
    if (fixed(n) || n.room.kind !== 'privy') continue;
    if ((n.level && !habitat.upperSanitation) || (yard.includes('privy') && n.room.area >= 2) || (habitat.indoorSanitation && !n.edges.size)) use(n.room, 'closet');
  }

  // Make one route whole at a time, sparing the kitchen as long as another
  // room can be crossed instead.
  const openRoute = (kitchens: boolean) =>
    graph().some(n => {
      if (fixed(n)) return false;
      if (strict && n.incompatible) {
        const service = sleeping(n.room) && [...n.edges].find(h => unsuitableNeighbours(n.room, h.room));
        if (!service) return false;
        if (!fixed(service) && ['store', 'buttery'].includes(service.room.kind)) use(service.room, 'closet');
        else use(n.room, 'store');
        return true;
      }
      // A loft of one room may open straight onto its stair.
      if (n.stairs && !common(n.room) && storeys[n.level].rooms.length > 1) {
        share(n);
        return true;
      }
      if (served(n) || outdoor(n)) return false;
      const host = [...n.edges].find(h => served(h) && !fixed(h) && (h.room.kind === 'kitchen') === kitchens);
      if (!host) return false;
      // A small room behind the kitchen is its larder. A larger one becomes
      // the kitchen, behind the shared room in front.
      if (kitchens && !circulationRoom(n.room)) {
        if (n.room.area < 9 || !leaf(n)) {
          use(n.room, 'store');
          return true;
        }
        use(n.room, 'kitchen');
      }
      share(host);
      return true;
    });
  for (let left = 2 * before.flat().length; left > 0 && (openRoute(false) || openRoute(true)); left--);

  let nodes = graph();
  // The entrance room is the hall, unless it is a mere porch before it.
  const main = (n: AccessNode) => Number(!n.level) * 2 + Number(entry(n) && n.room.area >= 9);
  const halls = nodes.filter(n => n.room.kind === 'hall' && !n.room.purpose).sort((a, b) => main(b) - main(a) || b.room.area - a.room.area);
  for (const n of halls.slice(1)) {
    if (fixed(n)) continue;
    if (!leaf(n)) use(n.room, n.level ? 'landing' : n.room.area < 16 ? 'passage' : 'hall');
    else if (n.level && n.room.area <= 55 && ![...n.edges].some(h => unsuitableNeighbours({ kind: 'chamber' }, h.room))) use(n.room, 'chamber');
    else use(n.room, 'parlour');
  }
  if (!nodes.some(n => !n.level && ['hall', 'parlour'].includes(n.room.kind))) {
    const room = nodes.find(n => entry(n) && !fixed(n) && !circulationRoom(n.room));
    if (room && room.room.area >= 8) use(room.room, 'hall');
  }

  nodes = graph();
  const rooms = nodes.filter(n => !circulationRoom(n.room) && n.room.kind !== 'privy');
  const count = (kind: RoomUse) => rooms.filter(n => n.room.kind === kind).length;
  const beds = () => rooms.filter(n => sleeping(n.room)).length;
  const spare = (kind: RoomUse, [least, most]: [number, number], ground: boolean, surplus: boolean) =>
    rooms
      .filter(n => {
        const { room } = n;
        if (fixed(n) || room.purpose || room.area < least || room.area > most || (ground && n.level) || !leaf(n) || !spareOrder.includes(room.kind)) return false;
        if (sleeping(room) ? beds() < (surplus ? 3 : 2) : surplus && count(room.kind) < 2) return false;
        return ![...n.edges].some(h => unsuitableNeighbours({ kind }, h.room)) && (!n.edges.size || [...n.edges].some(h => common(h.room) || servicePair({ ...room, kind }, h.room)));
      })
      .sort((a, b) => spareOrder.indexOf(a.room.kind) - spareOrder.indexOf(b.room.kind) || b.room.area - a.room.area)[0];
  if (rooms.length >= 3 && !count('kitchen') && !yard.includes('kitchen')) {
    const kitchen = spare('kitchen', [5, 40], true, false);
    if (kitchen) use(kitchen.room, 'kitchen');
  }
  if (!beds() && !yard.includes('chamber')) {
    const bedroom = spare('chamber', [5, 55], false, false);
    if (bedroom) use(bedroom.room, 'chamber');
  }
  if (rooms.length >= 5)
    for (const { kind, purpose, area } of wished(household, rooms.length)) {
      if (rooms.some(n => (purpose ? n.room.purpose === purpose : n.room.kind === kind))) continue;
      const room = spare(kind, area, kind === 'store', true);
      if (room) use(room.room, kind, purpose);
    }
  return storeys.map((s, i) => s.rooms.flatMap((r, j) => (r.kind + '/' + (r.purpose ?? '') === before[i][j] ? [] : [j])));
}
