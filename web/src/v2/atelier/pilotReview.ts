import { dist } from '../../gen/core/geom';
import type { PlanDoor } from '../interiors/contract';
import { auditRoutes, circulationRoom, displayRoutes, type AccessNode } from './accessGraph';
import { fr, t } from './catalogue';
import { roomLabel } from './roomLabels';
import type { InteriorPlan, Shape } from './types';

export interface JoinReview {
  level: number;
  added: Shape[];
  blocked: number[];
  doors: PlanDoor[];
  passages: number;
  target: number;
  missingFront: boolean;
}

export function reviewJoin(previous: InteriorPlan, next: InteriorPlan, level: number, added: Shape[]): JoinReview {
  const prior = displayRoutes(previous);
  const old = previous.storeys[level];
  const current = next.storeys[level];
  const { review } = auditRoutes(next, next.ground ?? 0);
  // A pre-existing manual issue elsewhere must not veto an unrelated edit.
  const blocked = [...review].filter(n => n.level === level && !prior.review.has(prior.floors[level]?.[n.index])).map(n => n.index);
  const doors = current.doors.filter(d => !old.doors.some(o => o.rooms[0] === d.rooms[0] && o.rooms[1] === d.rooms[1] && dist(o.at, d.at) < 0.02));
  const passages = current.rooms.slice(old.rooms.length).filter(circulationRoom).length;
  const missingFront = old.doors.some(d => d.front) && !current.doors.some(d => d.front);
  const target = blocked[0] ?? (old.rooms.length < current.rooms.length ? old.rooms.length : doors[0]?.rooms[0] ?? 0);
  return { level, added, blocked, doors, passages, target, missingFront };
}

export function routeText(plan: InteriorPlan, selected: AccessNode) {
  const chain: AccessNode[] = [];
  for (let n: AccessNode | undefined = selected; n; n = n.parent) chain.unshift(n);
  const parts: string[] = [];
  if (chain[0]?.entry) {
    parts.push(chain[0].entry.front ? t('Entrée', 'Entrance') : plan.recipe === 'lodging' ? t('Cour', 'Courtyard') : t('Extérieur', 'Outside'));
  }
  for (const [i,n] of chain.entries()) {
    if (i && n.level !== chain[i-1].level) parts.push(t('Escalier', 'Stairs'));
    else if (i && !n.edges.has(chain[i-1])) parts.push(t('Cour', 'Courtyard'));
    parts.push(roomLabel(plan, n.room, fr));
  }
  return parts.join(' → ');
}

export function accessProblem(plan: InteriorPlan, n: AccessNode) {
  const name = roomLabel(plan, n.room, fr);
  if (!n.reachable) return t(`${name} sans accès. Ouvrez une porte vers une circulation.`, `${name} has no access. Add a door to a passage.`);
  if (n.stairs && !n.shared && !circulationRoom(n.room)) return t(`L’escalier traverse cette pièce. Prévoyez un palier.`, 'The stair crosses this room. Add a landing.');
  const via = [...n.edges].find(p => Number.isFinite(p.depth) && !p.shared && !circulationRoom(p.room));
  return via ? t(`${name} via une pièce privée ou de service (${roomLabel(plan, via.room, fr)}). Ajoutez un accès direct.`,
    `${name} via a private or service room (${roomLabel(plan, via.room, fr)}). Add direct access.`)
    : t(`${name} sans trajet public. Reliez la pièce au passage.`, `${name} lacks public access. Connect it to a passage.`);
}
