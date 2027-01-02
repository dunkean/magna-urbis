import { describe, expect, it, vi } from 'vitest';
import { city3dBuildings } from '../src/render/city3d/display';
import { BlockGrouping, blockPart, worldPaint, worldSeat } from '../src/render/world/buildingsBlocks';
import { BuildingBlockCache } from '../src/render/world/buildingsCache';
import { BuildingColorSlots } from '../src/render/world/buildingsSlots';
import { FacadePanels, drawPanels } from '../src/render/world/buildingsPanels';
import { batch, mockGl, relief, sources } from './helpers/worldBuildings';

describe('instanced facade panels', () => {
  const corner = (x: number, y: number) => [7 + x * 3, 2 + y * 4, 5 + x * 4, 0.8, 0, -0.6, x ? 3 : -0, y ? 2 : 0, -24.125, 120];
  const a = corner(0, 0),
    b = corner(1, 0),
    c = corner(1, 1),
    d = corner(0, 1);
  it('retains the diagonal, orientation, slot, exact UV signs and seat of both facade windings', () => {
    for (const [i, j] of [
      [b, d],
      [d, b],
    ])
      for (const order of [
        [a, c, j],
        [c, j, a],
        [j, a, c],
      ]) {
        const p = new FacadePanels(16);
        const input = new Float32Array([a, i, c, ...order].flat());
        expect(p.extract(input.slice())).toHaveLength(0);
        expect(p.count).toBe(1);
        expect([p.low, p.high]).toEqual([122, 126]);
        const v = p.data;
        function expand(x: number, y: number) {
          if (v[14]) [x, y] = [y, x];
          return [v[x * 2], v[4 + y], v[x * 2 + 1], v[6], 0, v[7], v[8 + 2 * x], v[9 + 2 * y], v[13], v[12]];
        }
        expect(new Float32Array([...expand(0, 0), ...expand(1, 0), ...expand(1, 1), ...expand(0, 1)])).toEqual(new Float32Array([a, i, c, j].flat()));
      }
  });
  it('keeps roof, seam, seat, lighting and nonrectangular exceptions intact between panels', () => {
    const wall = new Float32Array([a, b, c, a, c, d].flat());
    for (const field of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const special = wall.slice();
      special[30 + field] += 0.125;
      const p = new FacadePanels(16);
      expect(p.extract(new Float32Array([...wall, ...special, ...wall]))).toEqual(special);
      expect(p.count).toBe(2);
    }
  });
  it.each(['v2', 'crafted'] as const)('preserves the logical triangles in every cell, shadow selection and GPU lifetime in %s', roof => {
    const houses = sources(16, 45);
    for (const house of houses) (house as any).programme.massing[0].openings = 'regular';
    const heights = relief(900);
    const scene = city3dBuildings(batch(houses), { heightAt: () => 0 })!;
    const group = new BlockGrouping(scene, heights, heights.exaggeration);
    group.step(Infinity);
    const gl = mockGl(),
      cache = new BuildingBlockCache(gl, () => undefined);
    const paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none', roof }, group.altitudes, undefined, new BuildingColorSlots());
    const seat = worldSeat(heights, heights.exaggeration);
    cache.setBlocks(group.blocks);
    const slot = cache.slots[0],
      block = slot.block;
    slot.seen = 1;
    // The finest mesh the detail draws without its trim.
    const finest = roof === 'crafted' ? 1 : 2;
    slot.need = 1 << finest;
    cache.work(Infinity, 1, paint, seat, () => {});
    const level = slot.levels[finest]!,
      panels = level.panels!;
    expect(panels.cellFirst[16]).toBeGreaterThan(4 * houses.length);
    expect(slot.levels[4]?.panels).toBeUndefined();
    for (let i = 0; i < 16; i++) {
      const data = blockPart(block, finest, paint, seat, block.cells[i], block.cells[i + 1]);
      expect(level.cellFirst[i + 1] - level.cellFirst[i]).toBe(data.length / 10);
      let up = 0;
      for (let j = 0; j < data.length; j += 30) if (data[j + 4] > 0.04 * Math.hypot(data[j + 3], data[j + 4], data[j + 5])) up += 3;
      expect(level.shadow!.cellFirst[i + 1] - level.shadow!.cellFirst[i]).toBe(up);
    }
    vi.mocked(gl.vertexAttribPointer).mockClear();
    drawPanels(gl, level.buffer, panels, 2, 3);
    drawPanels(gl, level.buffer, panels, 2, 4);
    expect(gl.vertexAttribPointer).toHaveBeenCalledTimes(4);
    expect(gl.drawArraysInstanced).toHaveBeenLastCalledWith(gl.TRIANGLE_STRIP, 0, 4, 4);
    cache.clear();
    expect(gl.deleteVertexArray).toHaveBeenCalledWith(panels.vao);
    expect(cache.bytes).toBe(0);
  });
});
