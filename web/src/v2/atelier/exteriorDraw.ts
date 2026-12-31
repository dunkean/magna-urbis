import { floorLand, lacksSupport } from './planFootprint';
import type { Design } from './types';

// Compare occupied mass, not UUIDs, room functions, furniture or materials.
// Prioritise a different arrangement on ordinary rolls. A typed seed or
// a curated model is exact and must not silently jump to a different seed.
export function structure(d: Design) {
  return d.levels
    .slice(d.basements ?? 0)
    .map(l => {
      const ranges = l.parts.filter(p => !p.annexUse);
      return [ranges.length, ranges.reduce((n, p) => n + p.holes.length, 0), l.parts.length].join('/');
    })
    .join('|');
}
function envelope(d: Design) {
  return JSON.stringify(d.levels.slice(d.basements ?? 0).map(l => [l.height, l.parts.map(p => [p.outer, p.holes, p.extra, p.roof, p.pitch, p.turn])]));
}

export async function nextExterior(before: Design | undefined, seed: number, build: (seed: number) => Promise<Design>, check?: (candidate: Design) => Promise<Design>, signal?: AbortSignal) {
  const shape = before && structure(before),
    previous = before && envelope(before);
  const changed: Design[] = [];
  let rejected: unknown;
  const accept = async (candidate: Design) => {
    // Do this before room planning. Entrances via a bridge on a higher
    // floor can make a floating wing reachable despite having no support.
    const above = candidate.levels.slice(candidate.basements ?? 0);
    if (above.length > 1) {
      let lower = floorLand(above[0].parts);
      for (const l of above.slice(1)) {
        const upper = floorLand(l.parts);
        if (lacksSupport(upper, lower)) return undefined;
        lower = upper;
      }
    }
    try {
      return check ? await check(candidate) : candidate;
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'UnsuitableDraw') throw error;
      rejected = error;
      return undefined;
    }
  };
  for (let offset = 0; offset < 8; offset++) {
    signal?.throwIfAborted();
    const next = await build(((seed - 1 + offset) % 0xffffffff) + 1);
    signal?.throwIfAborted();
    if (structure(next) !== shape) {
      const plan = await accept(next);
      signal?.throwIfAborted();
      if (plan) return plan;
    } else if (envelope(next) !== previous) changed.push(next);
  }
  for (const candidate of changed) {
    signal?.throwIfAborted();
    const plan = await accept(candidate);
    signal?.throwIfAborted();
    if (plan) return plan;
  }
  if (rejected) throw rejected;
  return undefined;
}
