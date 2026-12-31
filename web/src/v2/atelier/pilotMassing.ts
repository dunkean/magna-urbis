import { indoorSanitation } from './habitat';
import { Rng } from '../../gen/core/rng';
import type { InteriorCard } from '../interiors/contract';
import { rectangle } from './geometry';
import { part } from './document';
import type { AnnexUse, Design } from './types';

const box = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });

// The Rust profiles read a gate, two side ranges and a rear range, or
// a single street house. Regenerate those same anchors on an interior
// reroll, even when a user has since changed the outer envelope.
export function coreCard(input: InteriorCard, seed?: number): InteriorCard {
  if (seed === undefined) return input;
  const card = structuredClone(input);
  const rng = new Rng('atelier/core/' + card.id + '/' + seed);
  const half = (min: number, max: number) => rng.int(2 * min, 2 * max) / 2;
  if (card.role === 'commerce.caravanserai') {
    const left = half(9.5, 13),
      right = half(9.5, 13),
      gate = half(3.5, 5);
    const start = -left - gate / 2,
      end = right + gate / 2;
    const side = half(12.5, 19),
      rear = half(5, 6.5);
    const a = half(5, 5.5),
      b = half(5, 5.5);
    const wings = [box(start, 11, left, 5), box(start, 11 - side - rear, end - start, rear), box(gate / 2, 11, right, 5), box(start, 11 - side, a, side), box(end - b, 11 - side, b, side)];
    card.bodies.forEach((body, i) => (body.outline = wings[i].outer));
  } else {
    const body = card.bodies[0];
    const w = body.outline[1].x + half(0, 2.5),
      h = body.outline[2].y + half(0, 3);
    body.outline = box(0, 0, w, h).outer;
    card.entrance.x = w / 2;
  }
  return card;
}

export function growSite(d: Design, seed: number) {
  const rng = new Rng('atelier/site/' + d.role + '/' + seed);
  d.massingSeed = seed;
  const parts = d.levels[d.basements ?? 0].parts;
  const points = parts.flatMap(p => p.outer);
  const west = Math.min(...points.map(p => p.x)),
    east = Math.max(...points.map(p => p.x));
  const north = Math.min(...points.map(p => p.y)),
    south = Math.max(...points.map(p => p.y));
  const khan = d.role === 'commerce.caravanserai';
  const shop = d.role === 'commerce.shop';
  const side = rng.chance(0.5);
  const shed = (x: number, y: number, w: number, h: number, use?: AnnexUse) => {
    const p = part(box(x, y, w, h));
    if (use) p.annexUse = use;
    parts.push(p);
  };
  const attached = rng.chance(0.65);
  const width = khan ? rng.int(5, 11) : rng.int(3, 5);
  const depth = khan ? rng.int(5, 13) : rng.int(3, 5);
  const gap = attached ? 0 : rng.int(2, 4);
  const y = khan ? rng.int(0, 2) + north : rng.int(0, Math.floor(south - depth));
  const x = side ? west - gap - width : east + gap;
  shed(x, y, width, depth, attached ? undefined : shop || khan ? 'workshop' : 'store');
  // Return wing, service yard or a separate back building.
  if (khan && attached && rng.chance(0.6)) {
    const span = rng.int(8, 12);
    shed(side ? x - span : x + width, y - rng.int(0, 3), span, rng.int(9, 13));
  } else if (rng.chance(0.6)) {
    const w = rng.int(3, 5),
      h = rng.int(3, 5);
    shed(side ? east - w : west, khan ? north - h - 2 : south + 2, w, h, khan ? 'store' : 'workshop');
  }
  if (!indoorSanitation(d.culture) && rng.chance(khan ? 0.45 : 0.3)) shed(side ? east + 2 : west - 4, south - 2, 2, 2, 'privy');
  const all = parts.flatMap(p => p.outer);
  const span = (axis: 'x' | 'y') => Math.max(...all.map(p => p[axis])) - Math.min(...all.map(p => p[axis])) + 2;
  d.lot = { width: span('x'), depth: span('y'), wealth: d.lot?.wealth ?? 0.55 };
}
