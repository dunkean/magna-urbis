import { describe, expect, it } from 'vitest';
import { rememberCity, keptCity } from '../../src/v2/atelier/citySource';
import { readDesign, level, part } from '../../src/v2/atelier/document';
import { rectangle, validateDesign } from '../../src/v2/atelier/geometry';
import { readPlacement } from '../../src/v2/atelier/placement';
import { atelierModel } from '../../src/v2/atelier/scene';
import { variantsFor } from '../../src/v2/atelier/variants';
import type { Design, InteriorPlan } from '../../src/v2/atelier/types';

function sample() {
  const shape = rectangle({ x: -5, y: -4 }, { x: 5, y: 4 });
  const body = part(shape);
  body.roof = 'dome';
  const base: Design = { version: 1, role: 'dwelling', variant: 'mu.city', name: 'Maison', culture: 'myconid-colony', seed: 631, levels: [level([body], 3.2)] };
  return rememberCity(validateDesign(base), { pack: 'AM-TROP', function: 'domestic', height: 5.2, floors: 1, parts: [{ label: 'building', shape, massing: { floors: 1, roof: 'dome', eave_m: 3.2, rise_m: 2, ridges: [], wall: 'wattle', cover: 'fungal' } }] });
}
const plan: InteriorPlan = { recipe: 'house', culture: 'myconid-colony', storeys: [], attic: false, fallback: 0, faults: [] };
describe('city geometry in the workshop', () => {
  it('carries distinct earthen wall and terrace grain through the editable city mesh', () => {
    const body = part(rectangle({ x: -5, y: -4 }, { x: 5, y: 4 }));
    body.roof = 'flat';
    const storey = level([body], 3.2);
    storey.wallMaterial = storey.coverMaterial = 'earth';
    const d: Design = { version: 1, role: 'dwelling', name: 'Maison', culture: 'sahel', seed: 631, levels: [storey] };
    for (const ultra of [false, true]) {
      const { data } = atelierModel(d, { ...plan, culture: d.culture }, -1, undefined, [], true, ultra);
      const classes = new Set<number>();
      for (let i = 11; i < data.length; i += 12) if (data[i] < -0.5) classes.add(Math.round(-data[i] * 256) % 64);
      expect(classes).toContain(24);
      expect(classes).toContain(14);
    }
  });
  it('uses the current close mesh and retains the editable cutaway', () => {
    const d = sample();
    const model = atelierModel(d, plan, -1);
    expect(model.data.every(Number.isFinite)).toBe(true);
    expect(model.count).toBeGreaterThan(atelierModel(d, plan, -1, undefined, undefined, false).count);
    expect(atelierModel(d, plan, 0).data).toEqual(atelierModel({ ...d, city: undefined }, plan, 0).data);
  });
  it('persists city massing through a plan change and map placement', () => {
    const d = sample();
    d.seed++;
    d.levels[0].partitionThickness = 0.15;
    const saved = JSON.stringify(d);
    const copy = readDesign(saved);
    expect(keptCity(copy)?.pieces).toEqual(d.city!.building.pieces);
    expect(readPlacement(saved, { x: 100, y: 200 }).pieces).toEqual(d.city!.building.pieces);
    expect(atelierModel(copy, plan, -1).data).toEqual(atelierModel(d, plan, -1).data);
  });
  it('drops stale geometry on exterior changes, including materials and windows', () => {
    for (const edit of [{ height: 4 }, { windows: 'none' }, { coverMaterial: 'tile' }, { wallMaterial: 'stone' }]) {
      const d = sample();
      Object.assign(d.levels[0], edit);
      expect(keptCity(d)).toBeUndefined();
      expect(validateDesign(d).city).toBeUndefined();
    }
  });
  it('checks nested data on load and distinguishes a substitution from a direct role', () => {
    const d = sample();
    d.city!.building.rings[0][0].x = 10000;
    expect(() => readDesign(JSON.stringify(d))).toThrow();
    for (const role of ['rural.windmill', 'dovecote', 'minaret', 'public_latrine', 'monastic_dormitory']) {
      expect(variantsFor(role, 'medina').some(v => v.id === 'mu.city')).toBe(false);
    }
    expect(variantsFor('inn', 'medina').find(v => v.id === 'mu.city')?.fr).toContain('Adaptation');
    expect(variantsFor('dwelling', 'medina').find(v => v.id === 'mu.city')?.fr).toContain('Ville MU');
  });
});
