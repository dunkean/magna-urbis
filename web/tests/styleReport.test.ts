import { describe, expect, it } from 'vitest';
import { presetComposition, type PresetId } from '../src/render/composition';
import { LIVE_LAYER_ORDER } from '../src/render/live/contract';
import { liveStats } from '../src/render/live/liveStats';
import { styleReport } from '../src/render/style/report';
import { resolveStyle } from '../src/render/style/resolve';

const view = { cx: 1000, cy: 1000, scale: 1 };
const resolve = (id: PresetId) => resolveStyle({ style: 'parchment', composition: presetComposition(id) }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d');

describe('V2 style report', () => {
  it('reports the live order, in-ground natural water and an actual tilted tree draw for Satellite light', () => {
    const stats = liveStats();
    const previous = { active: stats.active, layers: stats.layers, drape: stats.drape, drapeLayers: stats.drapeLayers };
    const sample = { ready: true, standIn: false, drawCalls: 3, triangles: 90, ms: 1.25 };
    Object.assign(stats, { active: true, layers: { ground: sample, trees: sample }, drape: { tiles: 1 }, drapeLayers: ['overlay'] });
    try {
      const report = styleReport({ requested: resolve('satellite-light'), view: { ...view, pitch: 0.5 }, tier: 'light', groundBackend: 'webgl2', presentation: { presenter: 'composed', layers: { exact: [], furniture: false, groundWoods: false } } });
      expect(report.layers.filter(layer => layer.state === 'draped').map(layer => layer.id)).toEqual(['overlay']);
      expect(report.layers.map(layer => layer.id)).toEqual(['ground', 'overlay', ...LIVE_LAYER_ORDER.filter(id => id !== 'ground' && id !== 'overlay')]);
      expect(report.layers.find(layer => layer.id === 'ground')).toMatchObject({ program: 'world/terrainShader', inputs: { naturalWater: { look: 'natural' } } });
      expect(report.layers.find(layer => layer.id === 'water')).toMatchObject({ state: 'inactive' });
      expect(report.layers.find(layer => layer.id === 'overlay')).toMatchObject({ state: 'draped', owner: 'MapDrape via ground' });
      expect(report.layers.find(layer => layer.id === 'trees')).toMatchObject({ state: 'drawn', program: 'world/treesShader', cost: { cpuMs: 1.25 } });
    } finally {
      Object.assign(stats, previous);
    }
  });

  it('reports Illustration stamp order from the exact paint', () => {
    const report = styleReport({ requested: resolve('illustration'), groundBackend: 'cpu', tier: 'full', presentation: { presenter: 'fallback', exact: { order: ['ground', 'wash', 'water', 'stamps', 'overlay', 'text'], groundWoods: false } } });
    expect(report.layers.map(layer => layer.id)).toEqual(['ground', 'illustration wash', 'water', 'illustration stamps', 'overlay', 'text']);
    expect(report.layers.find(layer => layer.id === 'water')).toMatchObject({ program: 'SVG water raster on Canvas 2D' });
  });

  it('identifies the Minimal motion contour program and reports the measured overall paint', () => {
    const requested = resolve('minimal');
    const report = styleReport({ requested, tier: 'light', presentation: { presenter: 'minimal', view, contours: 'webgl2', cpuMs: 2.5 } });
    expect(report).toMatchObject({ presentedVariant: 'minimal', frameCpuMs: 2.5 });
    expect(report.layers.find(layer => layer.id === 'contours')).toMatchObject({ program: 'minimalContourPainter WebGL2 strip pass' });
    report.requested!.recipe.ground.contours = false;
    expect(requested.composition.recipe.ground.contours).toBe(true);
  });
});
