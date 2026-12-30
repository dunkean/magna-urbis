import { polygonArea, polygonContains } from '../../gen/core/geom';
import type { PlanDoor, PlanFitting, RoomUse } from '../interiors/contract';
import { alongWall, stretches, wallsOf, type Wall } from '../interiors/walls';
import { roomSides } from './editGeometry';
import { near } from './planStairs';
import type { PlanStorey } from './types';

export const isPassage = (kind: RoomUse): boolean => kind === 'passage' || kind === 'landing' || kind === 'gallery';

interface SharedWall {
  wall: Wall;
  rooms: [number, number];
}

/** A flight repeated up a stack of wings can block the same sole junction
 * on every floor. Install only the passage-to-passage doors now. Room doors
 * are still free to move once the shafts have been placed. */
export function reserveJunctions(s: PlanStorey) {
  if (s.rooms.filter(r => isPassage(r.kind)).length < 2) return;
  const junctions = wallsOf(s).filter(w => !w.outer && !w.loose &&
    roomSides(s.rooms, w).every(i => i >= 0 && isPassage(s.rooms[i].kind)));
  if (junctions.length) connectPassages(s, junctions, true, () => {}, []);
}

/** Put circulation on the actual partitions before repairing general room access. */
export function connectPassages(s: PlanStorey, walls: Wall[], preserve: boolean, join: (a: number, b: number) => void, openZones: [number, number][]): void {
  const passage = (i: number): boolean => isPassage(s.rooms[i].kind);
  const pairs = new Map<string, SharedWall[]>();
  for (const w of walls) {
    if (w.outer || w.loose) continue;
    const [a, b] = roomSides(s.rooms, w);
    if (a < 0 || b < 0) continue;
    const key = `${Math.min(a, b)}/${Math.max(a, b)}`;
    const edge: SharedWall = { wall: w, rooms: [a, b] };
    const group = pairs.get(key);
    if (group) group.push(edge);
    else pairs.set(key, [edge]);
  }
  const adjacent = s.rooms.map((): SharedWall[][] => []);
  for (const edges of pairs.values()) {
    const [a, b] = edges[0].rooms;
    adjacent[a].push(edges);
    adjacent[b].push(edges);
  }
  const groups = s.rooms.map((_, i) => i);
  const link = (a: number, b: number): void => {
    const from = groups[b],
      to = groups[a];
    if (from !== to)
      groups.forEach((g, i) => {
        if (g === from) groups[i] = to;
      });
    join(a, b);
  };
  for (const [a, b] of openZones) if (passage(a) && passage(b)) link(a, b);
  const doorOn = ({ wall }: SharedWall): PlanDoor | undefined => wall.openings.find(opening => opening.door)?.door;
  const blocked = [...s.stairs, ...s.hearths];
  const inRoom = (item: PlanFitting, i: number): boolean => item.outline.some(p => polygonContains(s.rooms[i].outline, p));
  const findDoor = (edges: SharedWall[], displace: boolean, vestibule?: number): { edge: SharedWall; door: PlanDoor } | undefined => {
    for (const edge of edges) {
      const door = doorOn(edge);
      if (door) return { edge, door };
    }
    for (const edge of edges) {
      const { wall, rooms } = edge;
      for (const [from, to] of stretches(wall, () => true)) {
        const width = Math.min(0.9, to - from - 0.2);
        if (width < 0.6 - 1e-8) continue;
        const first = from + width / 2 + 0.1,
          last = to - width / 2 - 0.1;
        const steps = Math.ceil((last - first) / 0.25);
        const stops = [(from + to) / 2, ...Array.from({ length: steps + 1 }, (_, i) => first + ((last - first) * i) / Math.max(1, steps))];
        for (const pos of stops) {
          const at = alongWall(wall, pos);
          if (blocked.some(item => near(item.outline, at, width / 2 + 0.35))) continue;
          if (s.furniture?.some(item => near(item.outline, at, 0.9) && (item.pinned || (!displace && (vestibule === undefined || !inRoom(item, vestibule)))))) continue;
          return { edge, door: { at, along: wall.along, width, rooms, front: false } };
        }
      }
    }
  };
  const place = ({ edge, door }: NonNullable<ReturnType<typeof findDoor>>): void => {
    if (doorOn(edge)) return;
    s.doors.push(door);
    const { wall } = edge;
    const center = (door.at.x - wall.a.x) * door.along.x + (door.at.y - wall.a.y) * door.along.y;
    wall.openings.push({ from: center - door.width / 2, to: center + door.width / 2, door });
    wall.openings.sort((a, b) => a.from - b.from);
    if (s.furniture) s.furniture = s.furniture.filter(item => !near(item.outline, door.at, 0.9));
  };
  const choose = (edges: SharedWall[]) => findDoor(edges, false) ?? (preserve ? undefined : findDoor(edges, true));

  // Each pair needs its own opening, even when another route already connects it.
  for (const edges of pairs.values()) {
    const [a, b] = edges[0].rooms;
    if (!passage(a) || !passage(b)) continue;
    const selected = choose(edges);
    if (!selected) continue;
    place(selected);
    link(a, b);
  }

  // A small ancillary room can be a vestibule when it is the missing link.
  // Keep the partitions and install doors on both sides before changing its use.
  const candidates = preserve ? [] : s.rooms.map((room, i) => ({ room, i, area: Math.abs(polygonArea(room.outline)) })).sort((a, b) => a.area - b.area);
  for (const { room, i, area } of candidates) {
    if (area > 16 || room.zone !== undefined || !['store', 'closet', 'buttery', 'lumber', 'parlour', 'chamber', 'servants'].includes(room.kind)) continue;
    if (s.hearths.some(item => item.outline.some(p => polygonContains(room.outline, p))) || s.furniture?.some(item => item.pinned && inRoom(item, i))) continue;
    const access = new Map<number, NonNullable<ReturnType<typeof findDoor>>>();
    for (const edges of adjacent[i]) {
      const { rooms } = edges[0];
      const other = rooms[0] === i ? rooms[1] : rooms[0];
      if (!passage(other) || access.has(groups[other])) continue;
      const selected = findDoor(edges, false, i);
      if (selected) access.set(groups[other], selected);
    }
    if (access.size < 2) continue;
    room.kind = 'passage';
    delete room.purpose;
    delete room.furnishingSeed;
    delete room.floor;
    if (s.furniture) s.furniture = s.furniture.filter(item => !inRoom(item, i));
    // Open every directly adjacent passage, including both sides of a loop.
    for (const edges of adjacent[i]) {
      const { rooms } = edges[0];
      const other = rooms[0] === i ? rooms[1] : rooms[0];
      if (!passage(other)) continue;
      const selected = choose(edges);
      if (!selected) continue;
      place(selected);
      link(i, other);
    }
  }

  for (let i = 0; i < s.rooms.length; i++) {
    if (passage(i)) continue;
    const direct = adjacent[i]
      .flat()
      .filter(({ rooms: [a, b] }) => passage(a) || passage(b))
      .sort((a, b) => b.wall.length - a.wall.length);
    const selected = choose(direct);
    if (!selected) continue;
    place(selected);
    join(...selected.edge.rooms);
  }
}
