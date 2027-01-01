import { indoorSanitation } from './habitat';
import { Rng } from '../../gen/core/rng';
import { level, part } from './document';
import { area, polygon, rectangle } from './geometry';
import { clip } from './planFootprint';
import { stackFlights } from './treeHabitat';
import type { Design, PlanStorey, Point } from './types';

export const towers: Record<string, [string, string]> = {
  'sky.terraces': ['Jardins suspendus', 'Hanging gardens'],
  'sky.twist': ['Tour hélicoïdale', 'Twisting tower'],
  'sky.crown': ['Couronne en porte-à-faux', 'Cantilevered crown'],
  'sky.needle': ['Flèche à gradins', 'Stepped spire'],
  'sky.sails': ['Voiles décalées', 'Offset sails'],
};

// An occupied central band crosses the entire stack. Even the narrowest
// setbacks leave space for the common stairs, WC and two office suites.
export function highRise(variant: string, culture: string, width: number, depth: number, wealth: number, seed: number) {
  const keys = Object.keys(towers);
  const form = Object.hasOwn(towers, variant) ? variant : keys[((seed ^ (seed >>> 5)) >>> 0) % keys.length];
  const rng = new Rng('sky/' + culture + '/' + seed);
  const urban = indoorSanitation(culture);
  const height = Math.min(31, (urban ? 21 : 15) + Math.round(wealth * 6) + rng.int(0, 4));
  const size = Math.min(16, (Math.min(width, depth) - 0.6) / 2);
  const direction = rng.chance(0.5) ? 1 : -1;
  const rngTwist = rng.range(0.45, 0.75);
  const podium = rng.int(2, 4);
  const storeys = Array.from({ length: height }, (_, i) => {
    const t = (i - podium) / (height - 1 - podium);
    const step = Math.floor(Math.max(0, t) * 4);
    let w = size,
      h = size * 0.88,
      dx = 0,
      dz = 0,
      turn = 0,
      bevel = 0.15;
    if (i >= podium)
      switch (form) {
        case 'sky.terraces':
          w = size * (0.96 - step * 0.09);
          h = size * (0.9 - step * 0.055);
          dx = direction * (size - w) * 0.66;
          dz = -(size * 0.9 - h) * 0.5;
          break;
        case 'sky.twist':
          turn = t * direction * Math.PI * rngTwist;
          w = size * 0.74;
          h = size * 0.66;
          bevel = 0.23;
          break;
        case 'sky.crown': {
          const flare = t < 0.7 ? 0 : Math.min(1, (t - 0.7) / 0.16);
          w = size * (0.56 + flare * 0.43);
          h = size * (0.58 + flare * 0.28);
          bevel = 0.46;
          break;
        }
        case 'sky.needle':
          w = size * (0.9 - 0.105 * step);
          h = size * (0.85 - 0.09 * step);
          bevel = 0.38;
          break;
        case 'sky.sails': {
          const side = step % 2 ? 1 : -1;
          w = size * 0.73;
          h = size * (0.9 - 0.21 * t);
          dx = direction * side * size * 0.24;
          dz = size * 0.09 * side;
          bevel = 0.28;
          break;
        }
      }
    const b = Math.min(w, h) * bevel;
    const ring = [
      [-w + b, -h],
      [w - b, -h],
      [w, -h + b],
      [w, h - b],
      [w - b, h],
      [-w + b, h],
      [-w, h - b],
      [-w, -h + b],
    ];
    const slab = part(polygon(ring.map(([x, y]) => ({ x: dx + x * Math.cos(turn) - y * Math.sin(turn), y: dz + y * Math.cos(turn) + x * Math.sin(turn) }))));
    slab.roof = 'flat';
    const l = level([slab], i === 0 ? 5.4 : i < podium ? 4.3 : 3.5);
    l.windows = 'more';
    if (urban) l.wallMaterial = i < podium || (form === 'sky.crown' && t >= 0.7) ? 'steel' : 'glass';
    return l;
  });
  return { levels: storeys, entrance: { x: 0, y: size * 0.88 } };
}

export function highRiseFloors(d: Design): PlanStorey[] | undefined {
  if (d.role !== 'commerce.skyscraper' || d.variant === 'mu.city' || d.basements || d.levels.length < 3) return;
  const floors: PlanStorey[] = [];
  for (const [i, l] of d.levels.entries()) {
    if (l.parts.length !== 1 || l.parts[0].holes.length || l.extend || l.looseWalls?.length || l.authored) return;
    const p = l.parts[0];
    const s: PlanStorey = { rooms: [], doors: [], windows: [], hearths: [], stairs: [], checkedAccess: true };
    const band = (x: number, y: number, x2: number, y2: number, kind: PlanStorey['rooms'][number]['kind'], purpose?: string) => {
      const wc = rectangle({ x: 2.2, y: -1.15 }, { x: 5.2, y: 1.15 });
      const bay = rectangle({ x, y }, { x: x2, y: y2 });
      // Return the facade side of the service bay to the adjacent office.
      const bounds = kind === 'privy' ? [wc] : x === 2.2 && y === 1.15 ? clip([rectangle({ x, y: -1.15 }, { x: x2, y: y2 })], [wc], 'difference') : [bay];
      const pieces = clip([p], bounds, 'intersection');
      if (pieces.length !== 1 || area(pieces[0]) < 3) return false;
      s.rooms.push({ kind, purpose, area: area(pieces[0]), outline: pieces[0].outer, body: 0 });
      return true;
    };
    if (!band(-2.2, -50, 2.2, 50, i ? 'passage' : 'hall')) return;
    if (!i) s.doors.push({ rooms: [0, null], front: true, at: { x: 0, y: Math.max(...p.outer.map(q => q.y)) }, along: { x: 1, y: 0 }, width: 1.9 });
    const rng = new Rng('offices/' + d.seed + '/' + l.seed + '/' + i);
    for (const side of [1, -1]) {
      const x = side * 2.2;
      const bays = side === 1 ? [-50, -1.15, 1.15, 50] : [-50, rng.range(-0.65, 0.65), 50];
      for (let j = 1; j < bays.length; j++) {
        const wc = side === 1 && j === 2;
        const purpose = wc ? undefined : !i && side < 0 ? (j === 1 ? 'reception' : 'parlour') : side < 0 && j === 1 && rng.chance(0.42) ? (i % 2 ? 'archive' : 'council') : 'office';
        if (!band(x, bays[j - 1], side * 50, bays[j], wc ? 'privy' : 'parlour', purpose)) return;
        const r = s.rooms.at(-1)!;
        const edge = r.outline.filter(q => Math.abs(q.x - x) < 0.001).map(q => q.y);
        if (edge.length < 2 || Math.max(...edge) - Math.min(...edge) < 1.55) return;
        const at: Point = { x, y: (Math.min(...edge) + Math.max(...edge)) / 2 };
        s.doors.push({ rooms: [0, s.rooms.length - 1], front: false, at, along: { x: 0, y: 1 }, width: 0.95 });
      }
    }
    floors.push(s);
  }
  return stackFlights(d.levels, floors, 3.3);
}
