import type { InteriorCard } from '../interiors/contract';
import { combine } from './geometry';
import { footprintOf, shape, type Footprint } from './planFootprint';

/** Reconstruct the original wings even when Union has dissolved their seams.
 * The sample must still fit in full, including around any newly drawn voids.
 * Keep the actual floor indices so cellars and inserted floors stay in place. */
export function pilotEnvelope(sample: InteriorCard, maps: Footprint[], ground: number) {
  const depth = Math.max(...sample.bodies.map(b => b.floors));
  // Single rectangular houses can be resized natively. Preserve their
  // existing generator instead of making a thin extension on every side.
  const base = maps[ground];
  if (depth === 1 && sample.bodies.length === 1 && base.bodies.length === 1 && base.bodies[0].length === 4 && base.bodies[0].every((v, i, ring) => v.x === ring[(i + 1) % 4].x || v.y === ring[(i + 1) % 4].y)) return;
  const template = Array.from({ length: depth }, (_, k) => {
    const wings = sample.bodies.filter(b => b.floors > k).map(b => shape(b.outline));
    return footprintOf(combine(wings, [], 'union'), wings);
  });
  const contains = (i: number, base: Footprint) => maps[i].land.length && !combine(base.land, maps[i].land, 'difference').length;
  const slots: number[] = [];
  for (const [k, base] of template.entries()) {
    let i = k ? slots[k - 1] + 1 : ground;
    if (k) {
      // In a khan, a repeated five-wing floor also covers the two towers.
      // Prefer the actual setback, even when it has gained a third wing.
      let full: number | undefined;
      for (; i < maps.length; i++) {
        if (!contains(i, base)) continue;
        if (base.bodies.length === template[0].bodies.length || !contains(i, template[0])) break;
        full = i;
      }
      if (i === maps.length && full !== undefined) i = full;
    }
    if (i >= maps.length || !contains(i, base)) return;
    slots.push(i);
  }
  const bases = maps.map((m, i) => {
    const k = slots.indexOf(i);
    if (k >= 0) return template[k];
    // A duplicated floor or a cellar may include the same added area.
    if (contains(i, template[0])) return template[0];
    const top = template[depth - 1];
    return i > ground && contains(i, top) ? top : m;
  });
  const additions = maps.map((m, i) => (m === bases[i] ? [] : combine(m.land, bases[i].land, 'difference')));
  if (!additions.some(a => a.length)) return;
  return { slots, bases, additions };
}
