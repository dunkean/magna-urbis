import { describe, expect, it } from 'vitest';
import { composeLevels, nextDraw, previewMetrics } from '../src/v2/atelier/composition';
import { example, level, part, readDesign } from '../src/v2/atelier/document';
import { LEVEL_LIMIT, rectangle } from '../src/v2/atelier/geometry';
import { townDesign } from '../src/v2/atelier/massing';

describe('atelier composition', () => {
  it('uses the ground footprint and counts basement space separately', () => {
    const base = example(true);
    const ground = base.levels[0];
    const top = base.levels[1];
    top.parts[0].extra = 6;
    ground.parts.push(part(rectangle({ x: -7, y: -4 }, { x: 7, y: 4 })));
    const d = composeLevels(base, 4, 2);
    expect(d.basements).toBe(2);
    expect(d.levels[2].id).toBe(ground.id);
    expect(d.levels.slice(0, 2).every(floor => floor.windows === 'none')).toBe(true);
    expect(d.levels[3].parts[0].extra).toBeUndefined();
    expect(d.levels[5].parts[0].extra).toBe(6);
    expect(new Set(d.levels.map(floor => floor.id)).size).toBe(6);
    const metrics = previewMetrics(d);
    expect(metrics).toMatchObject({ floors: 4, caves: 2, area: 160 });
    expect(metrics.height).toBeCloseTo(18.6);
    expect(base.levels).toHaveLength(2);
    expect(top.parts[0].extra).toBe(6);
  });

  it('reserves cave space within the shared level budget when height is automatic', () => {
    const d = composeLevels(example(true), 0, LEVEL_LIMIT - 1);
    expect(d.levels).toHaveLength(LEVEL_LIMIT);
    expect(d.basements).toBe(LEVEL_LIMIT - 1);
    expect(readDesign(JSON.stringify(d)).basements).toBe(LEVEL_LIMIT - 1);
  });

  it('draws different open sites on the same parcel without inheriting basement levels', async () => {
    const source = example(true);
    const d = { ...source, role: 'sacred_grove', basements: 1, levels: [level(), ...source.levels], setting: 'fantasy' as const };
    const first = await townDesign(d, 24, 22, 'site.round', 0.6, { varyOpenSite: true });
    const second = await townDesign({ ...d, seed: nextDraw(d.seed) }, 24, 22, 'site.round', 0.6, { varyOpenSite: true });
    expect(first.lot).toEqual(second.lot);
    expect(first.setting).toBe('fantasy');
    expect(first.basements).toBeUndefined();
    expect(first.levels).toHaveLength(1);
    expect(first.levels[0].parts[0].outer).not.toEqual(second.levels[0].parts[0].outer);
    expect(nextDraw(0xffff_ffff)).toBe(1);
  });
});
