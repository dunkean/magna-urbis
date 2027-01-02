import { expect, it } from 'vitest';
import { area } from '../../src/v2/atelier/geometry';
import { insidePlot, projectionOffset } from '../../src/v2/atelier/plotLimit';
import { projectCity } from '../../src/v2/atelier/projection';
import { level, part } from '../../src/v2/atelier/document';
import { standaloneFarmstead } from '../../src/v2/standaloneBuildings';
import type { Design, Point } from '../../src/v2/atelier/types';

const ring = (...points: [number, number][]): Point[] => points.map(([x, y]) => ({ x, y }));

// A row house of Horsham St Faith: the corner of its first floor meets the wall of the next one a hair away.
it('projects floors that almost coincide without a sliver, so that an unchanged house fits its plot', () => {
  const ground = ring([-0.487, -5.803], [5.85, -6.423], [6.543, 0.652], [6.915, 4.462], [7.07, 6.046], [4.817, 7.115], [1.147, 8.467], [0.97, 6.663], [0.873, 6.662], [0.641, 5.076], [0.334, 2.977], [0.143, 1.278], [0, 0]);
  const first = ring([-0.487, -5.803], [5.85, -6.423], [6.074, -4.134], [6.588, 1.114], [0.195, 1.74], [0, 0]);
  const back = ring([0.195, 1.74], [3.643, 1.402], [6.588, 1.114], [7.07, 6.046], [4.817, 7.115], [1.147, 8.467], [0.97, 6.663], [0.873, 6.662], [0.334, 2.977]);
  const design = { version: 1, name: 'House', role: 'dwelling.terrace', culture: 'european-organic', seed: 1, levels: [level([part({ outer: ground, holes: [] })]), level([part({ outer: first, holes: [] }), part({ outer: back, holes: [] })])] } as Design;
  const plot = { outer: ring([-0.167, 0.016], [-2.083, -22.81], [11.071, 4.361], [10.672, 4.549], [4.882, 7.27], [1.001, 8.7], [0.168, 2.999]), holes: [] };
  const footprint = standaloneFarmstead({ ...projectCity(design, projectionOffset(design)), angle: 0 }).parts!.map(p => ({ outer: p.poly, holes: p.holes ?? [] }));
  expect(Math.min(...footprint.map(area))).toBeGreaterThan(0.01);
  expect(insidePlot(footprint, plot)).toBe(true);
});

// A Khmer house against the limit of its lot: a storey more was refused, its walls written in centimetres stood 3 mm outside.
it('lets a house stand on the limit of its lot after the rounding of the workshop, and no further', () => {
  const plot = { outer: ring([-0.298168, 4.420134], [-1.257453, 4.122482], [2.971769, -9.705499], [8.197935, -8.107101], [8.617051, -1.599029], [8.885642, 7.248531]), holes: [] },
    house = (x: number) => [{ outer: ring([x, 0], [x + 2.97, -9.71], [x + 3.79, -9.45], [x + 4.29, -1.26], [x + 1.93, 0.6]), holes: [] }];
  expect(insidePlot(house(0), plot)).toBe(true);
  expect(insidePlot(house(-0.03), plot)).toBe(false);
});

// The latrine of an inn or a hospital had the eaves of its ground floor, and read as a chimney standing on the lawn.
it('keeps the buildings of a yard low beside a high ground floor', () => {
  const body = (x: number, size: number) => part({ outer: ring([x, 0], [x + size, 0], [x + size, size], [x, size]), holes: [] }),
    design = { version: 1, name: 'Hospital', role: 'civic.hospital', culture: 'italian-comune', seed: 1, levels: [{ ...level([body(0, 10), { ...body(14, 2), annexUse: 'privy' }, { ...body(20, 6), annexUse: 'stable' }]), height: 4.4 }] } as Design;
  const eaves = projectCity(design, projectionOffset(design)).pieces!.map(p => p.massing.eave_m);
  expect(eaves.sort((a, b) => a! - b!)).toEqual([2.2, 3, 4.4]);
});
