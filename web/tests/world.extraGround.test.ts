import { describe, it, expect, vi } from 'vitest';
import type { LiveFrame } from '../src/render/live/contract';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { createWorldBankPlantsLayer } from '../src/render/world/bankPlantsLayer';
import { cliffStrength } from '../src/render/world/cliffFace';
import { groundCoverSteps } from '../src/render/world/groundCover';
import type { TreeInputs } from '../src/render/terrain3dTrees';

const field = { x: 0, y: 0, n: 1, width: 1024, rgba: new Uint8Array(4), key: 'ridge' };
const hill: TreeInputs = { field, seed: 68, zone: 1, renderV2: 1, season: 0.5, climate: { temperature: 12, precipitation: 890 }, height: (x, y) => 50 + 0.6 * x + 0.8 * y, slope: () => 1, water: () => 0 };

describe('Extra ground cover', () => {
  it('only erodes the cliff in a grazing Extra view and keeps loose stones off the wall', () => {
    for (const mode of ['minimal', 'flat', 'v2'] as const) expect(cliffStrength(mode, 1.8, true)).toBe(0);
    expect(cliffStrength('crafted', 1.8, false)).toBe(0);
    expect(cliffStrength('crafted', 0, true)).toBe(0);
    expect(cliffStrength('crafted', 0.94, true)).toBe(0);
    expect(cliffStrength('crafted', 1.16, true)).toBeCloseTo(0.5);
    expect(cliffStrength('crafted', 1.8, true)).toBe(1);
    const wall = groundCoverSteps(hill, 4, 3);
    let result = wall.next();
    while (!result.done) result = wall.next();
    expect(result.value.count).toBe(0);
  });
  it('does no work overhead, shows small rocks on foot, then hides them on ascent even with a warm cache', () => {
    const height = new TerrainHeights(
      Float32Array.from({ length: 64 * 64 }, (_, i) => 20 + 11 * Math.floor(i / 64)),
      64,
      1024,
      0,
      1,
    );
    const gl = new Proxy({} as WebGL2RenderingContext, {
      get: (target, key) => {
        const memory = target as unknown as Record<string | symbol, unknown>;
        return (memory[key] ??= vi.fn(() => (String(key).startsWith('create') ? {} : true)));
      },
    });
    let extra = false;
    const layer = createWorldBankPlantsLayer(gl, { inputs: () => hill, terrain: () => height, shown: () => true, detail: () => (extra ? 'crafted' : 'v2'), distance: () => 600, invalidate: () => {} });
    const frame = (now: number, altitude?: number) => {
      const camera = createFrameCamera(),
        view = { cx: 512, cy: 512, scale: 1.5, pitch: altitude === undefined ? 0 : 1.36, yaw: 0, eye: altitude === undefined ? undefined : height.heightAt(512, 512) + altitude };
      frameCamera(camera, view, 1280, 720, 1280, 720, 1, height);
      return { now, gl, view, camera, quality: 'full', materialLight: { mode: 'physical' }, dpr: 1, cssW: 1280, cssH: 720, width: 1280, height: 720 } as unknown as LiveFrame;
    };
    try {
      const overhead = frame(0);
      layer.draw(overhead);
      expect(layer.work!(10, overhead)).toBe(false);
      expect(gl.createBuffer).not.toHaveBeenCalled();
      const high = frame(1, 1.7);
      layer.draw(high);
      layer.work!(Infinity, high);
      layer.draw(frame(2, 1.7));
      expect(layer.stats!()).toMatchObject({ grass: 0, rocks: 0, bytes: 0 });
      extra = true;
      for (let i = 1; i <= 80; i++) {
        const f = frame(i * 25, 1.7);
        layer.draw(f);
        if (!layer.work!(20, f) && i > 18) break;
      }
      layer.draw(frame(2400, 1.7));
      expect(layer.failure?.()).toBeFalsy();
      expect(layer.stats!().rocks).toBeGreaterThan(0);
      const allocated = layer.stats!().bytes;
      layer.draw(frame(2600, 90));
      expect(layer.stats!().rocks).toBe(0);
      layer.draw(frame(2800));
      expect(layer.stats!().drawCalls).toBe(0);
      layer.draw(frame(3000, 1.7));
      expect(layer.stats!().bytes).toBe(allocated);
      expect(layer.stats!().rocks).toBeGreaterThan(0);
      extra = false;
      layer.draw(frame(3100, 1.7));
      expect(layer.stats!()).toMatchObject({ grass: 0, rocks: 0, bytes: 0 });
      expect(gl.deleteBuffer).toHaveBeenCalled();
      extra = true;
      layer.draw({ ...frame(3200, 1.7), quality: 'light' });
      expect(layer.stats!()).toMatchObject({ grass: 0, rocks: 0, bytes: 0 });
    } finally {
      layer.dispose();
    }
  });
});
