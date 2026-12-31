import { describe, expect, it } from 'vitest';
import { example, level, part } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import { nextExterior } from '../../src/v2/atelier/exteriorDraw';

describe('New building', () => {
  it('does not plan or retry a candidate discarded during its draw', async () => {
    const cancel = new AbortController();
    const attempts: number[] = [];
    const draw = nextExterior(
      undefined,
      3,
      async seed => {
        attempts.push(seed);
        cancel.abort();
        return example(true);
      },
      async () => {
        throw Error('Discarded plan');
      },
      cancel.signal,
    );
    await expect(draw).rejects.toMatchObject({ name: 'AbortError' });
    expect(attempts).toEqual([3]);
  });
  it('ignores regenerated ids and prefers an extra wing or floor over a small size change', async () => {
    const d = example(true);
    const chosen = await nextExterior(d, 3, async seed => {
      const next = example(true);
      next.seed = seed;
      if (seed === 4) next.levels[0].parts[0].outer[0].x -= 1;
      if (seed === 5) next.levels.push(level([part(next.levels[1].parts[0])]));
      return next;
    });
    expect(chosen?.seed).toBe(5);
  });
  it('rejects a floating wing but accepts an attached overhang, ignoring partial cellars', async () => {
    const wing = (x: number) => part(rectangle({ x, y: 0 }, { x: x + 5, y: 5 }));
    const checked: number[] = [];
    const d = await nextExterior(
      undefined,
      12,
      async seed => ({ ...example(true), seed, basements: 1, levels: [level([wing(1)]), level([wing(0), wing(12)]), level([wing(0), wing(seed === 12 ? 30 : 5)])] }),
      async d => {
        checked.push(d.seed);
        return d;
      },
    );
    expect(d?.seed).toBe(13);
    expect(checked).toEqual([13]);
  });
  it('does not silently reroll the rooms on a fixed form and wraps seeds safely', async () => {
    const seeds: number[] = [];
    const next = await nextExterior(example(true), 0xffffffff, async seed => {
      seeds.push(seed);
      return { ...example(true), seed };
    });
    expect(next).toBeUndefined();
    expect(seeds).toEqual([0xffffffff, 1, 2, 3, 4, 5, 6, 7]);
  });
});
