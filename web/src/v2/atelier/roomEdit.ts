import type { PlanRoom, PlanStorey, PlanFitting, RoomUse } from '../interiors/contract';
import { canPlace, furnishRoom, inRoom } from './roomFurnish';
import { purposeKinds } from './programmeEngine';
import { specialRooms } from './roomLabels';
import { rooms, t } from './catalogue';
import type { InteriorPlan } from './types';

export function functionsOf(plan: InteriorPlan) {
  const values = rooms(plan);
  for (const [id, [fr, en]] of Object.entries(specialRooms)) if (Object.hasOwn(purposeKinds, id)) values[id] = t(fr, en);
  if (!plan.storeys.some(s => s.checkedAccess)) {
    delete values.pantry;
    delete values.wineCellar;
  }
  return values;
}
export function roomUse(id: string): Pick<PlanRoom, 'kind' | 'purpose'> {
  if (Object.hasOwn(purposeKinds, id)) return { kind: purposeKinds[id as keyof typeof purposeKinds], purpose: id };
  return { kind: id as RoomUse, purpose: undefined };
}

// Store each room's own draw on the room. Adding or removing another room
// cannot change its next draw. Moving the room keeps the same sequence.
export function refurnish(s: PlanStorey, index: number, seed: number) {
  const room = s.rooms[index];
  const anchor = room.outline[0];
  const initial = seed ^ Math.imul(Math.round(anchor.x * 100), 73856093) ^ Math.imul(Math.round(anchor.y * 100), 19349663);
  room.furnishingSeed = ((room.furnishingSeed ?? initial) + 1) >>> 0;
  return furnishRoom(s, index, room.furnishingSeed);
}
export function clearRoom(s: PlanStorey, index: number) {
  s.furniture = s.furniture?.filter(item => item.pinned || !inRoom(s, index, item));
}
export function turnItem(s: PlanStorey, index: number, item: PlanFitting, angle: number) {
  const c = Math.cos(angle),
    sn = Math.sin(angle);
  const x = item.outline.reduce((sum, p) => sum + p.x, 0) / item.outline.length;
  const y = item.outline.reduce((sum, p) => sum + p.y, 0) / item.outline.length;
  const outline = item.outline.map(p => ({ x: x + c * (p.x - x) - sn * (p.y - y), y: y + sn * (p.x - x) + c * (p.y - y) }));
  if (!canPlace(s, index, { ...item, outline }, item)) throw Error(t('Pas assez de place pour tourner cet objet.', 'There is no space to rotate this item.'));
  item.outline = outline;
  item.pinned = true;
}
