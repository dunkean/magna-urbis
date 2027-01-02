import { describe, expect, it } from 'vitest';
import type { FreePlotBuilding } from '../../../rust/bridge/urbanFreePlot';
import { rememberCity } from '../../src/v2/atelier/citySource';
import { validateDesign } from '../../src/v2/atelier/geometry';
import { storeysOf } from '../../src/v2/atelier/massing';
import { projectCity } from '../../src/v2/atelier/projection';
import { movedPlan, type ShapePlan } from '../../src/render/shapes/planRecord';
import type { Design } from '../../src/v2/atelier/types';

const ring = (w: number, d: number): [number, number][] => [
  [-w / 2, -d / 2],
  [w / 2, -d / 2],
  [w / 2, d / 2],
  [-w / 2, d / 2],
];
function home(extra: object, volume: object): FreePlotBuilding {
  const body = { floors: 1, eave_m: 3, rise_m: 2, roof: 'gable', wall: 'wood', cover: 'thatch', ridges: [[0, -5, 0, 5]] };
  return {
    pack: '',
    function: 'domestic',
    floors: 1,
    height: 5,
    parts: [{ label: 'building', shape: { outer: ring(8, 10).map(([x, y]) => ({ x, y })), holes: [] }, massing: { ...body, ...extra, volumes: [{ ...body, ring: ring(8, 10), ...volume }] } }],
  } as unknown as FreePlotBuilding;
}
function changed(source: FreePlotBuilding, edit: (d: Design) => void) {
  const d = rememberCity(validateDesign({ version: 1, name: 'home', role: 'dwelling.house', culture: 'kraal', seed: 3, levels: storeysOf(source, false, false), entrance: { x: 0, y: 5 } } as Design), source);
  edit(d);
  return projectCity(d, { x: 0, y: 0 }).pieces!.map(p => p.massing as typeof p.massing & { front?: { edge: number[]; floors: number; oriel?: number[] } });
}
const wider = (k: number) => (d: Design) => d.levels.forEach(level => level.parts.forEach(part => (part.outer = part.outer.map(({ x, y }) => ({ x: x * k, y })))));
const storey = (d: Design) => void d.levels.push({ ...structuredClone(d.levels[0]), id: 'more', parts: d.levels[0].parts.map(part => ({ ...part, id: 'more-part' })) });

describe('homes changed in the workshop', () => {
  it('move a mound with its fronts and its chimneys at their place along it', () => {
    const bank = {
      kind: 'bank',
      crest: [
        [0, 0],
        [0, 10],
      ],
      half: 3,
      height: 2,
      ends: [2, 2],
      fronts: [{ from: 2, to: 6, side: 1, distance: 1.5, openings: [[1, 2, 0.7, 0.9]] }],
      chimneys: [[4, 0.5, 1]],
      seed: 1,
      paint: '#fff',
    } as unknown as ShapePlan;
    expect(movedPlan(bank, (x, y) => [x + 900, y - 900], 0)).toEqual({
      ...bank,
      crest: [
        [900, -900],
        [900, -890],
      ],
    });
    expect(movedPlan(bank, (x, y) => [x, 2 * y], 0, { along: 2, across: 1, axis: Math.PI / 2 })).toMatchObject({ chimneys: [[8, 0.5, 1]], fronts: [{ from: 4, to: 12, openings: [[1, 4, 0.7, 0.9]] }] });
  });

  const hut = home({}, { plan: { kind: 'hearth', people: 'nguni', seed: 4_000_000_000, place: [0, 0, 0] } });
  const size = (d: (d: Design) => void) => (changed(hut, d)[0].volumes![0].plan as { size?: number[] } | undefined)?.size;
  it('keep a shape of their own at another size, and give way to what is drawn otherwise', () => {
    const grown = size(wider(1.5))!;
    expect([Math.max(grown[0], grown[1]), Math.min(grown[0], grown[1]), grown[2]].map(k => Math.round(k * 100) / 100)).toEqual([1.5, 1, 1]);
    expect(size(storey)![2]).toBeCloseTo(2);
    expect(
      changed(
        hut,
        d =>
          void (d.levels[0].parts[0].outer = [
            [-4, -5],
            [4, -5],
            [4, 0],
            [0, 0],
            [0, 5],
            [-4, 5],
          ].map(([x, y]) => ({ x, y }))),
      )[0].volumes!.some(v => v.plan),
    ).toBe(false);
  });
  it('keep the street wall of a documented house while it stands', () => {
    const house = home({ front: { type: 'diele', who: 'merchant', floors: 1, ground: 3, storey: 2.8, edge: [4, 5, -4, 5], oriel: [4, 1, 1] } }, {});
    expect(changed(house, storey)[0].front).toMatchObject({ edge: [4, 5, -4, 5], floors: 2 });
    const long = changed(house, wider(1.5))[0].front!;
    expect(long.edge).toEqual([6, 5, -6, 5]);
    expect(long.oriel).toBeUndefined();
  });
});
