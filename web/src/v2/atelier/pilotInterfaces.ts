/** Local repairs on joined floors. Only the new area may change programme.
 * An old facade gives us preferred thresholds, never mandatory shortcuts. */
import { add, dist, dot, polygonContains, scale, sub } from '../../gen/core/geom';
import { inscribed } from '../../gen/geo/poly';
import type { PlanDoor, PlanRoom, PlanStorey, Point } from '../interiors/contract';
import { alongWall, wallsOf, type Wall } from '../interiors/walls';
import { accessGraph, accessIssues, circulationRoom, servicePair, type AccessNode } from './accessGraph';
import { recalculate, roomSides, splitOutline } from './editGeometry';
import { area, valid } from './geometry';
import { outdoorAreas, type Outdoor } from './pilotCourt';
import { doorCandidates } from './pilotThreshold';
import { shape } from './planFootprint';
import { rehang } from './planOpenings';
import type { Level } from './types';

const publicRoom = (r: PlanRoom) => circulationRoom(r) || r.kind === 'hall' || r.kind === 'shop';
const exterior = (d: PlanDoor) => d.rooms[1] === null;
const samePoint = (a: PlanDoor, b: PlanDoor) => dist(a.at, b.at) < 0.02;
const byDistance = (anchor: PlanDoor) => (a: PlanDoor, b: PlanDoor) => dist(a.at, anchor.at) - dist(b.at, anchor.at);

interface Site {
  keep: number;
  floor: number;
  before: PlanStorey;
  outside: Outdoor;
  landings: Point[];
  former: PlanDoor[];
}

function graph(s: PlanStorey, site: Site) {
  return accessGraph([s], site.floor ? -1 : 0, { outdoor: site.outside, landings: site.landings })[0];
}

function unserved(nodes: AccessNode[]) {
  const { disconnected, indirect } = accessIssues(nodes);
  return new Set([...disconnected, ...indirect, ...nodes.filter(n => !n.reachable)]);
}

function surfaces(s: PlanStorey) {
  const walls = wallsOf(s);
  return walls.filter(w => !w.loose && w.length >= 1).map(w => {
    const [a, b] = roomSides(s.rooms, w);
    const candidates = (anchor?: PlanDoor) => doorCandidates(s, w, anchor, walls);
    return { w, a, b, candidates };
  }).filter(({ a, b, w }) => a >= 0 && (w.outer || b >= 0));
}

type Faces = ReturnType<typeof surfaces>;

/** Slide an obstructed threshold along its own exposed facade. Never
 * promote an unrelated service door on the back of the building. */
function facade(s: PlanStorey, faces: Faces, site: Site) {
  if (site.floor) return;
  for (const old of site.former) {
    const current = s.doors.find(d => exterior(d) && samePoint(d, old));
    if (current && site.outside(current) === 0) continue;
    if (current && !old.front) continue; // An enclosed court may still have a real way in.
    if (current) current.front = false;
    const owner = old.rooms[0];
    const moved = faces.flatMap(({ w, a, candidates }) => {
      if (!w.outer || a !== owner || Math.abs(dot(w.along, old.along)) < 0.99) return [];
      if (!polygonContains(site.before.rooms[owner].outline, add(old.at, scale(w.inward, 0.02)))) return [];
      const offset = dot(sub(old.at, w.a), w.inward);
      // The room may have grown outwards when it absorbed a shallow strip.
      if (offset < -0.02 || offset > 2.5) return [];
      return candidates(old).filter(d => site.outside(d) === 0).slice(0, 1);
    }).sort(byDistance(old))[0];
    if (moved) s.doors.push({ ...moved, front: old.front, ...(old.pilotCourt && { pilotCourt: true as const }) });
  }
  if (s.doors.some(d => d.front)) return;
  const entry = site.former.find(d => d.front);
  if (!entry) return;
  // The original entrance has been absorbed. Prefer an actual entrance
  // vestibule on the new street edge and preserve the original inside door.
  const possible = faces.flatMap(({ w, a, candidates }) => {
    if (!w.outer || !publicRoom(s.rooms[a]) || (a !== entry.rooms[0] && a < site.keep)) return [];
    return candidates(entry).filter(d => site.outside(d) === 0).slice(0, 1);
  });
  const door = possible.sort(byDistance(entry))[0];
  if (door) s.doors.push({ ...door, front: true });
}

function connect(s: PlanStorey, site: Site) {
  const faces = surfaces(s);
  facade(s, faces, site);
  // One addition can cut the yard into several components. Only an
  // actual, reachable passage can open the far side of such a court.
  const courtDoors = s.doors.filter(exterior).map(d => ({ door: d, area: site.outside(d) })).filter(x => x.area > 0);
  let nodes = graph(s, site);
  let pending = unserved(nodes);
  const old = site.former.filter(d => !s.doors.some(other => exterior(other) && samePoint(other, d)));
  for (let step = 0; pending.size && step < s.rooms.length && s.doors.length < 512; step++) {
    let choice: PlanDoor | undefined;
    let cost = Infinity;
    const consider = (door: PlanDoor | undefined, value: number) => {
      if (door && value < cost) {
        choice = door;
        cost = value;
      }
    };
    for (const { w, a, b, candidates } of faces) {
      if (w.outer) continue;
      const from = pending.has(nodes[a]) ? nodes[b] : nodes[a];
      const to = from.index === a ? nodes[b] : nodes[a];
      if (!pending.has(to) || !Number.isFinite(from.depth) || from.edges.has(to)) continue;
      if (!publicRoom(from.room) && !servicePair(to.room, from.room)) continue;
      const anchor = old.find(d => d.rooms[0] === a || d.rooms[0] === b);
      const score = (publicRoom(to.room) ? 0 : 20) + (circulationRoom(from.room) ? 0 : 3)
        + (anchor ? 0 : 2) + (a < site.keep && b < site.keep ? 1 : 0);
      if (score >= cost) continue;
      const door = candidates(anchor)[0];
      if (door) consider(door, score + (anchor ? Math.min(1, dist(door.at, anchor.at) / 10) : 1 / w.length));
    }
    if (!site.floor) {
      const isolated = new Set(courtDoors.filter(x => pending.has(nodes[x.door.rooms[0]])).map(x => x.area));
      for (const { w, a, candidates } of faces) {
        if (!w.outer || a < site.keep) continue;
        const node = nodes[a];
        const enter = pending.has(node);
        if (!enter && !(isolated.size && publicRoom(node.room) && Number.isFinite(node.depth))) continue;
        const score = enter ? (publicRoom(node.room) ? 8 : 35) : 6;
        if (score >= cost) continue;
        const door = candidates().find(d => enter ? site.outside(d) === 0 : isolated.has(site.outside(d)));
        if (door) consider({ ...door, pilotCourt: true }, score + 1 / w.length);
      }
    }
    if (!choice) break;
    s.doors.push(choice);
    nodes = graph(s, site);
    pending = unserved(nodes);
  }
  return { blocked: [...pending].map(n => n.index), missed: pending.size + (!site.floor && !s.doors.some(d => d.front) ? 1 : 0) };
}

/** Reserve a strip against an old wall. The rest of the user's addition
 * stays a real destination, with a different door off this passage. */
function strip(s: PlanStorey, w: Wall, index: number, sign: number) {
  const room = s.rooms[index];
  if (room.area < 10 || room.zone !== undefined || s.rooms.length >= 256) return;
  const probe = alongWall(w, w.length / 2, sign * 0.3);
  const cut = splitOutline(room.outline, alongWall(w, w.length / 2, sign * 1.85), w.along, probe);
  if (!cut || cut.some(r => !valid(shape(r)))) return;
  const [lane, rest] = polygonContains(cut[0], probe) ? cut : cut.reverse();
  if (area(shape(rest)) < 6 || area(shape(lane)) < 2.5 || inscribed(rest, [], 0.1, 1).r < 1.05) return;
  if (Math.abs(area(shape(rest)) + area(shape(lane)) - area(shape(room.outline))) > 1e-6) return;
  if (s.stairs.some(f => f.outline.some(p => polygonContains(room.outline, p)))) return;
  const rooms = [...s.rooms];
  rooms[index] = { ...room, outline: rest };
  rooms.push({ kind: 'passage', body: room.body, area: 0, outline: lane });
  return rooms;
}

/** Splitting a bare, automatic room is a last resort. No locked floor,
 * fitted room, loose wall, stair, named room or custom flooring is touched. */
function canAdapt(s: PlanStorey, room: PlanRoom) {
  if (!['store', 'chamber', 'parlour', 'host', 'servants', 'workshop'].includes(room.kind)) return false;
  if (room.area < 13 || room.zone !== undefined || room.purpose || room.floor || room.furnishingSeed !== undefined || s.looseWalls?.length) return false;
  return ![...s.hearths, ...s.stairs, ...(s.furniture ?? [])].some(item => item.outline.some(p => polygonContains(room.outline, p)));
}

/** Bounded alternatives. Prefer fresh space over any existing floor area.
 * Never turn an accepted bedroom, reserve or stable into a through room. */
export function repairInterfaces(joined: PlanStorey, before: PlanStorey, level: Level, floor: number, landings: Point[]) {
  const keep = before.rooms.length;
  const exteriorArea = floor ? () => -1 : outdoorAreas(joined);
  const site: Site = {
    keep, floor, landings, before,
    former: floor ? [] : before.doors.filter(exterior).sort((a,b) => Number(b.front) - Number(a.front)),
    outside: exteriorArea,
  };
  const base: PlanStorey = {
    ...joined,
    wall: level.wallThickness ?? joined.wall,
    partition: level.partitionThickness,
    looseWalls: level.looseWalls,
    // Any swallowed exterior door will be reconsidered from both sides.
    doors: joined.doors.filter(d => exterior(d) ? !floor && exteriorArea(d) >= 0 : d.rooms.every(n => n !== null && n < keep)),
    windows: joined.windows.filter(w => w.room < keep),
  };
  function attempt(rooms: PlanRoom[], windows = base.windows) {
    const s: PlanStorey = { ...base, rooms, windows, doors: base.doors.map(d => ({...d})) };
    if (rooms !== base.rooms) rehang(s);
    return { s, ...connect(s, { ...site, outside: d => exteriorArea(d, s) }) };
  }
  let best = attempt(base.rooms);
  if (best.missed) {
    const all = surfaces(base);
    const walls = all.filter(({a,b,w}) => !w.outer && (a < keep) !== (b < keep))
      .sort((x,y) => y.w.length - x.w.length);
    const affected = new Set<number>();
    // Keep windows by default. When an automatic facade lost its only
    // usable door, a nearby window may be the only legal position left.
    if (!level.fixed && !floor) {
      const displaced = site.former.filter(d => best.blocked.includes(d.rooms[0]) || (d.front && !best.s.doors.some(o => o.front)));
      const cost = (window: PlanStorey['windows'][number]) => Math.min(...displaced.map(d =>
        d.rooms[0] === window.room ? dist(window.at, d.at) : Infinity));
      const candidates = base.windows.filter(w => Number.isFinite(cost(w))).sort((a,b) => cost(a)-cost(b));
      for (const window of candidates.slice(0, 6)) {
        const next = attempt(best.s.rooms, best.s.windows.filter(w => w !== window));
        if (next.missed < best.missed) best = next;
        if (!best.missed) break;
      }
    }
    for (const { a, b, w } of walls.slice(0, 12)) {
      if (!best.missed) break;
      const index = Math.max(a, b);
      affected.add(index);
      const host = base.rooms[Math.min(a,b)];
      const room = base.rooms[index];
      if (best.blocked.includes(index) && ['stable','workshop','kitchen'].includes(host.kind)) {
        const alternative = [...base.rooms];
        alternative[index] = { ...room, kind: 'store', purpose: undefined };
        const result = attempt(alternative);
        if (result.missed < best.missed) best = result;
        if (!best.missed) break;
      }
      const rooms = strip(base, w, index, a === index ? 1 : -1);
      if (!rooms) continue;
      const next = attempt(rooms);
      if (next.missed < best.missed) best = next;
      if (!best.missed) break;
    }
    if (best.missed) for (const index of affected) {
      const rooms = [...base.rooms];
      rooms[index] = { ...rooms[index], kind: 'passage', purpose: undefined };
      const next = attempt(rooms);
      if (next.missed < best.missed) best = next;
      if (!best.missed) break;
    }
    if (best.missed && !level.fixed) {
      // An addition against a row of bedrooms, or a gap too narrow to
      // walk down. Extend an adjacent passage inside a bare neighbour.
      const neighbours = new Set<number>();
      for (const { a, b, w } of all) {
        if (w.outer) continue;
        if (best.blocked.includes(a) && b < keep) neighbours.add(b);
        if (best.blocked.includes(b) && a < keep) neighbours.add(a);
      }
      let budget = 12;
      for (const index of neighbours) {
        if (!canAdapt(base, base.rooms[index])) continue;
        for (const { a, b, w } of all) {
          if (a !== index && b !== index) continue;
          if (--budget < 0) break;
          const rooms = strip(base, w, index, a === index ? 1 : -1);
          if (!rooms || area(shape(rooms[index].outline)) < Math.max(9, base.rooms[index].area * 0.6)) continue;
          const next = attempt(rooms);
          if (next.missed < best.missed) best = next;
          if (!best.missed) break;
        }
        if (!best.missed || budget < 0) break;
      }
    }
    if (best.missed && floor >= 0) for (const index of best.blocked) {
      // A small wing with a bedroom for a neighbour can be a private
      // closet or study. Neither may serve as a route to another room.
      const r = best.s.rooms[index];
      if (index < keep || r.area > 14 || !['store', 'chamber'].includes(r.kind)) continue;
      const rooms = [...best.s.rooms];
      rooms[index] = r.area < 8 ? { ...r, kind: 'closet', purpose: undefined } : { ...r, kind: 'parlour', purpose: 'study' };
      const next = attempt(rooms);
      if (next.missed < best.missed) best = next;
    }
  }
  joined.rooms = recalculate(best.s, wallsOf(best.s));
  joined.doors = best.s.doors;
  joined.windows = best.s.windows;
  return best.missed;
}
