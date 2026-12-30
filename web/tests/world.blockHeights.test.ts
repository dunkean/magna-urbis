import { describe, expect, it, vi } from 'vitest';
import { BlockHeights } from '../src/render/world/blockHeights';
import { TerrainHeights } from '../src/render/world/heights';

describe('streaming block heights', () => {
  it('keeps exact samples through camera turns but never aliases distant blocks or maps', () => {
    const cache = new BlockHeights(48, 32);
    const terrain = new TerrainHeights(new Float32Array(4), 2, 2000, 0, 1);
    const read = vi.spyOn(terrain, 'heightAt').mockImplementation((x, y) => x + y / 8192);
    expect(cache.sync(terrain)).toBe(true);
    expect(cache.at(0, 0)).toBe(24 + 24 / 8192);
    expect(cache.sync(terrain)).toBe(false);
    expect(cache.at(0, 0)).toBe(24 + 24 / 8192);
    expect(read).toHaveBeenCalledTimes(1);
    expect(cache.at(32, 0)).toBe(1560 + 24 / 8192);
    expect(cache.at(0, 0)).toBe(24 + 24 / 8192);
    expect(read).toHaveBeenCalledTimes(3);
    cache.sync(new TerrainHeights(new Float32Array(4).fill(5), 2, 2000, 0, 1));
    expect(cache.at(0, 0)).toBeCloseTo(5);
  });

  it('discards the old ground on sculpt, town or river publication', () => {
    const terrain = new TerrainHeights(new Float32Array(4).fill(1), 2, 100, 0, 1);
    const cache = new BlockHeights(8, 32);
    cache.sync(terrain);
    expect(cache.at(2, 2)).toBeCloseTo(1);
    terrain.follow(new Float32Array(4).fill(2), { x0: 0, y0: 0, x1: 1, y1: 1 });
    cache.sync(terrain);
    expect(cache.at(2, 2)).toBeCloseTo(2);
    terrain.shape = { drawnAt: () => 3 } as unknown as TerrainHeights['shape'];
    cache.sync(terrain);
    expect(cache.at(2, 2)).toBeCloseTo(5);
    terrain.riverBed = { levelAt: () => 4.8 } as unknown as TerrainHeights['riverBed'];
    cache.sync(terrain);
    expect(cache.at(2, 2)).toBe(4.8);
  });
});
