import type { AnnexUse, Level, Part, Shape } from './types';
import { area } from './geometry';
import { clip, shape, size } from './planFootprint';

// Match the whole component, not a room whose centre falls inside the
// drawing. Touching walls are still handled by the interior solver.
function matches(a: Shape, b: Shape) {
  return Math.abs(area(a) - area(b)) < 1e-6 && size(clip([a], [b], 'xor')) < 1e-6;
}
export function detached(p: Shape, land: Shape[]) {
  return land.length > 1 && land.some(component => matches(p, component));
}
export function singleAnnex(level: Level, p: Part) {
  const plan = level.fixed ?? level.layout;
  if (!plan?.checkedAccess || p.holes.length) return;
  const room = plan.rooms.find(r => matches(p, shape(r.outline)));
  if (!room) return;
  const index = plan.rooms.indexOf(room);
  if (!plan.doors.some(d => d.rooms[0] === index && d.rooms[1] === null && d.courtDoor && !d.front)) return;
  return room;
}
export function annexKind(level: Level, land: Shape[], outline: Part['outer'], indoorOnly = false): AnnexUse | undefined {
  const piece = shape(outline);
  if (!detached(piece, land)) return;
  const requested = level.parts.find(p => p.annexUse && matches(piece, p))?.annexUse;
  if (requested) return requested;
  const m2 = area(piece);
  return !indoorOnly && m2 <= 7 ? 'privy' : m2 < 16 ? 'store' : m2 <= 70 ? 'workshop' : undefined;
}
