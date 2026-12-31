/** Reserve services on the bare ground floor before assigning the guest
 * programme. Never split a locked plan, a route, or a stair landing. */
import { polygonContains } from '../../gen/core/geom';
import { inscribed } from '../../gen/geo/poly';
import { alongWall, wallsOf } from '../interiors/walls';
import { accessGraph, circulationRoom, type AccessNode } from './accessGraph';
import { sleeping } from './pilotRoles';
import { redraw } from './edit';
import { roomSides, splitOutline } from './editGeometry';
import { area, valid } from './geometry';
import { outdoorAreas } from './pilotCourt';
import { doorCandidates } from './pilotThreshold';
import { clip, shape } from './planFootprint';
import type { AnnexUse, PlanStorey, Point } from './types';

export function sanitation(s: PlanStorey, landings?: Point[], indoorOnly = false): PlanStorey | undefined {
  if (s.rooms.some(r => r.kind === 'privy') || s.rooms.length >= 127) return;
  // Service ranges entered from the open yard are valid hosts too.
  const routes: PlanStorey = landings ? s : { ...s, doors: s.doors.map(d => (d.rooms[1] === null && !d.front ? { ...d, pilotCourt: true } : d)) };
  const nodes = accessGraph([routes], 0, { landings })[0];
  const bare = { ...s, windows: [] };
  const boundaries = wallsOf(bare);
  const faces = boundaries.flatMap(w => {
    if (w.outer || w.loose || w.length < 3.6) return [];
    const [a, b] = roomSides(s.rooms, w);
    if (a < 0 || b < 0) return [];
    const [hall, room] = circulationRoom(s.rooms[a]) ? [a, b] : [b, a];
    const r = s.rooms[room];
    if (!circulationRoom(s.rooms[hall]) || !Number.isFinite(nodes[hall].depth) || r.zone !== undefined || r.area < 12 || circulationRoom(r) || r.kind === 'stable' || s.stairs.some(f => polygonContains(r.outline, f.foot) || polygonContains(r.outline, f.head))) return [];
    const doors = s.doors.filter(d => d.rooms.includes(room));
    if (doors.length !== 1 || !doors[0].rooms.includes(hall)) return [];
    return [{ w, hall, room, r }];
  });
  // A compound of single-room huts has no gallery. A small bay
  // partitioned at the rear can instead be reached from the yard.
  const detached =
    indoorOnly || landings || faces.length
      ? []
      : boundaries.flatMap(w => {
          if (!w.outer || w.loose || w.length < 1.1) return [];
          const [room] = roomSides(s.rooms, w),
            r = s.rooms[room];
          if (!r || r.zone !== undefined || r.area < 18 || circulationRoom(r) || s.stairs.some(f => polygonContains(r.outline, f.foot) || polygonContains(r.outline, f.head))) return [];
          const doors = s.doors.filter(d => d.rooms.includes(room));
          if (doors.length !== 1 || doors[0].front || doors[0].rooms[1] !== null) return [];
          return [{ w, hall: -1, room, r }];
        });
  const outside = detached.length ? outdoorAreas(s) : undefined;
  // Keep the larger side, including the original threshold, in its old slot.
  for (const { w, hall, room, r } of [...faces, ...detached].sort((a, b) => b.w.length - a.w.length).slice(0, 12)) {
    for (const pos of w.outer ? [1.9, 1.7] : [1.65, w.length - 1.65, 1.5, w.length - 1.5]) {
      const at = w.outer ? alongWall(w, w.length / 2, pos) : alongWall(w, pos);
      const parts = splitOutline(r.outline, at, w.outer ? w.along : w.inward, at);
      if (!parts) continue;
      const [cubicle, rest] = parts.map(shape).sort((a, b) => area(a) - area(b));
      if (!valid(cubicle) || !valid(rest) || area(rest) < 8 || area(cubicle) < 2.2 || area(cubicle) > 10 || Math.abs(area(cubicle) + area(rest) - area(shape(r.outline))) > 0.001 || inscribed(cubicle.outer, [], 0.1, 1).r < 0.7) continue;
      const rooms = s.rooms.slice();
      rooms[room] = { ...r, outline: rest.outer };
      const index = rooms.length;
      rooms.push({ ...r, outline: cubicle.outer, kind: 'privy', purpose: undefined });
      let trial: PlanStorey;
      try {
        trial = redraw(bare, rooms, () => {
          throw Error('occupied');
        });
      } catch {
        continue;
      }
      if (trial.doors.some(d => d.rooms.includes(index))) continue;
      const walls = wallsOf(trial);
      for (const wall of walls) {
        if (wall.outer !== w.outer) continue;
        const sides = roomSides(trial.rooms, wall);
        if (!sides.includes(index) || (!wall.outer && !sides.includes(hall))) continue;
        const door = doorCandidates(trial, wall, undefined, walls)[0];
        if (!door || (wall.outer && outside?.(door, trial) !== 0)) continue;
        if (wall.outer) door.pilotCourt = true;
        trial.doors.push(door);
        return trial;
      }
    }
  }
}

/** When two rooms form an independent pavilion, put its exterior
 * threshold in the lobby. Otherwise the only habitable space becomes
 * a corridor to an empty lobby, leaving no slot for the programme. */
function enterByLobby(s: PlanStorey) {
  const outdoors = outdoorAreas(s);
  let changed = false;
  for (const [k, door] of s.doors.entries()) {
    if (door.front || door.rooms[1] !== null || outdoors(door) !== 0) continue;
    const i = door.rooms[0],
      host = s.rooms[i];
    if (circulationRoom(host) || host.kind === 'stable') continue;
    const links = s.doors.filter(d => d.rooms.includes(i) && d !== door);
    if (links.length !== 1) continue;
    const j = links[0].rooms.find(n => n !== i);
    if (j == null || !circulationRoom(s.rooms[j]) || s.doors.some(d => d !== links[0] && d.rooms.includes(j))) continue;
    const trial = { ...s, windows: [], doors: s.doors.filter(d => d !== door) };
    const walls = wallsOf(trial);
    for (const wall of walls) {
      if (!wall.outer || roomSides(s.rooms, wall)[0] !== j) continue;
      const next = doorCandidates(trial, wall, undefined, walls).find(d => outdoors(d) === 0);
      if (!next) continue;
      s.doors[k] = { ...next, pilotCourt: true };
      changed = true;
      break;
    }
  }
  return changed;
}

/** A terminal stall bay needs a wide door onto traversable ground. No
 * animal traffic is routed through an indoor passage or the main hall. */
function stableEntrance(s: PlanStorey, required: boolean) {
  const outdoors = outdoorAreas(s);
  const bare = { ...s, windows: [] };
  const walls = wallsOf(bare);
  // A small guest house still needs a kitchen and a shared room. The
  // optional stable must never displace either of them.
  if (!required && s.rooms.filter(r => !circulationRoom(r) && r.kind !== 'privy').length < 3) return false;
  const options = walls.flatMap(w => {
    if (!w.outer || w.length < 1.8) return [];
    const [i] = roomSides(s.rooms, w);
    const r = s.rooms[i];
    if (!r || r.zone !== undefined || r.area < 14 || circulationRoom(r) || r.kind === 'privy' || s.stairs.some(f => polygonContains(r.outline, f.foot) || polygonContains(r.outline, f.head))) return [];
    const doors = s.doors.filter(d => d.rooms.includes(i));
    if (doors.length !== 1 || doors[0].rooms[1] === null || !doors[0].rooms.some(j => j !== null && circulationRoom(s.rooms[j]))) return [];
    // A compact stall hall can use an adjoining tack lobby when both
    // are in a freestanding pavilion with its own separate entrance.
    const lobby = doors[0].rooms.find(j => j !== null && j !== i);
    if (r.area < 20 && (!required || lobby == null || s.rooms[lobby].area + r.area < 20 || !s.doors.some(d => d.rooms[0] === lobby && d.rooms[1] === null && !d.front))) return [];
    const door = doorCandidates(bare, w, undefined, walls, w.length < 2.1 ? 1.6 : 1.8).find(d => outdoors(d) === 0);
    return door ? [{ door, i, score: r.area + (r.kind === 'stable' ? 100 : 0) }] : [];
  });
  const choice = options.sort((a, b) => b.score - a.score)[0];
  if (!choice) return false;
  s.doors.push(choice.door);
  const room = s.rooms[choice.i];
  room.kind = 'stable';
  delete room.purpose;
  return true;
}

export function reserveLodgingServices(s: PlanStorey, yard: AnnexUse[], animals: boolean, required: boolean, indoorOnly = false) {
  if (s.rooms.length < 3 || s.furniture?.length || !s.pilotAccess) return false;
  const moved = enterByLobby(s);
  const partition = yard.includes('privy') ? undefined : sanitation(s, undefined, indoorOnly);
  if (partition) Object.assign(s, partition);
  const stable = animals && !yard.includes('stable') && !s.rooms.some(r => r.kind === 'stable') && stableEntrance(s, required);
  return moved || !!partition || stable;
}

// Large suites are too deep for a full-width partition. Reserve a small
// rectangular corner instead, with a threshold in a shared interior wall.
// Try a bounded number of placements and preserve all existing openings.
export function indoorCubicle(s: PlanStorey, landings: Point[] = [], assigned?: AccessNode[]): PlanStorey | undefined {
  if (s.rooms.length >= 127 || s.furniture?.length || s.rooms.some(r => r.kind === 'privy')) return;
  const bare = { ...s, windows: [] };
  const hosts = new Set(['passage', 'landing', 'gallery', 'hall', 'parlour']);
  const candidates = wallsOf(bare)
    .flatMap(w => {
      if (w.outer || w.loose || w.length < 2.1) return [];
      const sides = roomSides(s.rooms, w);
      if (sides.some(i => i < 0)) return [];
      return sides.flatMap((room, i) => {
        const hall = sides[1 - i],
          host = s.rooms[hall],
          r = s.rooms[room];
        if (!hosts.has(host.kind) || r.zone !== undefined || r.area < 12 || r.kind === 'stable' || circulationRoom(r)) return [];
        if (assigned && (!Number.isFinite(assigned[hall].depth) || host.kind === 'parlour' || assigned[room].stairs || !(sleeping(r) || ['store', 'parlour', 'closet'].includes(r.kind)))) return [];
        return [{ room, hall, w, sign: i === 0 ? 1 : -1, priority: circulationRoom(host) ? 0 : 1 }];
      });
    })
    .sort((a, b) => a.priority - b.priority || b.w.length - a.w.length);
  for (const { room, hall, w, sign } of candidates.slice(0, 10)) {
    const r = s.rooms[room];
    for (const start of [0, w.length - 1.7, (w.length - 1.7) / 2]) {
      const corner = shape(
        [
          [start, 0],
          [start + 1.7, 0],
          [start + 1.7, 2.1],
          [start, 2.1],
        ].map(([x, y]) => alongWall(w, x, sign * y)),
      );
      if (landings.some(p => polygonContains(corner.outer, p))) continue;
      try {
        const rest = clip([shape(r.outline)], [corner], 'difference');
        if (rest.length !== 1 || rest[0].holes.length || !valid(rest[0]) || area(rest[0]) < 8 || Math.abs(area(shape(r.outline)) - area(rest[0]) - area(corner)) > 0.001) continue;
        const rooms = s.rooms.slice(),
          index = rooms.length;
        rooms[room] = { ...r, outline: rest[0].outer };
        rooms.push({ kind: 'privy', body: r.body, outline: corner.outer, area: area(corner) });
        const trial = redraw(bare, rooms, () => {
          throw Error('occupied');
        });
        if (trial.doors.some(d => d.rooms.includes(index))) continue;
        const walls = wallsOf(trial);
        for (const wall of walls) {
          if (wall.outer) continue;
          const sides = roomSides(trial.rooms, wall);
          if (!sides.includes(index) || !sides.includes(hall)) continue;
          const door = doorCandidates(trial, wall, undefined, walls)[0];
          if (door) {
            trial.doors.push(door);
            return trial;
          }
        }
      } catch {
        /* Geometry, a door or an existing stair occupies this corner. */
      }
    }
  }
}

// Bedrooms may be optional draws, decided only after the common halls,
// sanctuary and workshops have their final uses. Share one WC across the
// occupied floors. Never make a private room its route or cut a saved plan.
export async function sleepingService(storeys: PlanStorey[], ground: number, saved: (PlanStorey | undefined)[], upperSanitation = false) {
  const graph = accessGraph(storeys, ground);
  const stores = storeys.slice(ground).reduce((sum, s) => sum + s.rooms.filter(r => r.kind === 'store').length, 0);
  const floors = storeys
    .map((s, i) => ({ s, i, occupied: s.rooms.some(sleeping) }))
    .filter(({ s, i }) => (i === ground || (upperSanitation && i > ground)) && !saved[i] && s.pilotAccess && !s.furniture?.length)
    .sort((a, b) => Number(b.occupied) - Number(a.occupied));
  for (const { s, i } of floors) {
    // Prefer a small spare service bay with a door off a shared route.
    const spare = graph[i].find(
      n =>
        !n.stairs &&
        n.room.zone === undefined &&
        !n.room.purpose &&
        (n.room.kind === 'closet' || (stores > 1 && n.room.kind === 'store')) &&
        n.room.area >= 1.6 &&
        n.room.area <= 8 &&
        Number.isFinite(n.depth) &&
        n.parent &&
        (circulationRoom(n.parent.room) || n.parent.room.kind === 'hall') &&
        s.doors.filter(d => d.rooms.includes(n.index)).length === 1 &&
        s.doors.some(d => d.rooms.includes(n.index) && d.rooms[1] !== null),
    );
    if (spare) {
      spare.room.kind = 'privy';
      return i;
    }
    const split = indoorCubicle(s, [], graph[i]) ?? (await import('./fortQuarters')).sanitaryBay(s);
    if (split) {
      storeys[i] = split;
      return i;
    }
  }
}

// Some native house recipes already reserve a small cell against the
// dwelling but enter it from the garden. Rehang its door on the inside.
export function indoorServiceDoor(s: PlanStorey) {
  const walls = wallsOf(s);
  for (const [i, r] of s.rooms.entries()) {
    if (r.kind !== 'privy' || s.doors.some(d => d.rooms.includes(i) && (d.rooms[1] !== null || d.front))) continue;
    for (const w of walls) {
      if (w.outer || w.loose) continue;
      const sides = roomSides(s.rooms, w);
      if (!sides.includes(i)) continue;
      const other = s.rooms[sides[0] === i ? sides[1] : sides[0]];
      // The native kitchen tag is provisional. The programme turns
      // entrance rooms and through-rooms into halls. Reserve that use now.
      const through = other?.kind === 'kitchen' && s.doors.filter(d => d.rooms.includes(s.rooms.indexOf(other))).length >= 2;
      if (!other || (!through && !['hall', 'parlour', 'passage', 'landing', 'gallery'].includes(other.kind))) continue;
      const door = doorCandidates(s, w, undefined, walls)[0];
      if (!door) continue;
      if (through) {
        other.kind = 'hall';
        delete other.purpose;
      }
      delete r.purpose;
      s.doors = s.doors.filter(d => !d.rooms.includes(i));
      s.doors.push(door);
      break;
    }
    if (r.kind === 'privy' && !s.doors.some(d => d.rooms.includes(i) && d.rooms[1] !== null)) {
      r.kind = 'closet';
      delete r.purpose;
    }
  }
}
