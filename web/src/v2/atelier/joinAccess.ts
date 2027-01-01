/** Local repairs on joined floors. Only the new area may change programme.
 * An old facade gives us preferred thresholds, never mandatory shortcuts. */
import { add, dist, dot, polygonContains, scale, sub } from '../../gen/core/geom';
import { convexHull, distToRing, distToSeg, inscribed } from '../../gen/geo/poly';
import type { PlanDoor, PlanRoom, PlanStorey, Point } from '../interiors/contract';
import { alongWall, wallsOf, type Wall } from '../interiors/walls';
import { accessGraph, accessIssues, circulationRoom, displayRoutes, servicePair, type AccessNode } from './accessGraph';
import { jointOutline, recalculate, roomSides, splitOutline } from './editGeometry';
import { redraw } from './edit';
import { area, valid } from './geometry';
import { outdoorAreas, type Outdoor } from './courts';
import { doorCandidates } from './thresholds';
import { shape } from './planFootprint';
import { rehang } from './planOpenings';
import { fr, t } from './catalogue';
import type { InteriorPlan, Level } from './types';
import type { JoinReview } from './joinReview';
import { roomLabel } from './roomLabels';
import { common, guestLounge, unsuitableNeighbours } from './roomRoles';

const publicRoom = common;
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
  ignored?: Set<number>;
  sources?: number[];
  turn?: Set<number>;
  // The portion of the old building reserved for a cross passage may
  // still need a courtyard door on its original facade.
  crossPassage?: number;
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
  return walls
    .filter(w => !w.loose && w.length >= 1)
    .map(w => {
      const [a, b] = roomSides(s.rooms, w);
      const candidates = (anchor?: PlanDoor) => doorCandidates(s, w, anchor, walls);
      return { w, a, b, candidates };
    })
    .filter(({ a, b, w }) => a >= 0 && (w.outer || b >= 0));
}

type Faces = ReturnType<typeof surfaces>;

/** Rehang a generated, blocked threshold on the same room. Never promote
 * a service door to the main entrance or invent a link to a closed yard. */
export function moveBlockedEntries(s: PlanStorey) {
  const outside = outdoorAreas(s);
  let changed = false;
  for (const [i, old] of s.doors.entries()) {
    if (!exterior(old) || (!old.front && !old.courtDoor) || (old.width >= 0.8 && outside(old) >= 0)) continue;
    const bare = { ...s, windows: [], doors: s.doors.filter(d => d !== old) };
    const options = surfaces(bare)
      .filter(f => f.w.outer && f.a === old.rooms[0])
      .flatMap(f => f.candidates(old))
      .filter(d => exterior(d) && d.rooms[0] === old.rooms[0] && outside(d) === 0);
    const door = options.sort(byDistance(old))[0];
    if (!door) continue;
    s.doors[i] = { ...old, ...door, front: old.front };
    changed = true;
  }
  return changed;
}

/** Give the common rooms a way into the service yard. This is only
 * called for new plans, before joining the detached ranges. Use the same
 * threshold clearance and real outside components as manual edits. */
export function openYard(s: PlanStorey, toward: Point) {
  const outside = outdoorAreas(s);
  const front = s.doors.find(d => d.front);
  if (!front || s.doors.some(d => exterior(d) && !d.front && publicRoom(s.rooms[d.rooms[0]]) && outside(d) === 0)) return;
  const walls = surfaces(s).filter(({ a, w }) => w.outer && publicRoom(s.rooms[a]) && dot(sub(toward, w.a), w.inward) < -0.8);
  const rank = (face: Faces[number]) => {
    const p = alongWall(face.w, face.w.length / 2);
    return dist(p, toward) + 0.4 * dist(p, front.at) - (circulationRoom(s.rooms[face.a]) ? 12 : 0);
  };
  walls.sort((a, b) => rank(a) - rank(b));
  for (const { candidates } of walls) {
    const door = candidates().find(d => exterior(d) && outside(d) === 0 && dist(d.at, front.at) > 2);
    if (!door) continue;
    door.courtDoor = true;
    s.doors.push(door);
    return;
  }
}

/** An enclosed courtyard is usable only through a real threshold in an
 * already served common space. Pair that threshold with the pavilion's
 * door on the SAME connected patch of walkable ground. No virtual edges.
 * Only for a fresh draw, before windows are finalized. */
export function serveCourtPavilions(s: PlanStorey) {
  let nodes = accessGraph([s])[0];
  if (!nodes.some(n => !n.reachable)) return false;
  const outside = outdoorAreas(s);
  const added: PlanDoor[] = [];
  const faces = surfaces({ ...s, windows: [] }).filter(f => f.w.outer && (circulationRoom(s.rooms[f.a]) || publicRoom(s.rooms[f.a])));
  const choices = faces.flatMap(f => {
    const door = f.candidates().find(d => exterior(d) && outside(d) > 0);
    return door ? [{ door, area: outside(door), index: f.a }] : [];
  });
  for (const target of nodes) {
    if (nodes[target.index].reachable) continue;
    const pairs = [];
    for (const dest of choices) {
      if (dest.index !== target.index) continue;
      const into = nodes.find(n => Number.isFinite(n.depth) && n.exits?.has(dest.area) && (n.shared || circulationRoom(n.room)));
      if (into) pairs.push({ dest, from: undefined, distance: 0 });
      else
        for (const from of choices)
          if (from.area === dest.area && Number.isFinite(nodes[from.index].depth)) {
            pairs.push({ dest, from, distance: dist(dest.door.at, from.door.at) });
          }
    }
    const pair = pairs.sort((a, b) => a.distance - b.distance)[0];
    if (!pair) continue;
    const doors = [pair.from?.door, pair.dest.door].flatMap(d => (d ? [{ ...d, front: false, courtDoor: true as const }] : []));
    const trial = { ...s, doors: [...s.doors, ...added, ...doors] };
    const next = accessGraph([trial], 0, { outdoor: outside })[0];
    if (!Number.isFinite(next[target.index].depth)) continue;
    added.push(...doors);
    nodes = next;
  }
  s.doors.push(...added);
  return added.length > 0;
}

/** A courtyard entered only through a private room, such as the kitchen, leaves
 * the rooms around it without a public route. Open it to a shared room too. */
export function openCourts(s: PlanStorey) {
  const outside = outdoorAreas(s);
  const nodes = accessGraph([s], 0, { outdoor: outside })[0];
  const closed = new Set(s.doors.filter(d => exterior(d) && !Number.isFinite(nodes[d.rooms[0]].depth)).map(d => outside(d)));
  for (const area of closed) {
    if (area <= 0) continue;
    const faces = surfaces(s).filter(({ w, a }) => w.outer && Number.isFinite(nodes[a].depth) && publicRoom(s.rooms[a]));
    const door = faces.sort((a, b) => b.w.length - a.w.length).flatMap(f => f.candidates().filter(d => exterior(d) && outside(d) === area))[0];
    if (door) s.doors.push({ ...door, courtDoor: true });
  }
}

/** Give a stable's service lobby its own way in. A tack room directly
 * off the stalls is already served and needs no outside entrance. */
export function openStableLobby(s: PlanStorey) {
  const outside = outdoorAreas(s);
  const nodes = accessGraph([s], 0, { outdoor: outside })[0];
  const pending = unserved(nodes);
  if (!pending.size) return false;
  const walls = surfaces(s).filter(({ w, a }) => w.outer && pending.has(nodes[a]) && publicRoom(s.rooms[a]));
  for (const { candidates } of walls.sort((a, b) => b.w.length - a.w.length)) {
    const door = candidates().find(d => exterior(d) && outside(d) === 0);
    if (!door) continue;
    s.doors.push({ ...door, courtDoor: true });
    return true;
  }
  return false;
}

/** Group the added rooms by actual wall contact. An independent outbuilding
 * can have its own outside entrance. A wing touching the old building needs
 * an internal link, even when the street also reaches its far side. */
function attachedRooms(s: PlanStorey, keep: number) {
  const attached = new Set<number>();
  const neighbours = new Map<number, number[]>();
  const edge = (a: number, b: number) => {
    if (a < keep) return;
    if (b < keep) attached.add(a);
    else {
      if (!neighbours.has(a)) neighbours.set(a, []);
      neighbours.get(a)!.push(b);
    }
  };
  for (const w of wallsOf(s)) {
    if (w.outer || w.loose || w.length < 0.01) continue;
    const [a, b] = roomSides(s.rooms, w);
    if (a < 0 || b < 0) continue;
    edge(a, b);
    edge(b, a);
  }
  for (const i of attached) for (const j of neighbours.get(i) ?? []) attached.add(j);
  return attached;
}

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
    if (owner < 0) continue;
    let moved = faces
      .flatMap(({ w, a, candidates }) => {
        if (!w.outer || a !== owner || Math.abs(dot(w.along, old.along)) < 0.99) return [];
        if (!polygonContains(site.before.rooms[site.sources?.[owner] ?? owner].outline, add(old.at, scale(w.inward, 0.02)))) return [];
        const offset = dot(sub(old.at, w.a), w.inward);
        // The room may have grown outwards when it absorbed a shallow strip.
        if (offset < (site.sources ? -4 : -0.02) || offset > 2.5) return [];
        return candidates(old)
          .filter(d => site.outside(d) === 0)
          .slice(0, 1);
      })
      .sort(byDistance(old))[0];
    // A corner shop may lose its entire frontage to a wing but keep a
    // return wall on the same courtyard. Exclude the back of the plot.
    if (!moved && old.courtDoor && site.turn?.has(owner)) {
      const envelope = convexHull(s.rooms.flatMap(r => r.outline));
      moved = faces
        .flatMap(({ w, a, candidates }) => {
          if (!w.outer || a !== owner || Math.abs(dot(w.along, old.along)) > 0.7) return [];
          return candidates(old).filter(d => dist(old.at, d.at) <= 6 && site.outside(d) === 0 && polygonContains(envelope, add(d.at, scale(w.inward, -0.4))));
        })
        .sort(byDistance(old))[0];
    }
    if (moved) s.doors.push({ ...moved, front: old.front, ...(old.courtDoor && { courtDoor: true as const }) });
  }
  if (s.doors.some(d => d.front)) return;
  const entry = site.former.find(d => d.front);
  if (!entry) return;
  // The original entrance has been absorbed. Prefer an actual entrance
  // vestibule on the new street edge and preserve the original inside door.
  const possible = faces.flatMap(({ w, a, candidates }) => {
    if (!w.outer || !publicRoom(s.rooms[a]) || (!site.sources && a !== entry.rooms[0] && a < site.keep)) return [];
    return candidates(entry)
      .filter(d => site.outside(d) === 0)
      .slice(0, 1);
  });
  const door = possible.sort(byDistance(entry))[0];
  if (door) s.doors.push({ ...door, front: true });
}

function connect(s: PlanStorey, site: Site) {
  const faces = surfaces(s);
  const attached = !site.floor && s.rooms.length > site.keep ? attachedRooms(s, site.keep) : undefined;
  facade(s, faces, site);
  // One addition can cut the yard into several components. Only an
  // actual, reachable passage can open the far side of such a court.
  const courtDoors = s.doors
    .filter(exterior)
    .map(d => ({ door: d, area: site.outside(d) }))
    .filter(x => x.area > 0);
  let nodes = graph(s, site);
  const unresolved = () => {
    const issues = unserved(nodes);
    for (const index of site.ignored ?? []) issues.delete(nodes[index]);
    return issues;
  };
  let pending = unresolved();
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
      if (unsuitableNeighbours(from.room, to.room)) continue;
      if (guestLounge(from.room) && to.room.kind === 'store' && to.index >= site.keep) continue;
      const anchor = old.find(d => d.rooms[0] === a || d.rooms[0] === b);
      const score = (publicRoom(to.room) ? 0 : 20) + (circulationRoom(from.room) ? 0 : 3) + (anchor ? 0 : 2) + (a < site.keep && b < site.keep ? 1 : 0);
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
        if (enter && attached?.has(a) && a !== site.crossPassage) {
          // A former courtyard threshold can move to a vestibule outside
          // that very door. It is not a licence for an unrelated side exit.
          if (!circulationRoom(node.room) || !site.former.some(d => distToRing(node.room.outline, d.at) < 0.02)) continue;
        }
        if (!enter && !(isolated.size && publicRoom(node.room) && Number.isFinite(node.depth))) continue;
        const score = enter ? (publicRoom(node.room) ? 8 : 35) : 6;
        if (score >= cost) continue;
        if (enter && !attached?.has(a)) {
          // A separate building may face a closed courtyard as long as
          // there is already a public route into that very outdoor area.
          const exits = nodes.filter(n => n.index < site.keep && Number.isFinite(n.depth)).flatMap(n => [...(n.exits ?? [])].map(([area, door]) => ({ area, door })));
          for (const door of candidates()) {
            const area = site.outside(door);
            if (area < 0) continue;
            const hosts = exits.filter(x => x.area === area);
            if (!hosts.length && area !== 0) continue;
            const distance = Math.min(120, ...hosts.map(x => dist(door.at, x.door.at)));
            consider({ ...door, courtDoor: true }, score + distance * 0.02 + 0.1 / w.length + dist(door.at, alongWall(w, w.length / 2)) * 0.03);
          }
          continue;
        }
        const door = candidates().find(d => (enter ? site.outside(d) === 0 : isolated.has(site.outside(d))));
        if (door) consider({ ...door, courtDoor: true }, score + 1 / w.length);
      }
    }
    if (!choice) break;
    s.doors.push(choice);
    nodes = graph(s, site);
    pending = unresolved();
  }
  return { blocked: [...pending].map(n => n.index), missed: pending.size + (!site.floor && !s.doors.some(d => d.front) ? 1 : 0) };
}

/** Reuse the same graph for a completed manual partition or an explicit
 * repair. Work on a copy and add internal doors only. Existing manual
 * openings, partitions, fittings and room purposes are authoritative. */
export function repairPartitions(s: PlanStorey, floor: number, landings: Point[]) {
  const copy = { ...s, doors: [...s.doors] };
  const result = connect(copy, { before: s, keep: s.rooms.length, floor, landings: floor ? landings : [], outside: floor ? () => -1 : outdoorAreas(s), former: [] });
  return { ...result, storey: copy, added: copy.doors.length - s.doors.length };
}

/** Rehang already removed the openings lost in a cut. Match each lost
 * threshold to its nearest surviving fragment, even if indices shifted.
 * The room purposes and all retained partitions remain authoritative. */
export function repairCut(s: PlanStorey, before: PlanStorey, sources: number[], level: Level, floor: number, landings: Point[]) {
  const outside = floor ? () => -1 : outdoorAreas(s);
  const former = floor
    ? []
    : before.doors.filter(exterior).map((door): PlanDoor => {
        let owner = -1;
        let best = Infinity;
        for (const [i, old] of sources.entries()) {
          if (old !== door.rooms[0]) continue;
          const gap = distToRing(s.rooms[i].outline, door.at);
          if (gap < best) [owner, best] = [i, gap];
        }
        return { ...door, rooms: [owner, null] };
      });
  const site: Site = { keep: s.rooms.length, before, floor, landings, outside, former, sources };
  if (level.fixed) {
    const issues = unserved(graph(before, { ...site, outside: floor ? () => -1 : outdoorAreas(before) }));
    const existing = new Set([...issues].map(n => n.index));
    site.ignored = new Set(sources.flatMap((src, i) => (existing.has(src) ? [i] : [])));
  }
  const copy = { ...s, wall: level.wallThickness ?? s.wall, partition: level.partitionThickness, looseWalls: level.looseWalls, doors: s.doors.filter(d => !exterior(d) || outside(d) >= 0) };
  const result = connect(copy, site);
  s.doors = copy.doors;
  return result.missed;
}

/** Reserve a strip against an old wall. The rest of the user's addition
 * stays a real destination, with a different door off this passage. */
function strip(s: PlanStorey, w: Wall, index: number, sign: number, width = 1.85) {
  const room = s.rooms[index];
  if (room.area < 10 || room.zone !== undefined || s.rooms.length >= 256) return;
  const probe = alongWall(w, w.length / 2, sign * 0.3);
  const cut = splitOutline(room.outline, alongWall(w, w.length / 2, sign * width), w.along, probe);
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
  if (!['store', 'chamber', 'parlour', 'host', 'servants', 'workshop', 'brewhouse', 'stable'].includes(room.kind)) return false;
  if (room.area < 13 || room.zone !== undefined || room.purpose || room.floor || room.furnishingSeed !== undefined || s.looseWalls?.length) return false;
  return ![...s.hearths, ...s.stairs, ...(s.furniture ?? [])].some(item => item.outline.some(p => polygonContains(room.outline, p)));
}

// If the return of a facade leaves a few centimetres too little for a
// service door, trade a strip between the stable and its tack room. Use
// the editor's wall operation so both sides, fittings and doors move together.
function widenServiceContact(s: PlanStorey, w: Wall, a: number, b: number) {
  const tack = s.rooms[a].kind === 'tack' ? a : b;
  const stable = tack === a ? b : a;
  const room = s.rooms[tack];
  if (room.kind !== 'tack' || s.rooms[stable].kind !== 'stable' || !canAdapt(s, s.rooms[stable])) return;
  if (room.purpose || room.floor || room.furnishingSeed !== undefined || room.zone !== undefined || s.furniture?.length) return;
  const outline = jointOutline(s.rooms[a], s.rooms[b]);
  if (!outline) return;
  const by = scale(w.inward, a === tack ? 0.32 : -0.32);
  const origin = add(w.a, by);
  const split = splitOutline(outline, origin, w.along, add(alongWall(w, w.length / 2), by));
  if (!split) return;
  const positive = split[0].some(p => dot(sub(p, origin), w.inward) > 1e-6);
  const rooms = [...s.rooms];
  rooms[a] = { ...rooms[a], outline: split[positive ? 0 : 1] };
  rooms[b] = { ...rooms[b], outline: split[positive ? 1 : 0] };
  if (area(shape(rooms[tack].outline)) < 7 || inscribed(rooms[tack].outline, [], 0.05, 1).r < 0.8) return;
  try {
    return redraw(
      s,
      rooms,
      () => {
        throw Error('Occupied wall');
      },
      undefined,
      { wall: w, by },
    );
  } catch {
    return;
  }
}

/** Bounded alternatives. Prefer fresh space over any existing floor area.
 * Never turn an accepted bedroom, reserve or stable into a through room. */
export function repairInterfaces(joined: PlanStorey, before: PlanStorey, level: Level, floor: number, landings: Point[]) {
  const keep = before.rooms.length;
  const exteriorArea = floor ? () => -1 : outdoorAreas(joined);
  const site: Site = { keep, floor, landings, before, former: floor ? [] : before.doors.filter(exterior).sort((a, b) => Number(b.front) - Number(a.front)), outside: exteriorArea };
  // An unrelated addition is not permission to reopen a manually
  // deleted doorway. The explicit repair command can still do so.
  if (level.fixed) {
    const prior = graph(before, { ...site, outside: floor ? () => -1 : outdoorAreas(before) });
    site.ignored = new Set([...unserved(prior)].map(n => n.index));
  }
  const base: PlanStorey = {
    ...joined,
    wall: level.wallThickness ?? joined.wall,
    partition: level.partitionThickness,
    looseWalls: level.looseWalls,
    // Any swallowed exterior door will be reconsidered from both sides.
    doors: joined.doors.filter(d => (exterior(d) ? !floor && exteriorArea(d) >= 0 : d.rooms.every(n => n !== null && n < keep))),
    windows: joined.windows.filter(w => w.room < keep),
  };
  function attempt(rooms: PlanRoom[], windows = base.windows, crossHost?: number) {
    const s: PlanStorey = { ...base, rooms, windows, doors: base.doors.map(d => ({ ...d })) };
    if (rooms !== base.rooms) rehang(s);
    const crossPassage = crossHost === undefined ? undefined : rooms.length - 1;
    const result = connect(s, { ...site, crossPassage, outside: d => exteriorArea(d, s) });
    if (crossHost !== undefined && crossPassage !== undefined && !result.missed) {
      // The old workplace keeps its own entrance off the new passage.
      // Neither its street door nor its service annex can be a shortcut.
      const links = (a: number, b: number) => (a === crossHost && b === crossPassage) || (a === crossPassage && b === crossHost);
      if (!s.doors.some(d => links(d.rooms[0], d.rooms[1] ?? -1))) {
        const door = surfaces(s)
          .filter(({ a, b }) => links(a, b))
          .flatMap(f => f.candidates())[0];
        if (door) s.doors.push(door);
        else result.missed++;
      }
    }
    return { s, ...result };
  }
  let best = attempt(base.rooms);
  if (!floor && best.missed && site.former.some(d => d.courtDoor && best.blocked.includes(d.rooms[0]))) {
    site.turn = new Set(best.blocked);
    const turned = attempt(base.rooms);
    if (turned.missed < best.missed) best = turned;
  }
  if (best.missed) {
    const all = surfaces(base);
    const walls = all.filter(({ a, b, w }) => !w.outer && a < keep !== b < keep).sort((x, y) => y.w.length - x.w.length);
    const affected = new Set<number>();
    if (!floor && !level.fixed && walls.some(({ a, b }) => best.blocked.includes(Math.max(a, b)) && base.rooms[Math.min(a, b)].kind === 'stable')) {
      for (const { a, b, w } of all) {
        if (w.outer || a >= keep || b >= keep) continue;
        const shifted = widenServiceContact(base, w, a, b);
        if (!shifted) continue;
        const result = connect(shifted, { ...site, outside: d => exteriorArea(d, shifted) });
        if (result.missed < best.missed) best = { s: shifted, ...result };
        if (!best.missed) break;
      }
    }
    // Keep windows by default. When an automatic facade lost its only
    // usable door, a nearby window may be the only legal position left.
    if (!level.fixed && !floor) {
      const displaced = site.former.filter(d => best.blocked.includes(d.rooms[0]) || (d.front && !best.s.doors.some(o => o.front)));
      const cost = (window: PlanStorey['windows'][number]) => Math.min(...displaced.map(d => (d.rooms[0] === window.room ? dist(window.at, d.at) : Infinity)));
      const candidates = base.windows.filter(w => Number.isFinite(cost(w))).sort((a, b) => cost(a) - cost(b));
      for (const window of candidates.slice(0, 6)) {
        const next = attempt(
          best.s.rooms,
          best.s.windows.filter(w => w !== window),
        );
        if (next.missed < best.missed) best = next;
        if (!best.missed) break;
      }
    }
    for (const { a, b, w } of walls.slice(0, 12)) {
      if (!best.missed) break;
      const index = Math.max(a, b);
      affected.add(index);
      const host = base.rooms[Math.min(a, b)];
      const room = base.rooms[index];
      if (guestLounge(host) && room.kind === 'store' && best.blocked.includes(index)) {
        const alternative = [...base.rooms];
        alternative[index] = { ...room, kind: room.area < 8 ? 'closet' : 'parlour', purpose: room.area < 8 ? undefined : 'study' };
        const result = attempt(alternative);
        if (result.missed < best.missed) best = result;
        if (!best.missed) break;
      }
      if (room.area <= 25 && base.rooms.length === keep + 1 && best.blocked.includes(index) && ['stable', 'workshop', 'kitchen'].includes(host.kind)) {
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
    // A broad wing can cover the entrances of two independent ranges.
    // Keep an improvement on the first side while solving the second.
    // Bound the search to one more split of a new, unprotected room.
    if (best.missed && best.s.rooms.length > base.rooms.length) {
      const first = best.s;
      const candidates = surfaces(first)
        .filter(({ a, b, w }) => !w.outer && a < keep !== b < keep && !publicRoom(first.rooms[Math.max(a, b)]) && best.blocked.includes(Math.min(a, b)))
        .sort((x, y) => y.w.length - x.w.length);
      for (const { a, b, w } of candidates.slice(0, 6)) {
        const index = Math.max(a, b);
        const rooms = strip(first, w, index, a === index ? 1 : -1);
        if (!rooms) continue;
        const next = attempt(rooms, first.windows);
        if (next.missed < best.missed) best = next;
        if (!best.missed) break;
      }
    }
    if (best.missed)
      for (const index of affected) {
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
        const contact = walls.find(({ a, b }) => a === index || b === index);
        const options = all.filter(({ a, b }) => a === index || b === index);
        if (contact) options.sort((a, b) => Math.abs(dot(a.w.along, contact.w.along)) - Math.abs(dot(b.w.along, contact.w.along)));
        for (const { a, b, w } of options) {
          if (a !== index && b !== index) continue;
          if (--budget < 0) break;
          const rooms = strip(base, w, index, a === index ? 1 : -1);
          const min = base.rooms[index].kind === 'stable' ? 27 : 9;
          if (!rooms || area(shape(rooms[index].outline)) < Math.max(min, base.rooms[index].area * 0.6)) continue;
          let next = attempt(rooms, base.windows, index);
          // A lane on the far side of the workplace may open only onto a
          // rear alley. Turn one end back to the original public frontage.
          const lane = rooms.length - 1;
          const entrance = site.former.find(d => d.rooms[0] === index && d.courtDoor);
          if (!next.missed && entrance && Math.abs(dot(w.along, entrance.along)) > 0.99 && next.s.doors.some(d => exterior(d) && d.rooms[0] === lane)) {
            const onFront = (door: PlanDoor) => exterior(door) && door.rooms[0] === lane && Math.abs(dot(door.along, entrance.along)) > 0.99 && dist(door.at, entrance.at) < 10 && Math.abs(dot(sub(door.at, entrance.at), w.inward)) < 0.02;
            const side = strip(base, w, index, a === index ? 1 : -1, 1.4);
            if (side && !next.s.doors.some(onFront))
              for (const end of options.filter(e => Math.abs(dot(e.w.along, w.along)) < 0.01).slice(0, 4)) {
                const turn = strip({ ...base, rooms: side }, end.w, index, end.a === index ? 1 : -1, 1.4);
                if (!turn || area(shape(turn[index].outline)) < Math.max(min, base.rooms[index].area * 0.6)) continue;
                const last = turn.pop()!;
                const outline = jointOutline(turn[lane], last);
                if (!outline || !valid(shape(outline))) continue;
                turn[lane] = { ...turn[lane], outline };
                const bent = attempt(turn, base.windows, index);
                if (recalculate(bent.s, wallsOf(bent.s))[index].area < min) continue;
                if (!bent.missed && bent.s.doors.some(onFront) && bent.s.doors.some(d => d.rooms.includes(lane) && d.rooms.some(n => n !== null && n >= keep && n !== lane))) {
                  next = bent;
                  break;
                }
              }
          }
          if (next.missed < best.missed) best = next;
          if (!best.missed) break;
        }
        if (!best.missed || budget < 0) break;
      }
    }
    if (best.missed && floor >= 0)
      for (const index of best.blocked) {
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

/** Keep the rejected drawing out of the editor document. A suggested
 * position is only a clear threshold on the original plan, not an
 * instruction to move the user's walls or stairs. */
export function explainBlocked(prior: InteriorPlan, proposed: InteriorPlan, report: JoinReview) {
  const { level, target, added } = report;
  const before = prior.storeys[level];
  const s = proposed.storeys[level];
  const reason = (message: string, hint?: PlanDoor) => ({ message, hint });
  if (report.missingFront) {
    return reason(t('Le tracé bloque l’entrée. Laissez un seuil dégagé ou rejoignez un passage.', 'The outline blocks the entrance. Leave its threshold clear or extend to a passage.'));
  }
  if (!report.blocked.length && report.affectedLevel !== undefined) {
    return reason(t('Le tracé interrompt une liaison entre niveaux. Libérez le palier.', 'The outline interrupts a route between floors. Leave the landing clear.'));
  }
  if (report.walkBlocked && s.rooms[target]) {
    const name = roomLabel(proposed, s.rooms[target], fr);
    return reason(t(`Le test de marche MU ne passe plus dans cette pièce (${name}). Élargissez le passage ou dégagez le palier.`, `The MU walker cannot move through this room (${name}). Widen the passage or clear the landing.`));
  }
  if (report.cut && s.rooms[target]) {
    const name = roomLabel(proposed, s.rooms[target], fr);
    return reason(t(`La découpe isole une pièce (${name}). Conservez une liaison avec une circulation.`, `The cut isolates a room (${name}). Keep a connection to a passage.`));
  }
  if (target < before.rooms.length) {
    const name = roomLabel(prior, before.rooms[target], fr);
    return reason(t(`Cet ajout coupe un accès existant (${name}). Dégagez la porte ou laissez un passage vers la cour.`, `This addition blocks an existing route (${name}). Leave the door clear or allow space for a passage.`));
  }
  const adjacent = wallsOf(s).filter(w => !w.loose && !w.outer && roomSides(s.rooms, w).includes(target));
  const usable = adjacent.filter(w => {
    const i = roomSides(s.rooms, w).find(n => n !== target);
    return i !== undefined && i >= 0 && publicRoom(s.rooms[i]);
  });
  const close = (items: { outline: Point[] }[]) => usable.some(w => items.some(item => item.outline.some(p => distToSeg(p, w.a, w.b) < 0.9)));
  const message =
    !adjacent.length && level === (proposed.ground ?? 0)
      ? t('Aucune porte praticable vers l’extérieur. Élargissez la dépendance ou laissez au moins 70 cm de passage libre devant la porte.', 'No accessible outside door. Widen the outbuilding or leave at least 70 cm clear outside the door.')
      : !adjacent.length
        ? t('Ce volume ne partage aucun mur avec le niveau. Il lui faut un escalier ou une liaison.', 'This wing shares no wall with the floor. Add stairs or a link.')
        : !usable.length
          ? t('La pièce ne touche aucun espace de circulation. Évitez de traverser une pièce privée ou de service.', 'No passage touches this room. Avoid routing through private or service rooms.')
          : close(s.stairs)
            ? t('L’escalier bloque le seuil. Décalez le tracé pour dégager le palier.', 'The stairs block the threshold. Shift the outline clear of the landing.')
            : close([...(s.furniture ?? []), ...s.hearths])
              ? t('Un meuble ou un foyer gêne l’ouverture. Dégagez le mur avant de retracer.', 'A fitting or hearth blocks the doorway. Clear the wall before drawing again.')
              : t('Pas assez de mur libre pour la porte et ses deux seuils.', 'Not enough free wall for a doorway with clear space on both sides.');
  const nodes = displayRoutes(prior).floors[level];
  const points = added.flatMap(p => p.outer);
  const distance = (d: PlanDoor) => points.reduce((m, p) => Math.min(m, dist(d.at, p)), Infinity);
  const spots = surfaces(before).flatMap(({ w, a, candidates }) => (w.outer && publicRoom(before.rooms[a]) && Number.isFinite(nodes[a].depth) ? candidates().slice(0, 1) : []));
  const hint = spots.sort((a, b) => distance(a) - distance(b))[0];
  return reason(message, hint && distance(hint) < 12 ? hint : undefined);
}
