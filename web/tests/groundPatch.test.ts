import { describe, expect, it } from 'vitest';
import { byteLevels, patchByteLevel } from '../src/render/ground/inputs';
import { bytePatch, notePatch, patchBetween } from '../src/render/heightPatch';

const noise = (length: number, from = 7): Uint8Array => {
  let seed = from;
  return Uint8Array.from({ length }, () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24);
};

describe('the ground textures of a local edit', () => {
  it.each([35, 96, 512])('gives the levels of a whole pass from the texels of the edit (%i wide)', size => {
    const before = noise(size * size * 4),
      after = before.slice(),
      levels = byteLevels(before, size);
    for (let y = 11; y < 16; y++) for (let x = 20; x < 27; x++) after.set(noise(4, x * 31 + y), (y * size + x) * 4);
    let rect = bytePatch(before, after, size)!;
    expect(rect).toEqual({ x0: 20, y0: 11, x1: 26, y1: 15 });
    expect(patchBetween(before, after)).toEqual(rect);
    const whole = byteLevels(after, size);
    let finer: Uint8Array = after;
    for (let level = 1; level < levels.length; level++) {
      rect = patchByteLevel(finer, size >> (level - 1), levels[level], rect);
      finer = levels[level];
    }
    levels.slice(1).forEach((level, i) => expect(Buffer.compare(level, whole[i + 1])).toBe(0));
  });
  it('looks for an edit where it was noted, whatever was painted over the grids since', () => {
    const before = noise(64 * 64 * 4),
      after = before.slice();
    after[(9 * 64 + 12) * 4] ^= 1;
    notePatch(before, after, { x0: 10, y0: 8, x1: 20, y1: 12 });
    const [painted, repainted] = [before, after].map(grid => {
      const copy = grid.slice();
      copy[(30 * 64 + 40) * 4 + 2] = 135;
      notePatch(grid, copy, { x0: 40, y0: 30, x1: 40, y1: 30 });
      return copy;
    });
    expect(patchBetween(painted, repainted)).toEqual({ x0: 10, y0: 8, x1: 40, y1: 30 });
    expect(bytePatch(painted, repainted, 64)).toEqual({ x0: 12, y0: 9, x1: 12, y1: 9 });
  });
  it('finds no cell between two equal grids, and the cell of a grid of single bytes', () => {
    const grid = noise(64 * 64),
      edited = grid.slice();
    edited[5 * 64 + 9]++;
    const same = bytePatch(grid, grid.slice(), 64)!;
    expect(same.x1 < same.x0).toBe(true);
    expect(bytePatch(grid, edited, 64)).toEqual({ x0: 9, y0: 5, x1: 9, y1: 5 });
  });
});
