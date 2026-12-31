import { describe, expect, it } from 'vitest';
import { LAND_CLASSES } from '../src/render/style/landClasses';
import { BANK_STRIDE } from '../src/render/world/bankPlants';
import { COVER_SIDE, groundCoverSteps } from '../src/render/world/groundCover';
import { TUFT } from '../src/render/world/sward';
import { CROP, plantingAt } from '../src/render/world/cropPlants';

function fieldAt(season: number, tone = 0.32, angle = 128, land = 0, rain = 0.1, cropsOnly = false, cls = 1) {
  const field = { x: 0, y: 0, width: 16, n: 1, rgba: new Uint8Array(4), key: 'field' };
  const detail = { ...field, rgba: Uint8Array.of(Math.round(tone * 255), angle, 255, 255), classes: { ...field, data: Uint8Array.of(land) } };
  const occupation = { ...field, rgba: Uint8Array.of(255, 0, cls, 255), detail };
  const inputs = { field, occupation, seed: 27, season, calendar: { rain }, climate: { temperature: 14, precipitation: 890 }, zone: 1, renderV2: 1, water: () => 0, height: () => 22 };
  const steps = groundCoverSteps(inputs, 1, 1, undefined, undefined, cropsOnly);
  let step = steps.next();
  while (!step.done) step = steps.next();
  const { count, data } = step.value;
  return Array.from({ length: count }, (_, i) => {
    const b = i * BANK_STRIDE;
    return { x: data[b] + COVER_SIDE, y: data[b + 1] + COVER_SIDE, height: data[b + 3], kind: data[b + 5], ear: data[b + 7] >>> 16 };
  });
}

describe('Extra cereal fields', () => {
  it('keeps the same crops on High but reserves pasture cover for Extra', () => {
    for (const land of [0, (4 << 5) | (LAND_CLASSES.indexOf('paddy') + 1)]) {
      const field = fieldAt(0.52, 0.41, 128, land);
      expect(field.length).toBeGreaterThan(0);
      expect(fieldAt(0.52, 0.41, 128, land, 0.1, true)).toEqual(field);
    }
    expect(fieldAt(0.52, 0.41, 128, 0, 0.1, true, 2)).toHaveLength(0);
  });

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

  it('follows ground ridges and leaves the vineyard to its own vines', () => {
    for (const tone of [0.32, 0.43, 0.7, 0.79]) {
      for (const angle of [0, 128]) {
        const plants = fieldAt(0.5, tone, angle);
        expect(plants.length).toBeGreaterThan(100);
        expect(plants.every(p => Math.cos((angle ? p.y : p.x) * 3.3069 * 4) > -0.151)).toBe(true);
      }
    }
    expect(fieldAt(0.5, 0.32, 128, LAND_CLASSES.indexOf('vineyard') + 1)).toHaveLength(0);
  });

  it('plants rice in the parcel frame, keeping the cross bunds bare through ripening and harvest', () => {
    const paddy = (4 << 5) | (LAND_CLASSES.indexOf('paddy') + 1);
    const rice = (season: number, axis = 128) => fieldAt(season, 0.54, axis, paddy);
    const ripe = rice(0.56),
      cut = rice(0.82);
    expect(ripe.length).toBeGreaterThan(70);
    expect(ripe.length).toBeLessThanOrEqual(400);
    expect(ripe).toEqual(rice(0.56));
    expect(ripe.every(p => p.kind === CROP.rice && p.height > 0.8 && p.ear > 180)).toBe(true);
    const onRow = (x: number) => Math.abs(x - 0.52 * Math.round(x / 0.52)) < 0.151;
    expect(ripe.every(p => onRow(p.y))).toBe(true);
    expect(rice(0.56, 0).every(p => onRow(p.x))).toBe(true);
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.length).toBeLessThan(ripe.length);
    expect(cut.every(p => p.height < 0.2 && !p.ear)).toBe(true);
    const rows = { x: 0, y: 0, width: 40, n: 1, rgba: Uint8Array.of(0, 128, 255, 255), key: 'rice' };
    const detail = { ...rows, classes: { ...rows, data: Uint8Array.of(paddy) } };
    expect(plantingAt(detail, false, 9.6, 10.4)).toBe(CROP.rice);
    rows.rgba[3] = 128;
    expect(plantingAt(detail, false, 9.6, 10.4)).toBe(0);
  });

  it('keeps the contour wall, garden paths and standing vines clear', () => {
    const rows = { x: 0, y: 0, width: 2, n: 1, key: 'beds' };
    const plot = (id: 'terrace' | 'market-garden' | 'huerta' | 'vineyard', edge: number) => ({ ...rows, rgba: Uint8Array.of(220, 128, 255, edge), classes: { ...rows, data: Uint8Array.of(((id === 'terrace' ? 7 : 4) << 5) | (LAND_CLASSES.indexOf(id) + 1)) } });
    expect(plantingAt(plot('terrace', 134), false, 1, 1)).toBe(0);
    expect(plantingAt(plot('terrace', 151), false, 1, 1)).toBe(CROP.terrace);
    for (const id of ['market-garden', 'huerta'] as const) {
      expect(plantingAt(plot(id, 255), true, 0, 1.14)).toBe(0);
      expect(plantingAt(plot(id, 255), true, 1, 1.14)).toBe(CROP.garden);
    }
    expect(plantingAt(plot('vineyard', 255), true, 1, 1.14)).toBe(0);
  });

  it('distinguishes legumes and oilseeds and flowers the rapeseed before sunflowers', () => {
    for (const [tone, kind] of [
      [0.53, CROP.rape],
      [0.61, CROP.sunflower],
      [0.89, CROP.clover],
      [1, CROP.beans],
    ]) {
      const crop = fieldAt(0.52, tone);
      expect(crop.length).toBeGreaterThan(25);
      expect(crop.every(p => p.kind === kind)).toBe(true);
    }
    expect(fieldAt(0.35, 0.53).some(p => p.ear > 145)).toBe(true);
    expect(fieldAt(0.35, 0.61).every(p => !p.ear)).toBe(true);
    expect(fieldAt(0.55, 0.61).some(p => p.ear > 145)).toBe(true);
    expect(fieldAt(0.55, 0.53).every(p => !p.ear)).toBe(true);
  });
});
