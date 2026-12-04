import { describe, expect, it } from 'vitest';
import type { LiveFrame } from '../src/render/live/contract';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { TreeCoverage } from '../src/render/world/treesVisibility';

const relief = new TerrainHeights(new Float32Array(16).fill(100), 4, 40000, 0, 1);
function frame(scale: number, pitch = (55 * Math.PI) / 180, yaw = 0, dpr = 1, terrain = relief): LiveFrame {
  const camera = createFrameCamera(),
    view = { cx: 20000, cy: 20000, scale, pitch, yaw };
  frameCamera(camera, view, 1600, 900, 1600 * dpr, 900 * dpr, dpr, terrain);
  return { camera, view, cssW: 1600, cssH: 900, dpr } as unknown as LiveFrame;
}

describe('tree ground coverage', () => {
  it('keeps the rotated overhead map painted at every zoom', () => {
    const coverage = new TreeCoverage();
    for (const angle of [0, 0.02, 0.07]) for (const zoom of [2, 16, 64]) expect(coverage.opacity(frame(zoom, angle, 1.3), relief, 600)).toBe(0);
  });

  it('keeps nearby trees when lowering an orbit toward the horizon', () => {
    const coverage = new TreeCoverage();
    for (const degrees of [80, 85, 89]) expect(coverage.opacity(frame(2, (degrees * Math.PI) / 180), relief, 600)).toBe(1);
    const camera = createFrameCamera(),
      view = { cx: 20000, cy: 20000, scale: 2, pitch: Math.PI / 2, yaw: 0, eye: 102 };
    frameCamera(camera, view, 1600, 900, 1600, 900, 1, relief);
    expect(coverage.opacity({ camera, view, cssW: 1600, cssH: 900, dpr: 1 } as unknown as LiveFrame, relief, 600)).toBe(1);
  });

  it('does not fade the foreground when the horizon enters an orbit', () => {
    const coverage = new TreeCoverage();
    for (const scale of [1.8, 2.4, 3]) {
      let previous = 0;
      for (let degrees = 35; degrees <= 89; degrees++) {
        const opacity = coverage.opacity(frame(scale, (degrees * Math.PI) / 180), relief, 600);
        expect(opacity).toBeGreaterThanOrEqual(previous - 1e-8);
        previous = opacity;
      }
    }
  });

  it('hands the zoomed-out forest to the painted crowns and fades over a short zoom interval', () => {
    const coverage = new TreeCoverage();
    expect(coverage.opacity(frame(8), relief, 600)).toBe(1);
    expect(coverage.opacity(frame(0.3), relief, 600)).toBe(0);
    const fades = Array.from({ length: 81 }, (_, i) => coverage.opacity(frame(1 + i / 20), relief, 600));
    expect(fades.some(x => x > 0 && x < 1)).toBe(true);
    for (let i = 1; i < fades.length; i++) expect(fades[i]).toBeGreaterThanOrEqual(fades[i - 1]);
  });

  it('hands a whole small map back to the ground even when the depth slider covers its entire extent', () => {
    const terrain = new TerrainHeights(new Float32Array(16).fill(20), 4, 600, 0, 1);
    const camera = createFrameCamera(),
      view = { cx: 300, cy: 300, scale: 0.035, pitch: 0.9, yaw: 0 };
    frameCamera(camera, view, 2560, 1440, 3840, 2160, 1.5, terrain);
    expect(new TreeCoverage().opacity({ camera, view, cssW: 2560, cssH: 1440, dpr: 1.5 } as unknown as LiveFrame, terrain, 5000)).toBe(0);
  });

  it('uses the selected radius and the frame camera, independent of device pixels and heading on flat ground', () => {
    const coverage = new TreeCoverage(),
      opacity = coverage.opacity(frame(2), relief, 600);
    expect(coverage.opacity(frame(2, undefined, 0, 2), relief, 600)).toBeCloseTo(opacity, 6);
    expect(coverage.opacity(frame(2, undefined, 1.2), relief, 600)).toBeCloseTo(opacity, 6);
    expect(coverage.opacity(frame(0.6), relief, 5000)).toBe(1);
    expect(coverage.opacity(frame(16, (70 * Math.PI) / 180), relief, 600)).toBe(1);
  });

  it('measures the terrain actually drawn rather than a constant eye-distance cutoff', () => {
    const coverage = new TreeCoverage(),
      data = Float32Array.from({ length: 64 }, (_, i) => 100 + Math.floor(i / 8) * 100),
      hills = new TerrainHeights(data, 8, 40000, 0, 4);
    const a = coverage.opacity(frame(2), relief, 600),
      b = coverage.opacity(frame(2, undefined, 0, 1, hills), hills, 600);
    expect(b).not.toBe(a);
  });
});
