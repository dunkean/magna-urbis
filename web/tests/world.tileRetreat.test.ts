import { describe, expect, it, vi } from 'vitest';
import { DrapeCoverage, type DrapeTile, type DrapeTiles } from '../src/render/world/contract';
import { quadrantOf, TileRetreat } from '../src/render/world/tileRetreat';
import { MAX_SQUARE_FADES, SquareFades } from '../src/render/world/squareFades';

const image = (extra: Partial<DrapeTile> = {}): DrapeTile => ({ page: 0, layer: 1, span: 1, u0: 0, v0: 0, ...extra });

describe('zoom-out at the edge of a modelled stand', () => {
  it.each([45, 135])('reverses a ground fade continuously after %i ms', elapsed => {
    const fades = new SquareFades(),
      ground = { hold: () => true } as unknown as DrapeTiles;
    const a = image({ source: { slot: 1 } }),
      b = image({ source: { slot: 2 } });
    const show = (now: number, tile: DrapeTile) => {
      fades.begin();
      return fades.shows(2, 1, 0, tile, undefined, now, true, ground, undefined);
    };
    show(0, a);
    show(10, b);
    const opacityA = show(10 + elapsed, b)!.strength;
    const reversed = show(10 + elapsed, a)!;
    expect(reversed.from.tile.source).toBe(b.source);
    expect(reversed.strength).toBeCloseTo(1 - opacityA);
    expect(reversed.from).not.toHaveProperty('from');
    expect(show(10 + 2 * elapsed, a)).toBeUndefined();
  });

  it('subdivides the floor UV independently of a sharper outside map and clears it on a matched pair', () => {
    const out = image();
    quadrantOf(out, image({ bareLayer: 7, bareU0: 0.5, bareV0: 0, bareSpan: 0.25 }), 3);
    expect(out).toMatchObject({ u0: 0.5, v0: 0.5, span: 0.5, bareU0: 0.625, bareV0: 0.125, bareSpan: 0.125 });
    quadrantOf(out, image({ bareLayer: 5 }), 0);
    expect(out.bareSpan).toBeUndefined();
  });

  it.each([0, 1 << DrapeCoverage.YardTrees, 1 << DrapeCoverage.SheetTrees])('does not fade old crowns back over the live stand (channel %i)', mask => {
    const fades = new SquareFades(),
      source = { hold: () => true } as unknown as DrapeTiles;
    const show = (now: number, active: boolean) => {
      fades.begin();
      return fades.shows(2, 1, 0, image({ source: { slot: now }, crownFree: !mask && active }), image({ source: { slot: now }, coverage: active ? mask : 0 }), now, true, source, source);
    };
    expect(show(0, false)).toBeUndefined();
    expect(show(16, false)).toBeDefined();
    expect(show(32, true)).toBeUndefined();
    expect(show(48, true)).toBeDefined();
    expect(show(64, false)).toBeUndefined();
  });

  it('does not resurrect old imagery that never fit the previous draw', () => {
    const fades = new SquareFades(),
      hold = vi.fn(() => true);
    const source = { hold } as unknown as DrapeTiles;
    const old = image({ source: { slot: 1 } }),
      next = image({ source: { slot: 2 } });
    const show = (key: number, tile: DrapeTile, now: number) => fades.shows(key, -1, 0, tile, undefined, now, true, source, undefined);
    fades.begin();
    for (let i = 0; i <= MAX_SQUARE_FADES; i++) show(i, old, 0);
    fades.begin();
    for (let i = 0; i < MAX_SQUARE_FADES; i++) expect(show(i, next, 16)).toBeDefined();
    expect(show(MAX_SQUARE_FADES, next, 16)).toBeUndefined();
    expect(hold).toHaveBeenCalledTimes(MAX_SQUARE_FADES);
    expect(fades.trim(1)).toBe(1);
    fades.begin();
    expect(show(0, next, 32)).toBeDefined();
    expect(show(1, next, 32)).toBeUndefined();
    expect(show(MAX_SQUARE_FADES, next, 32)).toBeUndefined();
  });

  it('immediately shows sharper roads even while the ground is fading', () => {
    const fades = new SquareFades(),
      source = { hold: () => true } as unknown as DrapeTiles;
    const base = image({ source: { slot: 1 } });
    const show = (now: number, ground: DrapeTile, span: number) => {
      fades.begin();
      return fades.shows(2, 1, 0, ground, image({ source: { slot: now }, span }), now, true, source, source);
    };
    expect(show(0, base, 0.125)).toBeUndefined();
    expect(show(16, base, 0.25)).toBeUndefined();
    const next = image({ source: { slot: 2 } });
    expect(show(32, next, 0.5)?.from.ink?.span).toBe(0.5);
    expect(show(48, next, 1)?.from.ink?.span).toBe(1);
  });
  it.each([{ crownFree: true }, { bareLayer: 7, barePage: 1 }])('waits for the matching parent floor over %j', variant => {
    const retreat = new TileRetreat(),
      coarse = image({ floorPending: true });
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
