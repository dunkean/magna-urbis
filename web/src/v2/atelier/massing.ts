import type { FreePlotBuilding } from '../../../../rust/bridge/urbanFreePlot';
import { combine, valid } from './geometry';
import { level, part } from './document';
import type { Design, Part } from './types';

/** Free-plot returns town masses with independent eaves. Resolve overlaps once at
 * each horizontal cut, so a tower gets its own editable surface through a wing. */
export function storeysOf(building: FreePlotBuilding) {
  const sources = building.parts
    .filter(p => valid(p.shape))
    .map(p => ({ ...p, count: Math.max(1, Math.round(p.massing.floors || 1)) }))
    .sort((a, b) => b.count - a.count);
  if (!sources.length || sources.length !== building.parts.length) throw Error('MU · Invalid footprint');
  if (sources[0].count > 32) throw Error('MU · 32 floors maximum');
  return Array.from({ length: sources[0].count }, (_, i) => {
    const parts: Part[] = [];
    const heights: number[] = [];
    for (const { shape, massing, count } of sources) {
      if (count <= i) continue;
      const pieces = parts.length ? combine([shape], parts, 'difference') : [shape];
      for (const s of pieces) {
        const p = part(s);
        p.roof = massing.roof;
        p.pitch = p.roof === 'flat' ? 0 : 35;
        heights.push(massing.eave_m / count);
        parts.push(p);
      }
    }
    const height = Math.min(15, Math.max(2.2, Math.round(Math.min(...heights) * 10) / 10));
    parts.forEach((p, j) => {
      const extra = Math.round((heights[j] - height) * 10) / 10;
      if (extra > 0) p.extra = Math.min(60, extra);
    });
    return level(parts, height);
  });
}

export async function townDesign(d: Design, width: number, depth: number): Promise<Design> {
  const { urbanFreePlot } = await import('../../../../rust/bridge/urbanFreePlot');
  const seed = d.seed + 1;
  const result = await urbanFreePlot({ role: d.role, culture: d.culture, width, depth, wealth: 0.55, seed: 'atelier-' + seed });
  return { ...d, seed, levels: storeysOf(result), entrance: { x: 0, y: depth / 2 } };
}
