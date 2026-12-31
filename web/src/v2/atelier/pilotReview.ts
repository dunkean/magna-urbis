import { dist } from '../../gen/core/geom';
import type { PlanDoor } from '../interiors/contract';
import { circulationRoom, displayRoutes, servicePair, type AccessNode } from './accessGraph';
import { fr, t } from './catalogue';
import { roomLabel } from './roomLabels';
import { serviceCellar } from './pilotRoles';
import type { CutReview } from './preserve';
import type { InteriorPlan, Shape } from './types';

export interface JoinReview {
  level: number;
  added: Shape[];
  blocked: number[];
  affectedLevel?: number;
  cut: boolean;
  walkBlocked: boolean;
  doors: PlanDoor[];
  passages: number;
  target: number;
  missingFront: boolean;
}

export function reviewJoin(previous: InteriorPlan, next: InteriorPlan, level: number, added: Shape[], cut?: CutReview): JoinReview {
  const prior = displayRoutes(previous);
  const old = previous.storeys[level];
  const current = next.storeys[level];
  const { review } = displayRoutes(next);
  // A pre-existing manual issue elsewhere must not veto an unrelated edit.
  const worse = [...review].filter(n => {
    const before = prior.floors[n.level]?.[cut && n.level === level ? cut.sources[n.index] : n.index];
    return (
      !before || !prior.review.has(before) || (n.incompatible && !before.incompatible) || (n.privateCellar && !before.privateCellar) || (n.walkBlocked && !before.walkBlocked) || (before.reachable && !n.reachable) || (Number.isFinite(before.depth) && !Number.isFinite(n.depth))
    );
  });
  const blocked = worse.filter(n => n.level === level).map(n => n.index);
  const affectedLevel = worse.find(n => n.level !== level)?.level;
  const original = (i: number | null) => (cut && i !== null ? cut.sources[i] : i);
  const doors = current.doors.filter(d => !old.doors.some(o => o.rooms[0] === original(d.rooms[0]) && o.rooms[1] === original(d.rooms[1]) && dist(o.at, d.at) < 0.02));
  const passages = current.rooms.slice(old.rooms.length).filter(circulationRoom).length;
  const missingFront = old.doors.some(d => d.front) && !current.doors.some(d => d.front);
  const target = blocked[0] ?? (old.rooms.length < current.rooms.length ? old.rooms.length : (doors[0]?.rooms[0] ?? 0));
  const walkBlocked = worse.some(n => n.walkBlocked && Number.isFinite(n.depth));
  return { level, added: added.length ? added : (cut?.removed ?? []), cut: !!cut, walkBlocked, blocked, affectedLevel, doors, passages, target, missingFront };
}

/** An explicit origin is a destination in its own right. Only the two
 * endpoints may be private, with a final host step for a service annex. */
function between(nodes: AccessNode[], from: AccessNode, to: AccessNode) {
  const parent = new Map<AccessNode, AccessNode | undefined>([[from, undefined]]);
  const queue = [from];
  const outside = new Set<number>();
  for (const n of queue) {
    if (n === to) break;
    const through = n === from || n.shared || circulationRoom(n.room);
    const leaveService = parent.get(n) === from && servicePair(from.room, n.room);
    const enterService = n.edges.has(to) && servicePair(to.room, n.room);
    const stairs = n.cellar && serviceCellar(n.room) && (from.level < n.level || to.level < n.level);
    if (!through && !leaveService && !enterService && !stairs) continue;
    const visit = (next: AccessNode) => {
      if (parent.has(next) || (from.level === to.level && next.level !== from.level)) return;
      if (!through && !leaveService && next !== to && !(stairs && (next.level < n.level || ((parent.get(n)?.level ?? n.level) < n.level && next.level === n.level)))) return;
      parent.set(next, n);
      queue.push(next);
    };
    n.edges.forEach(visit);
    if (through || leaveService)
      for (const area of n.exits?.keys() ?? []) {
        if (outside.has(area)) continue;
        outside.add(area);
        for (const v of nodes) if (v.exits?.has(area)) visit(v);
      }
  }
  if (!parent.has(to)) return [];
  const path: AccessNode[] = [];
  for (let n: AccessNode | undefined = to; n; n = parent.get(n)) path.push(n);
  return path.reverse();
}

export interface Journey {
  rooms: AccessNode[];
  doors: Set<PlanDoor>;
  text: string;
}

export function journey(plan: InteriorPlan, selected: AccessNode, origin?: AccessNode): Journey {
  const rooms: AccessNode[] = origin ? between(displayRoutes(plan).nodes, origin, selected) : [];
  if (!origin) for (let n: AccessNode | undefined = selected; n; n = n.parent) rooms.unshift(n);
  const doors = new Set<PlanDoor>();
  const parts: string[] = [];
  const yard = plan.recipe === 'lodging' ? t('Cour', 'Courtyard') : t('Extérieur', 'Outside');
  if (!origin && rooms[0]?.entry) {
    doors.add(rooms[0].entry);
    parts.push(rooms[0].entry.front ? t('Entrée', 'Entrance') : yard);
  }
  for (const [i, n] of rooms.entries()) {
    const prev = rooms[i - 1];
    if (prev && n.level !== prev.level) parts.push(t('Escalier', 'Stairs'));
    else if (prev && !n.edges.has(prev)) {
      parts.push(yard);
      for (const [area, exit] of prev.exits ?? []) {
        const entrance = n.exits?.get(area);
        if (!entrance) continue;
        doors.add(exit);
        doors.add(entrance);
        break;
      }
    } else if (prev) {
      const door = plan.storeys[n.level].doors.find(d => d.rooms.includes(prev.index) && d.rooms.includes(n.index));
      if (door) doors.add(door);
    }
    parts.push(roomLabel(plan, n.room, fr));
  }
  return { rooms, doors, text: parts.join(' → ') };
}

export function accessProblem(plan: InteriorPlan, n: AccessNode) {
  const name = roomLabel(plan, n.room, fr);
  if (n.privateCellar) return t('La cave ne peut pas être desservie depuis une chambre. Cherchez une circulation ou une pièce de service.', 'A bedroom cannot serve the cellar. Use a passage or a service room.');
  if (n.incompatible) return t('Une porte relie une chambre à une pièce de service. Séparez leurs accès.', 'A door links sleeping and service rooms. Separate their entrances.');
  if (!n.reachable) return t(`${name} sans accès. Ouvrez une porte vers une circulation.`, `${name} has no access. Add a door to a passage.`);
  if (n.walkBlocked) return t(`${name} difficile à traverser. Vérifiez les passages étroits et les paliers.`, `${name} is hard to walk through. Check narrow passages and landings.`);
  if (n.stairs && !n.shared && !circulationRoom(n.room)) return t(`L’escalier traverse cette pièce. Prévoyez un palier.`, 'The stair crosses this room. Add a landing.');
  const via = [...n.edges].find(p => Number.isFinite(p.depth) && !p.shared && !circulationRoom(p.room));
  return via
    ? t(`${name} via une pièce privée ou de service (${roomLabel(plan, via.room, fr)}). Ajoutez un accès direct.`, `${name} via a private or service room (${roomLabel(plan, via.room, fr)}). Add direct access.`)
    : t(`${name} sans trajet public. Reliez la pièce au passage.`, `${name} lacks public access. Connect it to a passage.`);
}
