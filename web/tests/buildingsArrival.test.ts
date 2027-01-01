import { describe, expect, it, vi } from 'vitest';
import { city3dBuildings } from '../src/render/city3d/display';
import type { LiveFrame } from '../src/render/live/contract';
import { BlockGrouping, blockPart, worldPaint, worldSeat } from '../src/render/world/buildingsBlocks';
import { BuildingBlockCache } from '../src/render/world/buildingsCache';
import { createWorldBuildingsLayer } from '../src/render/world/buildingsLayer';
import { BUILDING_STRIDE } from '../src/render/world/buildingsMesh';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { batch, mockGl, rawOf, relief, sources } from './helpers/worldBuildings';

function town(count: number) {
  const gl = mockGl(),
    heights = relief(2400),
    scene = city3dBuildings(batch(sources(count, 300)), { heightAt: rawOf(heights) })!,
    grouping = new BlockGrouping(scene, heights, heights.exaggeration);
  expect(grouping.step(Infinity)).toBe(true);
  const paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, grouping.altitudes),
    seat = worldSeat(heights, heights.exaggeration);
  return { gl, heights, scene, paint, seat, blocks: grouping.blocks };
}

describe('approaching a town in a tilted view', () => {
  it('covers the next street with pitched roofs, then finishes nearby houses before distant boxes and offscreen work', () => {
    const { gl, paint, seat, blocks } = town(4),
      cache = new BuildingBlockCache(gl, () => undefined);
    cache.setBlocks(blocks);
    // Begin preparing the first offscreen block. The camera moves before it can upload.
    expect(cache.work(0, 0, paint, seat, () => {})).toBe(true);
    const [outside, far, street, near] = cache.slots;
    Object.assign(far, { seen: 1, need: 4, depth: 1200 });
    Object.assign(street, { seen: 1, need: 2, depth: 200 });
    Object.assign(near, { seen: 1, need: 1, depth: 50 });
    cache.requested([far, street, near], 3, 1, true);
    expect(cache.work(Infinity, 1, paint, seat, () => {})).toBe(false);
    const made = vi.mocked(gl.createVertexArray).mock.results.map(result => result.value),
      order = (slot: typeof near, level: number) => made.indexOf(slot.levels[level]!.vao);
    expect(order(near, 1)).toBeLessThan(order(street, 1));
    expect(order(street, 1)).toBeLessThan(order(near, 0));
    expect(order(near, 0)).toBeLessThan(order(far, 2));
    expect(order(near, 0)).toBeLessThan(order(outside, 2));
    expect(far.levels[1]).toBeUndefined();
    const pitched = (level: number) => {
      const data = blockPart(near.block, level, paint, seat, 0, 1);
      // The material code scales the normal. An inclined pan has both vertical and horizontal components.
      for (let i = 0; i < data.length; i += BUILDING_STRIDE) if (data[i + 4] > 0 && Math.hypot(data[i + 3], data[i + 5]) > 0) return true;
      return false;
    };
    expect(pitched(1)).toBe(true);
    expect(pitched(2)).toBe(false);
    cache.clear();
  });

  it('replaces resident boxes after one roof upload while the detailed level is still pending', () => {
    const { gl, heights, scene, paint } = town(1);
    const layer = createWorldBuildingsLayer(gl, { scene: () => scene, terrain: () => heights, appearance: () => paint.appearance, topView: () => true, invalidate() {} });
    const frame = (scale: number, pitch: number) => {
      const view = { cx: 300, cy: 300, scale, pitch },
        camera = createFrameCamera();
      frameCamera(camera, view, 1600, 900, 1600, 900, 1, heights);
      return { gl, view, camera, width: 1600, height: 900, cssW: 1600, cssH: 900, dpr: 1, now: 0, moving: false, quality: 'full' } as unknown as LiveFrame;
    };
    const far = frame(0.08, 0),
      close = frame(5, 0.6);
    let time = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => time);
    try {
      layer.draw(far);
      while (layer.work!(Infinity, far));
      layer.draw(far);
      const boxes = layer.stats!().triangles;
      expect(boxes).toBeGreaterThan(0);
      layer.draw(close);
      expect(layer.stats!().triangles).toBe(boxes);
      // End the work slice when the first level is installed. No wall-clock timing assumptions.
      vi.mocked(gl.createVertexArray).mockImplementation(() => {
        time += 10;
        return {} as WebGLVertexArrayObject;
      });
      expect(layer.work!(5, close)).toBe(true);
      layer.draw(close);
      expect(layer.stats!().triangles).toBeGreaterThan(boxes);
      expect(layer.presented()).toBe(false);
      while (layer.work!(Infinity, close));
      layer.draw(close);
      expect(layer.presented()).toBe(true);
    } finally {
      clock.mockRestore();
      layer.dispose();
    }
  });

  it('keeps the town on screen while the Ultra program links, then reuses its sun map until the view target moves', () => {
    const { gl, heights, scene } = town(4);
    let roof: 'crafted' | 'ultra' = 'crafted',
      linked = true;
    const appearances = { crafted: { style: 'cartographic', diagnostic: 'none', roof: 'crafted' }, ultra: { style: 'cartographic', diagnostic: 'none', roof: 'ultra' } } as const;
    const layer = createWorldBuildingsLayer(gl, { scene: () => scene, terrain: () => heights, appearance: () => appearances[roof], invalidate() {} });
    vi.mocked(gl.getExtension).mockReturnValue({});
    vi.mocked(gl.checkFramebufferStatus).mockReturnValue(gl.FRAMEBUFFER_COMPLETE);
    vi.mocked(gl.getProgramParameter).mockImplementation(() => linked);
    const draw = (cx: number) => {
      const view = { cx, cy: 300, scale: 12, pitch: 0.6 },
        camera = createFrameCamera();
      frameCamera(camera, view, 1600, 900, 1600, 900, 1, heights);
      const frame = { gl, view, camera, width: 1600, height: 900, cssW: 1600, cssH: 900, dpr: 1, now: 0, moving: false, quality: 'full' } as unknown as LiveFrame;
      vi.mocked(gl.useProgram).mockClear();
      vi.mocked(gl.polygonOffset).mockClear();
      layer.draw(frame);
      return { frame, program: vi.mocked(gl.useProgram).mock.calls[0]?.[0], sunPasses: vi.mocked(gl.polygonOffset).mock.calls.filter(([factor]) => factor === 1.2).length };
    };
    const settle = () => {
      for (let i = 0; i < 30; i++) layer.work!(Infinity, draw(300).frame);
    };
    settle();
    const extra = draw(300);
    expect(layer.stats!().triangles).toBeGreaterThan(0);

    roof = 'ultra';
    linked = false;
    settle();
    const waiting = draw(300);
    expect(layer.stats!().triangles).toBeGreaterThan(0);
    expect(waiting.program).toBe(extra.program);
    expect(layer.presented()).toBe(false);

    linked = true;
    settle();
    const ultra = draw(300);
    expect(layer.stats!().triangles).toBeGreaterThan(0);
    expect(ultra.program).not.toBe(extra.program);
    expect(ultra.sunPasses).toBe(0);
    expect(draw(310).sunPasses).toBe(1);
    expect(draw(310).sunPasses).toBe(0);

    roof = 'crafted';
    layer.work!(Infinity, ultra.frame);
    expect(draw(310).program).toBe(extra.program);
    layer.dispose();
  });
});
