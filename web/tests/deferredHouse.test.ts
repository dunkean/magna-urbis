import { describe, expect, it, vi } from 'vitest';
import { city3dScene } from '../src/render/city3d/scene';
import { overviewRoof } from '../src/render/city3d/packedRoof';
import { BlockGrouping, blockPart, worldPaint, worldSeat } from '../src/render/world/buildingsBlocks';
import { BuildingColorSlots } from '../src/render/world/buildingsSlots';
import { FacadePanels, PANEL_STRIDE } from '../src/render/world/buildingsPanels';
import { batch, relief, sources } from './helpers/worldBuildings';

function town(n: number) {
  const houses = sources(n, 24);
  for (const house of houses) (house as any).programme.massing[0].openings = 'regular';
  return batch(houses);
}

describe('streaming a town from its sites', () => {
  it('keeps sloping entrances, basement windows and foundations after the terrain sampler changes', () => {
    const source = town(1);
    const before = JSON.stringify(source);
    const heightAt = vi.fn((x: number) => 70 + (x - 300) * 0.83);
    const reference = city3dScene(source, { heightAt }).buildings[0].volumes[0];
    const volume = city3dScene(source, { heightAt, deferRoofs: true }).buildings[0].volumes[0];
    heightAt.mockImplementation(() => {
      throw Error('stale terrain read');
    });
    expect(volume.foundation).toEqual(reference.foundation);
    const top = overviewRoof(volume);
    const n = top.faces.length;
    expect(n).toBeLessThan(reference.roof_mesh.faces.length);
    expect(volume.roof_mesh).toEqual(reference.roof_mesh);
    expect(top.faces.length).toBe(n);
    expect(JSON.stringify(source)).toBe(before);
  });

  it('rebuilds evicted shells and packed near meshes without changing face order', () => {
    const source = town(530);
    const scene = city3dScene(source, { deferRoofs: true });
    const first = scene.buildings[0].volumes[0];
    const shell = overviewRoof(first);
    for (const building of scene.buildings) overviewRoof(building.volumes[0]);
    expect(overviewRoof(first)).toEqual(shell);
    const detail = first.roof_mesh;
    for (const building of scene.buildings) void building.volumes[0].roof_mesh;
    expect(first.roof_mesh).toEqual(detail);
    expect(first.roof_mesh).toEqual(city3dScene(batch([source.buildings[0]])).buildings[0].volumes[0].roof_mesh);
  });

  it.each(['v2', 'crafted'] as const)('preserves vertices, paint and instanced panels at each level in %s', roof => {
    const source = town(9);
    const heights = relief(900);
    const seat = worldSeat(heights, heights.exaggeration);
    const prepare = (deferRoofs: boolean) => {
      const scene = city3dScene(source, { deferRoofs, heightAt: (x, y) => 50 + 0.18 * x - 0.04 * y });
      const group = new BlockGrouping(scene, heights, heights.exaggeration);
      group.step(Infinity);
      const paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none', roof }, group.altitudes, undefined, new BuildingColorSlots());
      const block = group.blocks[0];
      return (level: number, panels?: FacadePanels) => blockPart(block, level, paint, seat, 0, block.buildings.length, panels);
    };
    const direct = prepare(false);
    const streamed = prepare(true);
    for (const level of [2, 1, 0, 1]) {
      const expected = direct(level);
      const actual = streamed(level);
      expect(Buffer.from(actual.buffer, actual.byteOffset, actual.byteLength).equals(Buffer.from(expected.buffer, expected.byteOffset, expected.byteLength))).toBe(true);
    }
    const previous = new FacadePanels(16),
      current = new FacadePanels(16);
    const expected = previous.extract(direct(0));
    const actual = streamed(0, current);
    expect(current.count).toBeGreaterThan(0);
    expect(current.count).toEqual(previous.count);
    expect(current.data.subarray(0, current.count * PANEL_STRIDE)).toEqual(previous.data.subarray(0, previous.count * PANEL_STRIDE));
    expect(actual).toEqual(expected);
  });
});
