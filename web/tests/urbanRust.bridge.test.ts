import { describe, expect, it } from 'vitest';
import { defaultLayoutConfig, defaultParcelConfig, layoutExtent, normalizeLayoutConfig, normalizeParcelConfig, type Layout, type LayoutConfig, type Shape } from '../../rust/bridge/urban';

const box = (x: number, y: number, width: number): Shape => ({
  outer: [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + width },
    { x, y: y + width },
  ],
  holes: [],
});

describe('Rust urban configuration and framing boundary', () => {
  it('lets old planned links grow organically while retaining explicit geometric forms', () => {
    for (const family of ['auto', 'compact', 'composite', 'rectangle', 'polygon'] as const) {
      const result = normalizeLayoutConfig({ footprint: { mechanism: 'planned', family } }, true);
      expect(result.footprint.mechanism).toBe('auto');
      expect(result.footprint.family).toBe(family);
    }
  });
  it('retains legacy behaviour for old links while new scenes use the demographic budget', () => {
    const old = normalizeLayoutConfig({ count: 5, params: { fieldTwist: 0.4 } }, true);
    expect(old.scope).toBe('district');
    expect(old.footprint.mechanism).toBe('legacy');
    expect(old.footprint.budget).toBe('radius');
    expect(old.accessMode).toBe('cultural');
    const composed = normalizeLayoutConfig({ scope: 'settlement' }, true);
    expect(composed.scope).toBe('settlement');
    expect(composed.footprint.mechanism).toBe('legacy');
    expect(defaultLayoutConfig().footprint.budget).toBe('population');
    expect(defaultLayoutConfig().accessMode).toBe('adaptive');
    expect(defaultParcelConfig().operator).toBe('culture');
  });

  it('completes nested saved settings without losing valid zero values or mutating defaults', () => {
    const saved = { footprint: { mechanism: 'fusion' as const, family: 'archipelago' as const, irregularity: 0, orientation: 0, nuclei: 4 }, params: { fieldNoise: 0 } };
    const result = normalizeLayoutConfig(saved, true);
    expect(result.footprint).toMatchObject(saved.footprint);
    expect(result.footprint.budget).toBe('population');
    expect(result.footprint.aspect).toBeGreaterThan(0);
    result.footprint.nuclei = 6;
    result.params.fieldNoise = 1;
    expect(saved.footprint.nuclei).toBe(4);
    expect(saved.params.fieldNoise).toBe(0);
    expect(defaultLayoutConfig().footprint.nuclei).toBe(3);
  });

  it('preserves old growth while new scenes start with restrained dispersion', () => {
    const old = normalizeLayoutConfig({ footprint: { family: 'archipelago' } }, true);
    expect(old.footprint).toMatchObject({ cohesion: 1, satellites: 0, branchDepth: 0, gapSize: 60 });
    expect(normalizeLayoutConfig().footprint).toMatchObject({ cohesion: 0.85, satellites: 0.15, branchDepth: 0.2 });
    const saved = { footprint: { cohesion: 0, satellites: 0.6, branchDepth: 0.8, gapSize: 120 } };
    expect(normalizeLayoutConfig(JSON.parse(JSON.stringify(saved)), true).footprint).toMatchObject(saved.footprint);
  });

  it('frames all attributed disconnected components and falls back for legacy or micro scenes', () => {
    const layout: Layout = {
      key: 'islands',
      culture: 'european-organic',
      center: { x: 0, y: 0 },
      warnings: [],
      streets: [],
      blocks: [],
      quarters: [{ shape: box(0, 0, 10), phase: 0 }],
      structure: {
        version: 1,
        mechanism: 'fusion',
        family: 'archipelago',
        reserve: [],
        allocated: [box(0, 0, 10), box(100, 20, 20)],
        centers: [],
        districts: [],
        history: [],
        metrics: { targetArea: 500, allocatedArea: 500, streetArea: 0, reservedArea: 0, grossDensity: 100, plannedPopulation: 5, shortfallArea: 0, components: 2, accessAdded: 0 },
      },
    };
    expect(layoutExtent([layout])).toEqual({ center: { x: 60, y: 20 }, radius: 60 });
    expect(layoutExtent([{ ...layout, structure: undefined }])).toEqual({ center: { x: 5, y: 5 }, radius: 5 });
    expect(layoutExtent([])).toBeUndefined();
  });
});
