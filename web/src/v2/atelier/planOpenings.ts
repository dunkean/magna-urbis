/** Keep the MU openings wherever possible. A detached upper storey has no street
 * door. A simplified plan still needs a way through every shared wall on its route. */
import { t } from './catalogue';
import { levelNote } from './levelNotes';
import { bbox, dist, dot, polygonContains, sub } from '../../gen/core/geom';
import { segSegT } from '../../gen/geo/poly';
import { outdoorAreas } from './courts';
import { openSeam } from './accessGraph';
import { alongWall, stretches, wallsOf, type Wall } from '../interiors/walls';
import type { PlanDoor, PlanWindow } from '../interiors/contract';
import { isDoor, items, nearestWall, openingAt, withoutOpenings } from './editGeometry';
import { has } from './geometry';
import { connectPassages, isPassage } from './planCirculation';
import { near, sameFlight } from './planStairs';
import { sleeping } from './roomRoles';
import { doorCandidates } from './thresholds';
import windowLimits from '../../../../rust/crates/interiors/src/window-limits.json';
import type { Level, Part, PlanStorey, Point, WindowMode } from './types';

const roomAt = (s: PlanStorey, p: Point): number => s.rooms.findIndex(room => polygonContains(room.outline, p));
const roomBy = (s: PlanStorey, w: Wall, side = 1): number => roomAt(s, alongWall(w, w.length / 2, side * 0.01));
const clear = (s: PlanStorey, at: Point, margin: number): boolean => ![...s.stairs, ...s.hearths].some(item => near(item.outline, at, margin));

export function entrance(s: PlanStorey, toward: Point, explicit: boolean, preserve = false): void {
  const front = s.doors.find(d => d.front);
  const gateway = s.rooms.some(r => r.kind === 'gateway');
  const hasPassages = s.rooms.some(r => isPassage(r.kind));
  const preferPassage = !preserve && !gateway && hasPassages;
  const keepFront = front && (!explicit || dist(front.at, toward) < 0.25);
  const frontOnPassage = front && s.rooms[front.rooms[0]] && isPassage(s.rooms[front.rooms[0]].kind);
  if (keepFront && (!preferPassage || frontOnPassage)) return;

  const walls = wallsOf(s);
  const find = (passageOnly: boolean, displace: boolean): PlanDoor | undefined => {
    let best: PlanDoor | undefined;
    let closest = front && (!passageOnly || frontOnPassage) ? dist(front.at, toward) - 0.1 : Infinity;
    if (hasPassages)
      for (const door of s.doors) {
        const kind = s.rooms[door.rooms[0]]?.kind;
        if (door.rooms[1] !== null || !kind || (passageOnly && !isPassage(kind)) || (gateway && kind !== 'gateway')) continue;
        const distance = dist(door.at, toward);
        if (distance < closest) [best, closest] = [door, distance];
      }
    for (const w of walls) {
      if (!w.outer || w.length < 0.4) continue;
      const room = roomBy(s, w);
      const kind = s.rooms[room]?.kind;
      if (!kind || (passageOnly && !isPassage(kind)) || (gateway && kind !== 'gateway')) continue;
      const width = Math.min(gateway ? 3.2 : (front?.width ?? 1.1), w.length * 0.82);
      const inset = Math.min(w.length / 2, width / 2 + 0.25);
      const along = Math.max(inset, Math.min(w.length - inset, dot(sub(toward, w.a), w.along)));
      for (const pos of [along, inset, w.length / 2, w.length - inset]) {
        const at = alongWall(w, pos);
        if (dist(at, toward) >= closest || !clear(s, at, width / 2 + 0.5)) continue;
        if (hasPassages && w.openings.some(({ door }) => door && door !== front && dist(door.at, at) <= (door.width + width) / 2 + 0.2)) continue;
        if (s.furniture?.some(item => (item.pinned || !displace) && near(item.outline, at, 1))) continue;
        best = { at, along: w.along, width, rooms: [room, null], front: true };
        closest = dist(at, toward);
      }
    }
    return best;
  };
  const onPassage = preferPassage ? find(true, false) : undefined;
  if (!onPassage && keepFront) return;
  const best = onPassage ?? find(false, false) ?? (!front && !preserve ? find(false, true) : undefined);
  if (!best) return;
  if (s.doors.includes(best)) {
    if (front) front.front = false;
    best.front = true;
    return;
  }
  // Keep the old approach as a side door when the new entrance is in another wing.
  const apart = (o: { at: Point; width: number }) => dist(o.at, best!.at) > (o.width + best!.width) / 2 + 0.2;
  s.windows = s.windows.filter(apart);
  s.doors = s.doors.filter(d => (hasPassages && d !== front) || ((!d.front || d.rooms[0] !== best!.rooms[0]) && apart(d)));
  if (front) front.front = false;
  s.doors.push(best);
  if (s.furniture) s.furniture = s.furniture.filter(item => !near(item.outline, best!.at, 1));
}

/** A carriageway needs a second opening onto the inner court. */
function throughGate(s: PlanStorey): void {
  const front = s.doors.find(d => d.front);
  if (!front || s.rooms[front.rooms[0]]?.kind !== 'gateway') return;
  const walls = wallsOf(s).filter(w => w.outer && roomBy(s, w) === front.rooms[0]);
  const entry = walls.find(w => w.openings.some(o => o.door === front));
  if (!entry) return;
  const exits = walls.filter(w => w.length > 1 && dot(w.inward, entry.inward) < -0.75);
  const exit = exits.sort((a, b) => b.length - a.length)[0];
  if (!exit || exit.openings.some(o => o.door)) return;
  const width = Math.min(front.width, exit.length * 0.82);
  const at = alongWall(exit, exit.length / 2);
  if (!clear(s, at, width / 2 + 0.3)) return;
  s.windows = s.windows.filter(w => dist(w.at, at) > (w.width + width) / 2 + 0.2);
  s.doors.push({ at, along: exit.along, width, rooms: [front.rooms[0], null], front: false });
}

/** A curtain is served from the bailey. A second gate may connect two
 * enclosed wards. Give each range its own clear threshold facing a real
 * courtyard instead of sending visitors through the keep or an armoury. */
function wardDoors(s: PlanStorey) {
  const outdoors = outdoorAreas(s);
  const links = new Set<string>();
  for (const d of s.doors)
    if (d.rooms[1] === null) {
      const area = outdoors(d);
      if (area > 0) {
        links.add(d.rooms[0] + '/' + area);
        d.courtDoor = true;
      }
    }
  for (const wall of wallsOf(s)
    .filter(w => w.outer && w.length >= 1.8 && !w.openings.some(o => o.door))
    .sort((a, b) => b.length - a.length)) {
    const index = roomBy(s, wall);
    const kind = s.rooms[index]?.kind;
    if (!['gateway', 'passage', 'hall', 'tower', 'landing'].includes(kind)) continue;
    const width = kind === 'gateway' ? Math.min(3.2, wall.length * 0.7) : 1;
    for (const ratio of [0.5, 0.3, 0.7]) {
      const at = alongWall(wall, ratio * wall.length);
      if (Math.min(ratio, 1 - ratio) * wall.length < width / 2 + 0.24 || !clear(s, at, width / 2 + 0.3)) continue;
      const door: PlanDoor = { at, along: wall.along, width, rooms: [index, null], front: false, courtDoor: true };
      const area = outdoors(door),
        key = index + '/' + area;
      if (area <= 0 || links.has(key)) continue;
      s.windows = s.windows.filter(w => dist(w.at, at) > (w.width + width) / 2 + 0.2);
      s.doors.push(door);
      links.add(key);
      break;
    }
  }
}

/** Repair access after replacing a ground entrance with stairs or discarding a
 * partition. Connected zones are already open and require no extra doors. */
export function connect(s: PlanStorey, ground: boolean, preserve: boolean, internalOnly = false, landings?: Point[]): boolean {
  const group = s.rooms.map((_, i) => i);
  const openZones: [number, number][] = [];
  const join = (i: number, j: number): void => {
    const from = group[j],
      to = group[i];
    if (from !== to)
      group.forEach((g, k) => {
        if (g === from) group[k] = to;
      });
  };
  s.rooms.forEach(({ zone }, i) => {
    if (zone === undefined) return;
    // A cut may have separated two pieces of the same originally open zone.
    for (let j = 0; j < i; j++) {
      const other = s.rooms[j];
      if (other.zone !== zone) continue;
      if (openSeam(s.rooms[i], other)) {
        join(i, j);
        openZones.push([i, j]);
      }
    }
  });
  for (const {
    rooms: [a, b],
  } of s.doors)
    if (b !== null) join(a, b);
  const roots = ground ? s.doors.filter(d => d.rooms[1] === null).map(d => d.rooms[0]) : (landings ?? s.stairs.map(f => f.head)).map(p => roomAt(s, p)).filter(i => i >= 0);
  const served = (i: number): boolean => roots.some(j => group[i] === group[j]);
  const hasPassages = s.rooms.some(room => isPassage(room.kind));
  if (!hasPassages && group.every((_, i) => served(i))) return true;
  const walls = wallsOf(s).sort((a, b) => b.length - a.length);
  if (hasPassages) connectPassages(s, walls, preserve, join, openZones);
  if (group.every((_, i) => served(i))) return true;
  for (const w of walls) {
    if (w.outer || w.loose || w.length < 1 || w.openings.length) continue;
    const a = roomBy(s, w),
      b = roomBy(s, w, -1);
    if (a < 0 || b < 0 || group[a] === group[b] || (served(a) && served(b))) continue;
    const width = Math.min(w.length - 0.25, 0.9);
    const positions = [w.length / 2, 0.7, w.length - 0.7, w.length / 3, (2 * w.length) / 3]
      .filter(v => v >= width / 2 && v <= w.length - width / 2)
      .map(v => alongWall(w, v))
      .filter(p => clear(s, p, 0.9));
    const at = positions.find(p => !s.furniture?.some(item => near(item.outline, p, 0.9))) ?? (preserve ? undefined : positions.find(p => !s.furniture?.some(item => item.pinned && near(item.outline, p, 0.9))));
    if (!at && s.checkedAccess && !ground && !preserve && s.stairs.length) {
      // The centre of a narrow bay may face the stair. Fit the full
      // threshold beside it before giving up on an added floor.
      const door = doorCandidates(s, w, undefined, walls)[0];
      if (!door) continue;
      s.doors.push(door);
      join(a, b);
      continue;
    }
    if (!at) continue;
    s.doors.push({ at, along: w.along, width, rooms: [a, b], front: false });
    if (s.furniture) s.furniture = s.furniture.filter(item => !near(item.outline, at, 0.9));
    join(a, b);
  }
  // An isolated ground-floor annex can have its own entrance.
  if (ground && !internalOnly)
    for (const w of walls) {
      if (!w.outer || w.length < 0.4) continue;
      const room = roomBy(s, w);
      if (room < 0 || served(room) || s.rooms[room].kind === 'passage') continue;
      const at = [0.5, 0.25, 0.75].map(t => alongWall(w, w.length * t)).find((p, index) => (!index || w.length >= 2.4) && clear(s, p, 0.9) && (!preserve || !s.furniture?.some(item => near(item.outline, p, 1))));
      if (!at) continue;
      s.doors.push({ at, along: w.along, width: Math.min(1, w.length * 0.75), rooms: [room, null], front: !roots.length });
      s.windows = s.windows.filter(o => dist(o.at, at) > o.width / 2 + 0.7);
      if (s.furniture) s.furniture = s.furniture.filter(item => !near(item.outline, at, 1));
      roots.push(room);
    }
  return group.every((_, i) => served(i));
}

interface WallRange {
  from: number;
  to: number;
}
interface WindowRange extends WallRange {
  pitch?: number;
  remove?: boolean;
  automatic?: boolean;
}

/** One room and its wall can span multiple connected blocks. Read the owner
 * just inside each exposed stretch, in the same part order as volume picking. */
function blockRanges(parts: Part[]): (wall: Wall) => (WallRange & { part: Part })[] {
  const bounds = parts.map(part => ({ part, ...bbox(part.outer) }));
  return wall => {
    const inset = 0.003;
    const a = alongWall(wall, 0, inset);
    const b = alongWall(wall, wall.length, inset);
    const box = bbox([a, b]);
    const nearby = bounds.filter(p => p.minX <= box.maxX && p.maxX >= box.minX && p.minY <= box.maxY && p.maxY >= box.minY);
    const cuts = [0, wall.length];
    for (const { part } of nearby)
      for (const ring of [part.outer, ...part.holes])
        ring.forEach((point, i) => {
          const hit = segSegT(a, b, point, ring[(i + 1) % ring.length]);
          if (hit) cuts.push(hit.t * wall.length);
        });
    cuts.sort((x, y) => x - y);
    const ranges: (WallRange & { part: Part })[] = [];
    for (let i = 1; i < cuts.length; i++) {
      const from = cuts[i - 1],
        to = cuts[i];
      if (to - from < 1e-6) continue;
      const probe = alongWall(wall, (from + to) / 2, inset);
      const owner = nearby.find(({ part }) => has(part, probe))?.part;
      if (!owner) continue;
      const prior = ranges.at(-1);
      if (prior?.part === owner && from - prior.to < 1e-6) prior.to = to;
      else ranges.push({ from, to, part: owner });
    }
    return ranges;
  };
}

function applyWindowRanges(s: PlanStorey, rangesFor: (wall: Wall) => WindowRange[], firstRoom = 0, preserveFurniture = false): void {
  const automatic = new Set<PlanWindow>();
  const removed = new Set<PlanWindow>();
  const work = wallsOf(s)
    .filter(w => w.outer)
    .map(wall => {
      const ranges = rangesFor(wall);
      const openings = wall.openings.filter(({ window }) => {
        if (!window || window.room < firstRoom) return true;
        const at = dot(sub(window.at, wall.a), wall.along);
        const range = ranges.find(r => at >= r.from - 1e-6 && at <= r.to + 1e-6);
        if (!range?.remove) return true;
        removed.add(window);
        return false;
      });
      return { wall: { ...wall, openings }, ranges };
    });
  if (removed.size) s.windows = s.windows.filter(w => !removed.has(w));
  for (const { wall, ranges } of work) {
    const room = roomBy(s, wall);
    if (room < firstRoom || ['gateway', 'passage'].includes(s.rooms[room].kind)) continue;
    for (const [a, b] of stretches(wall, () => true)) {
      for (const { from, to, pitch, automatic: limited } of ranges) {
        const left = Math.max(a, from),
          right = Math.min(b, to);
        if (!pitch || right - left < 1.45) continue;
        const count = Math.max(1, Math.floor((right - left) / pitch));
        for (let i = 0; i < count && s.windows.length < 1024; i++) {
          const at = alongWall(wall, left + ((right - left) * (i + 0.5)) / count);
          if (!clear(s, at, 0.9) || (preserveFurniture && s.furniture?.some(item => near(item.outline, at, 0.9)))) continue;
          const opening = { room, at, along: wall.along, width: Math.min(1, (right - left) / count - 0.7) };
          if (limited) automatic.add(opening);
          s.windows.push(opening);
        }
      }
    }
  }
  trimWindows(s, automatic);
}

function trimWindows(s: PlanStorey, automatic: Set<PlanWindow>) {
  // Only proposals belong to the automatic allowance. Existing windows
  // and explicit "More" ranges consume space but are never discarded.
  if (!automatic.size) return;
  const remaining = s.rooms.map(r => {
    const thresholds = (windowLimits as Record<string, number[]>)[r.kind];
    return thresholds?.filter(area => area <= r.area).length ?? Infinity;
  });
  for (const w of s.windows) if (!automatic.has(w)) remaining[w.room]--;
  s.windows = s.windows.filter(w => !automatic.has(w) || remaining[w.room]-- > 0);
}

/** Recheck after the final programme has turned a provisional hall into
 * guest rooms. Leave every already accepted room and manual opening alone. */
export function limitNewWindows(s: PlanStorey, level: Level, firstRoom: number, endRoom = s.rooms.length) {
  if (!s.windows.length || firstRoom >= s.rooms.length) return;
  const modes = new Set(level.parts.map(p => p.windows ?? level.windows));
  if (!modes.has('auto')) return;
  const automatic = new Set(s.windows.filter(w => w.room >= firstRoom && w.room < endRoom));
  if (modes.size > 1) {
    const ranges = blockRanges(level.parts);
    for (const wall of wallsOf(s)) {
      if (!wall.outer || !wall.openings.length) continue;
      const parts = ranges(wall);
      for (const { window, from, to } of wall.openings) {
        if (!window) continue;
        const x = (from + to) / 2;
        const part = parts.find(r => x >= r.from - 1e-6 && x <= r.to + 1e-6)?.part;
        if ((part?.windows ?? level.windows) !== 'auto') automatic.delete(window);
      }
    }
  }
  trimWindows(s, automatic);
}

// A wall a few centimetres from another wing gives no light.
const OPEN_AIR = 0.7;

/** Light the living rooms and bedrooms still blind once every use is final.
 * One window each, on the longest free stretch of an automatic facade. A floor
 * drawn without any window (a tent, a vault) stays so. */
export function lightRooms(s: PlanStorey, level: Level, firstRoom: number, widest = 0.9) {
  if (s.wall === 0 || !s.windows.length) return;
  const lit = new Set(s.windows.map(w => w.room));
  const dark = new Set(s.rooms.flatMap((r, i) => (i >= firstRoom && !lit.has(i) && (sleeping(r) || ['hall', 'parlour', 'kitchen'].includes(r.kind)) ? [i] : [])));
  if (!dark.size) return;
  const ranges = blockRanges(level.parts);
  const faces = wallsOf(s)
    .filter(w => w.outer && dark.has(roomBy(s, w)))
    .flatMap(wall => {
      const automatic = ranges(wall).filter(r => (r.part.windows ?? level.windows) === 'auto');
      return stretches(wall, () => true).flatMap(([a, b]) => automatic.map(r => ({ wall, room: roomBy(s, wall), from: Math.max(a, r.from), to: Math.min(b, r.to) })));
    })
    .sort((a, b) => b.to - b.from - (a.to - a.from));
  // A full window in the middle of a wall first, then a narrow one beside
  // whatever takes up the facade.
  for (const [size, jamb, margin] of [
    [0.9, 0.4, 0.9],
    [0.5, 0.25, 0.4],
  ])
    for (const { wall, room, from, to } of faces) {
      const width = Math.min(widest, size, sleeping(s.rooms[room]) ? 0.7 : 0.9);
      const play = to - from - width - 2 * jamb;
      if (play < 0) continue;
      for (const shift of [0, -0.25, 0.25, -0.5, 0.5]) {
        if (!dark.has(room) || s.windows.length >= 1024) break;
        const along = (from + to) / 2 + shift * play;
        const at = alongWall(wall, along);
        if (roomAt(s, alongWall(wall, along, -OPEN_AIR)) >= 0 || !clear(s, at, margin)) continue;
        s.windows.push({ room, at, along: wall.along, width });
        dark.delete(room);
      }
    }
}

/** Only stairs shared with the floor toward the street are entrances. A
 * detached staircase up to a tower cannot serve as the way into that wing. */
export function incoming(storeys: Pick<PlanStorey, 'stairs'>[], index: number, ground: number) {
  const below = index < ground;
  const from = storeys[index + (below ? 1 : -1)];
  return storeys[index].stairs.filter(f => from?.stairs.some(other => sameFlight(f, other))).map(f => (below ? f.foot : f.head));
}

export function openings(s: PlanStorey, level: Level, i: number, toward: Point, explicit: boolean, simplified: boolean, warnings: string[], landings?: Point[]): void {
  if (!s.rooms.length) return;
  if (i) s.doors = s.doors.filter(d => d.rooms[1] !== null);
  if (s.wall === 0) return;
  const preserve = !!(level.fixed || level.layout);
  if (!i) {
    const gate = !preserve && level.parts.some(p => p.program === 'gate');
    if (gate) for (const d of s.doors) d.front = false;
    entrance(s, toward, explicit, preserve);
    if (!preserve && (gate || simplified)) throughGate(s);
    if (!preserve && s.checkedAccess && gate && level.parts.some(p => p.program === 'keep')) wardDoors(s);
  }
  if (!connect(s, !i, preserve, false, landings) && (!i || s.stairs.length)) warnings.push(levelNote(i, t('une partie du plan reste sans accès intérieur.', 'part of the plan has no indoor access.')));
  if (!i && !s.doors.some(d => d.front)) warnings.push(levelNote(0, t('aucune entrée principale dégagée.', 'no clear main entrance.')));
  finishWindows(s, level, i, simplified);
}

export function finishWindows(s: PlanStorey, level: Level, i: number, simplified: boolean): void {
  // Persisted walls already have their window choices. A simplified addition
  // or 'more windows' on the new wing must not re-space the accepted facade.
  const firstRoom = (level.fixed ?? level.layout)?.rooms.length ?? 0;
  if (i < 0 || !level.parts.some(p => (p.windows ?? level.windows) !== level.windows)) {
    if (i < 0 || level.windows === 'none') s.windows = s.windows.filter(w => w.room < firstRoom);
    else if (level.windows === 'more' || simplified) applyWindowRanges(s, wall => [{ from: 0, to: wall.length, automatic: level.windows === 'auto', pitch: level.windows === 'more' ? 2.4 : 4.5 }], firstRoom);
    return;
  }
  const ranges = blockRanges(level.parts);
  applyWindowRanges(
    s,
    wall =>
      ranges(wall).map(({ from, to, part }) => {
        const mode = part.windows ?? level.windows;
        return { from, to, automatic: mode === 'auto', remove: mode === 'none', pitch: mode === 'more' ? 2.4 : mode === 'auto' && simplified ? 4.5 : undefined };
      }),
    firstRoom,
  );
}

/** Reapply the selected modes to the affected facades of an accepted plan. */
export function reviseWindows(s: PlanStorey, before: Level, level: Level): void {
  const previous = new Map(before.parts.map(part => [part.id, part.windows ?? before.windows]));
  const changed = new Map<string, WindowMode>();
  for (const part of level.parts) {
    const mode = part.windows ?? level.windows;
    if (previous.has(part.id) && previous.get(part.id) !== mode) changed.set(part.id, mode);
  }
  if (!changed.size) return;
  const ranges = blockRanges(level.parts);
  applyWindowRanges(
    s,
    wall =>
      ranges(wall).map(({ from, to, part }) => {
        const mode = changed.get(part.id);
        return { from, to, automatic: mode === 'auto', remove: mode === 'none' || mode === 'auto', pitch: mode === 'more' ? 2.4 : mode === 'auto' ? 4.5 : undefined };
      }),
    0,
    true,
  );
}

/** Reattach openings after a cut or extension. A door on the former facade
 * becomes a passage into the wing. A window needs an exposed wall. */
export function rehang(s: PlanStorey): void {
  const walls = withoutOpenings(s);
  const old = items(s);
  s.windows = [];
  s.doors = [];
  for (const o of old) {
    const found = nearestWall(walls, o.at, w => (isDoor(o) ? o.rooms[1] === null || !w.outer : w.outer) && Math.abs(dot(o.along, w.along)) > 0.98, 0.08);
    // A clipped jamb can otherwise survive a split and the renderer will
    // silently shorten its opening. Let the planner re-site that door.
    const tolerance = s.checkedAccess && isDoor(o) ? 1e-6 : 0.02;
    if (!found || Math.min(found.along, found.wall.length - found.along) < o.width / 2 - tolerance) continue;
    const placed = openingAt(o, s.rooms, found.wall, found.along);
    if (!placed) continue;
    if (isDoor(placed)) s.doors.push(placed);
    else s.windows.push(placed);
  }
}
