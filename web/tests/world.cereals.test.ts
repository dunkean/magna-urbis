import { describe, expect, it } from 'vitest';
import { LAND_CLASSES } from '../src/render/style/landClasses';
import { BANK_STRIDE } from '../src/render/world/bankPlants';
import { COVER_SIDE, groundCoverSteps } from '../src/render/world/groundCover';
import { TUFT } from '../src/render/world/sward';

function fieldAt(season: number, tone = 0.32, angle = 128, land = 0, rain = 0.1) {
  const field = { x: 0, y: 0, width: 16, n: 1, rgba: new Uint8Array(4), key: 'field' };
  const detail = { ...field, rgba: Uint8Array.of(Math.round(tone * 255), angle, 255, 255), classes: { ...field, data: Uint8Array.of(land) } };
  const occupation = { ...field, rgba: Uint8Array.of(255, 0, 1, 255), detail };
  const inputs = { field, occupation, seed: 27, season, calendar: { rain }, climate: { temperature: 14, precipitation: 890 }, zone: 1, renderV2: 1, water: () => 0, height: () => 22 };
  const steps = groundCoverSteps(inputs, 1, 1);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const { count, data } = step.value;
  return Array.from({ length: count }, (_, i) => {
    const b = i * BANK_STRIDE;
    return { x: data[b] + COVER_SIDE, y: data[b + 1] + COVER_SIDE, height: data[b + 3], kind: data[b + 5], ear: data[b + 7] >>> 16 };
  });
}

describe('Extra cereal fields', () => {
  it('grows shoots, fills ears, then leaves shorter and sparser cut stems', () => {
    const spring = fieldAt(0.25),
      ripe = fieldAt(0.5),
      cut = fieldAt(0.75);
    expect(spring.length).toBeGreaterThan(10);
    expect(spring.every(p => p.height < 0.55 && !p.ear)).toBe(true);
    expect(ripe.length).toBeGreaterThan(spring.length);
    expect(ripe.every(p => p.kind === TUFT.crop && p.height > 0.9 && p.ear > 220)).toBe(true);
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.length).toBeLessThan(ripe.length);
    expect(cut.every(p => p.height < 0.25 && !p.ear)).toBe(true);
    expect(fieldAt(0.36, 0.32, 128, 0, -1).some(p => p.ear > 0)).toBe(true);
    expect(fieldAt(0.36, 0.32, 128, 0, 1).some(p => p.ear > 0)).toBe(false);
  });

  it('follows ground ridges and keeps other crops clear', () => {
    for (const tone of [0.32, 0.43, 0.7, 0.79]) {
      for (const angle of [0, 128]) {
        const plants = fieldAt(0.5, tone, angle);
        expect(plants.length).toBeGreaterThan(100);
        expect(plants.every(p => Math.cos((angle ? p.y : p.x) * 3.3069 * 4) > -0.151)).toBe(true);
      }
    }
    for (const tone of [0.53, 0.61, 0.89, 1]) expect(fieldAt(0.5, tone)).toHaveLength(0);
    for (const id of ['vineyard', 'paddy', 'terrace'] as const) expect(fieldAt(0.5, 0.32, 128, LAND_CLASSES.indexOf(id) + 1)).toHaveLength(0);
  });
});
