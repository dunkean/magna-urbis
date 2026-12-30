import { describe, expect, it, vi } from 'vitest';
import type { DrapeTile, DrapeTiles } from '../src/render/world/contract';
import { TileRetreat } from '../src/render/world/tileRetreat';

const image = (extra: Partial<DrapeTile> = {}): DrapeTile => ({ page: 0, layer: 1, span: 1, u0: 0, v0: 0, ...extra });

describe('zoom-out at the edge of a modelled stand', () => {
  it.each([{ crownFree: true }, { bareLayer: 7, barePage: 1 }])('waits for the matching parent floor over %j', variant => {
    const retreat = new TileRetreat(), coarse = image({ floorPending: true });
    const child = image({ ...variant, layer: 4 });
    const recent = vi.fn((_tier: number, _x: number, _y: number, out: DrapeTile) => {
      Object.assign(out, child);
      return true;
    });
    const ground = { recent } as unknown as DrapeTiles;
    retreat.begin();
    retreat.shown(6, 12, 10, child);
    retreat.shown(6, 13, 10, image());
    retreat.begin();
    const missing = retreat.missing(5, 6, 5, 5, coarse, undefined, ground);
    expect(missing).not.toBe(0);
    expect(retreat.quadrant(0, missing, 6, 12, 10, 0, coarse, undefined, ground).tile.layer).toBe(4);
    expect(retreat.quadrant(0, missing, 6, 13, 10, 1, coarse, undefined, ground).tile.layer).toBe(1);
    expect(recent).toHaveBeenCalledTimes(1);
    for (const ready of [image({ bareLayer: 2 }), image({ crownFree: true }), image()]) {
      expect(retreat.missing(5, 6, 5, 5, ready, undefined, ground)).toBe(0);
    }
    retreat.clear();
    expect(retreat.missing(5, 6, 5, 5, coarse, undefined, ground)).toBe(0);
  });
});
