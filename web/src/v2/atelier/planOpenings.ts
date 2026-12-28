/** Keep the MU openings wherever possible. A detached upper storey has no street
 * door. A simplified plan still needs a way through every shared wall on its route. */
import { dist, dot, polygonContains, sub } from '../../gen/core/geom';
import { alongWall, stretches, wallsOf, type Wall } from '../interiors/walls';
import type { PlanDoor } from '../interiors/contract';
import { near } from './planStairs';
import type { Level, PlanStorey, Point } from './types';

const roomAt = (s: PlanStorey, p: Point): number => s.rooms.findIndex(room => polygonContains(room.outline, p));
const roomBy = (s: PlanStorey, w: Wall, side = 1): number => roomAt(s, alongWall(w, w.length / 2, side * 0.01));
const clear = (s: PlanStorey, at: Point, margin: number): boolean => ![...s.stairs, ...s.hearths].some(item => near(item.outline, at, margin));

function entrance(s: PlanStorey, toward: Point, explicit: boolean): void {
  const front = s.doors.find(d => d.front);
  if (front && (!explicit || dist(front.at, toward) < 0.25)) return;
  let best: PlanDoor | undefined;
  let closest = front ? dist(front.at, toward) - 0.1 : Infinity;
  for (const w of wallsOf(s)) {
    if (!w.outer || w.length < 0.4) continue;
    const room = roomBy(s, w);
    const width = Math.min(front?.width ?? 1.1, w.length * 0.82);
    const inset = Math.min(w.length / 2, width / 2 + 0.25);
    const along = Math.max(inset, Math.min(w.length - inset, dot(sub(toward, w.a), w.along)));
    const at = alongWall(w, along);
    if (room < 0 || dist(at, toward) >= closest || !clear(s, at, width / 2 + 0.5)) continue;
    best = { at, along: w.along, width, rooms: [room, null], front: true };
    closest = dist(at, toward);
  }
  if (!best) return;
  // Keep the old approach as a side door when the new entrance is in another wing.
  const apart = (o: { at: Point; width: number }) => dist(o.at, best!.at) > (o.width + best!.width) / 2 + 0.2;
  s.windows = s.windows.filter(apart);
  s.doors = s.doors.filter(d => (!d.front || d.rooms[0] !== best!.rooms[0]) && apart(d));
  if (front) front.front = false;
  s.doors.push(best);
  if (s.furniture) s.furniture = s.furniture.filter(item => !near(item.outline, best!.at, 1));
}

/** Repair access after replacing a ground entrance with stairs or discarding a
 * partition. Connected zones are already open and require no extra doors. */
function connect(s: PlanStorey, ground: boolean): boolean {
  const group = s.rooms.map((_, i) => i);
  const join = (i: number, j: number): void => {
    const from = group[j],
      to = group[i];
    if (from !== to)
      group.forEach((g, k) => {
        if (g === from) group[k] = to;
      });
  };
  s.rooms.forEach(({ zone }, i) => {
    if (zone !== undefined)
      join(
        s.rooms.findIndex(r => r.zone === zone),
        i,
      );
  });
  for (const {
    rooms: [a, b],
  } of s.doors)
    if (b !== null) join(a, b);
  const roots = ground ? s.doors.filter(d => d.rooms[1] === null).map(d => d.rooms[0]) : s.stairs.map(f => roomAt(s, f.head)).filter(i => i >= 0);
  const served = (i: number): boolean => roots.some(j => group[i] === group[j]);
  if (group.every((_, i) => served(i))) return true;
  const walls = wallsOf(s).sort((a, b) => b.length - a.length);
  for (const w of walls) {
    if (w.outer || w.length < 1 || w.openings.length) continue;
    const a = roomBy(s, w),
      b = roomBy(s, w, -1);
    if (a < 0 || b < 0 || group[a] === group[b] || (served(a) && served(b))) continue;
    const width = Math.min(w.length - 0.25, 0.9);
    const at = [w.length / 2, 0.7, w.length - 0.7]
      .filter(v => v >= width / 2 && v <= w.length - width / 2)
      .map(v => alongWall(w, v))
      .find(p => clear(s, p, 0.9));
    if (!at) continue;
    s.doors.push({ at, along: w.along, width, rooms: [a, b], front: false });
    if (s.furniture) s.furniture = s.furniture.filter(item => !near(item.outline, at, 0.9));
    join(a, b);
  }
  // An isolated ground-floor annex can have its own entrance.
  if (ground)
    for (const w of walls) {
      if (!w.outer || w.length < 0.4) continue;
      const room = roomBy(s, w);
      if (room < 0 || served(room)) continue;
      const at = alongWall(w, w.length / 2);
      if (!clear(s, at, 0.9)) continue;
      s.doors.push({ at, along: w.along, width: Math.min(1, w.length * 0.75), rooms: [room, null], front: !roots.length });
      s.windows = s.windows.filter(o => dist(o.at, at) > o.width / 2 + 0.7);
      if (s.furniture) s.furniture = s.furniture.filter(item => !near(item.outline, at, 1));
      roots.push(room);
    }
  return group.every((_, i) => served(i));
}

function addWindows(s: PlanStorey, pitch: number): void {
  for (const w of wallsOf(s)) {
    if (!w.outer) continue;
    const room = roomBy(s, w);
    if (room < 0) continue;
    for (const [a, b] of stretches(w, () => true)) {
      if (b - a < 1.45) continue;
      const count = Math.max(1, Math.floor((b - a) / pitch));
      for (let i = 0; i < count && s.windows.length < 1024; i++) {
        const at = alongWall(w, a + ((b - a) * (i + 0.5)) / count);
        if (clear(s, at, 0.9)) s.windows.push({ room, at, along: w.along, width: Math.min(1, (b - a) / count - 0.7) });
      }
    }
  }
}

export function openings(s: PlanStorey, level: Level, i: number, toward: Point, explicit: boolean, simplified: boolean, warnings: string[]): void {
  if (level.fixed || !s.rooms.length) return;
  if (i) s.doors = s.doors.filter(d => d.rooms[1] !== null);
  if (s.wall === 0) return;
  if (!i) entrance(s, toward, explicit);
  if (!connect(s, !i) && (!i || s.stairs.length)) warnings.push(`Niveau ${i} — une partie du plan reste sans accès intérieur.`);
  if (level.windows === 'none') s.windows = [];
  else if (level.windows === 'more' || simplified) addWindows(s, level.windows === 'more' ? 2.4 : 4.5);
}
