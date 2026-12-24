import { describe, expect, it } from 'vitest';
import { blockLetters, heightLabels, lotLabels } from '../src/render/cartography/surveyLabels';
import { PALETTES } from '../src/render/styles';
import { contourSteps } from '../src/gen/units';
import { DEFAULT_TEXT } from '../src/render/textLayer';
import type { CityScene } from '../src/render/city/model/contract';

const square = (x: number, y: number, s: number) => ({
  outer: [
    { x, y },
    { x: x + s, y },
    { x: x + s, y: y + s },
    { x, y: y + s },
  ],
});
const parcel = (block: number, x: number, y: number, s = 10, use = 'plot') => ({ layout: 0, block, use, shape: square(x, y, s) });

describe('survey labels', () => {
  it('letters the blocks past Z', () => {
    expect([0, 25, 26, 27, 52, 701, 702].map(blockLetters)).toEqual(['A', 'Z', 'AA', 'AB', 'BA', 'ZZ', 'AAA']);
  });
  it('numbers the lots of each block on the cadastre only', () => {
    const scene = { parcels: [parcel(3, 0, 0), parcel(3, 10, 0), parcel(7, 40, 0), parcel(7, 50, 0), parcel(7, 60, 0, 2), parcel(7, 80, 0, 10, 'place')] } as unknown as CityScene;
    const labels = lotLabels(scene, DEFAULT_TEXT, PALETTES.cadastre);
    expect(labels.map(l => l.text)).toEqual(['1', '2', 'A', '1', '2', 'B']);
    expect(labels[0]).toMatchObject({ x: 5, y: 5 });
    expect(lotLabels(scene, DEFAULT_TEXT, PALETTES.cadastre)).toBe(labels);
    expect(lotLabels(scene, DEFAULT_TEXT, PALETTES.parchment)).toEqual([]);
    expect(lotLabels(scene, { ...DEFAULT_TEXT, groups: { ...DEFAULT_TEXT.groups, city: false } }, PALETTES.cadastre)).toEqual([]);
  });
  it('reads spot heights at the summits and writes index contours on their own level', () => {
    const side = 400,
      size = 4000,
      height = (x: number, y: number) => 250 * Math.exp(-((x - 1700) ** 2 + (y - 2100) ** 2) / 1.6e6),
      data = Float32Array.from({ length: side * side }, (_, i) => height(((i % side) + 0.5) * 10, (Math.floor(i / side) + 0.5) * 10));
    const labels = heightLabels({ data, side, size }, DEFAULT_TEXT, PALETTES.topographic, [20, 10, 5]);
    const summit = labels.find(l => l.id.startsWith('spot:') && l.text === '250')!;
    expect(Math.hypot(summit.x - 1700, summit.y - 2100)).toBeLessThan(30);
    const contours = labels.filter(l => l.path);
    expect(contours.length).toBeGreaterThan(5);
    for (const l of contours) for (const p of l.path!) expect(Math.abs(height(p.x, p.y) - Number(l.text))).toBeLessThan(3);
    expect(heightLabels({ data: data.slice(), side, size }, DEFAULT_TEXT, PALETTES.parchment)).toEqual([]);
    // In feet the contours step by 80, 40 and 20, and every figure is a round height in feet.
    const steps = contourSteps([20, 10, 5], 'ft'),
      feet = heightLabels({ data: data.slice(), side, size }, DEFAULT_TEXT, PALETTES.topographic, steps, 'ft');
    expect(steps.map(m => Math.round(m / 0.3048))).toEqual([80, 40, 20]);
    expect(feet.some(l => l.id.startsWith('spot:') && l.text === '820')).toBe(true);
    for (const l of feet.filter(l => l.path)) expect(Number(l.text) % 100).toBe(0);
  });
});
