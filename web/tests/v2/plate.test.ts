import { describe, expect, it } from 'vitest';
import { moveRect, PICTURE_SHEETS, pullRect, rectOf, scaleBar, TABLE_SHEETS, withDensity } from '../../src/v2/beta/plate/model';

const bounds = { x: 0, y: 0, width: 6000, height: 4000 },
  around = { x: 2900, y: 1900, width: 200, height: 200 },
  sheet = (id: string) => [...PICTURE_SHEETS, ...TABLE_SHEETS].find(item => item.id === id)!;

describe('frame of an export', () => {
  it('lays a table of whole squares around the same middle', () => {
    expect(rectOf(sheet('30x20'), false, around, { bounds, cell: 1.5 })).toEqual({ x: 2977.5, y: 1985, width: 45, height: 30 });
    expect(rectOf(sheet('30x20'), true, around, { bounds, cell: 1.5 })).toMatchObject({ width: 30, height: 45 });
  });
  it('keeps the shape of a paper sheet, and stays on the map', () => {
    const page = rectOf(sheet('a4'), false, { x: 0, y: 0, width: 9000, height: 9000 }, { bounds });
    expect(page.width / page.height).toBeCloseTo(297 / 210, 6);
    expect(page.width).toBeLessThanOrEqual(6000);
    expect(page.x).toBeGreaterThanOrEqual(0);
    const pulled = pullRect(page, [1, 1], { x: 99999, y: 99999 }, { bounds, ratio: 297 / 210 });
    expect(pulled.width / pulled.height).toBeCloseTo(297 / 210, 6);
    expect(pulled.x + pulled.width).toBeLessThanOrEqual(6000 + 1e-6);
    expect(pulled.y + pulled.height).toBeLessThanOrEqual(4000 + 1e-6);
  });
  it('pulls a side by whole squares, the other side staying put', () => {
    const pulled = pullRect({ x: 100, y: 100, width: 30, height: 15 }, [-1, 0], { x: 88.9, y: 0 }, { bounds, cell: 1.5 });
    expect(pulled).toEqual({ x: 89.5, y: 100, width: 40.5, height: 15 });
  });
  it('moves no further than the edge of the map', () => {
    expect(moveRect({ x: 10, y: 10, width: 100, height: 100 }, -50, 1e6, { bounds })).toEqual({ x: 0, y: 3900, width: 100, height: 100 });
  });
  it('counts a scale in round numbers that fit', () => {
    expect(scaleBar(1800, 'metric')).toEqual({ step: 500, parts: 3, value: 500, unit: 'm' });
    expect(scaleBar(10000, 'metric')).toEqual({ step: 5000, parts: 2, value: 5, unit: 'km' });
    expect(scaleBar(32186.88, 'miles')).toMatchObject({ value: 10, parts: 2, unit: 'mi' });
    for (const room of [3, 47, 260, 1999, 2001, 91000])
      for (const measure of ['metric', 'miles'] as const) {
        const bar = scaleBar(room, measure);
        expect(bar.parts).toBeGreaterThanOrEqual(2);
        expect(bar.step * bar.parts).toBeLessThanOrEqual(room * 1.000001);
      }
  });
  it('writes the print density of a PNG', () => {
    const png = new Uint8Array(40).fill(7),
      out = withDensity(png, 300);
    expect(out.length).toBe(61);
    expect(Array.from(out.subarray(33, 54))).toEqual([0, 0, 0, 9, 112, 72, 89, 115, 0, 0, 46, 35, 0, 0, 46, 35, 1, 120, 165, 63, 118]);
  });
});
