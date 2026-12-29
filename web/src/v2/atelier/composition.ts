import { addBasement } from './basement';
import { level, part } from './document';
import { area, combine, LEVEL_LIMIT } from './geometry';
import type { Design } from './types';

export const PROPOSALS = 6;
export const nextDraw = (draw: number) => (draw === 0xffff_ffff ? 1 : draw + 1);

/** Adjust only fresh massing. Saved models keep their authored layouts and levels. */
export function composeLevels(d: Design, floors: number, caves: number): Design {
  const count = floors || Math.min(d.levels.length, LEVEL_LIMIT - caves);
  const levels = d.levels.slice(0, count);
  const result = { ...d, levels };
  delete result.basements;
  const top = levels.at(-1)!;
  // A hall's extra wall height belongs to the roof, not to the repeated floors.
  if (levels.length < count) {
    levels[levels.length - 1] = { ...top, parts: top.parts.map(p => ({ ...p, extra: undefined })) };
    for (let i = levels.length; i < count; i++) {
      const parts = top.parts.map(p => part(structuredClone(p), p));
      if (i < count - 1) parts.forEach(p => delete p.extra);
      levels.push({ ...level(parts, top.height), windows: top.windows, wallMaterial: top.wallMaterial, coverMaterial: top.coverMaterial });
    }
  }
  for (let i = 0; i < caves; i++) addBasement(result);
  return result;
}

export function previewMetrics(d: Design) {
  const above = d.levels.slice(d.basements ?? 0);
  let eave = 0;
  let height = 0;
  for (const l of above) {
    eave += l.height;
    for (const p of l.parts) height = Math.max(height, eave + (p.extra ?? 0));
  }
  const ground = above[0];
  const land = ground?.parts.length ? combine(ground.parts, [], 'union') : [];
  const courts = land.reduce((n, shape) => n + shape.holes.length, 0);
  const structure = [
    courts,
    land.length,
    land
      .map(p => p.outer.length)
      .sort()
      .join(','),
    above.map(l => l.parts.length).join('/'),
  ].join(':');
  return { height, floors: above.length, caves: d.basements ?? 0, courts, wings: ground?.parts.length ?? 0, structure, area: land.reduce((total, p) => total + area(p), 0) };
}
