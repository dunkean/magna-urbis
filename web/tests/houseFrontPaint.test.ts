import { describe, expect, it } from 'vitest';
import { frontPaint, frontRhythm, frontTimber, openingStyle } from '../src/render/houseFrontPaint';
import { houseWallStyle, paintHouseWall } from '../src/render/houseWallArt';
import { cityPaletteLook, joineryTones } from '../src/render/style/cityPalette';

const street = Array.from({ length: 200 }, (_, i) => `building-${i}`);

describe('fronts of houses', () => {
  it('cuts the wood grain along vertical boards and horizontal logs without changing it between draws', () => {
    const size = 256;
    function tile(culture: string, material = 'wood') {
      const data = new Uint8ClampedArray(size * size * 4);
      const canvas = { createImageData: () => ({ data }), putImageData: () => {} };
      paintHouseWall(canvas as unknown as CanvasRenderingContext2D, size, culture, material);
      return data;
    }
    function contrast(data: Uint8ClampedArray, stride: number) {
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += Math.abs(data[i] - data[(i + 4 * stride) % data.length]);
      return sum;
    }
    const boards = tile('bastide'),
      logs = tile('barbarian');
    for (const culture of ['barbarian', 'barbarian-celtic', 'barbarian-norse']) {
      expect(houseWallStyle(culture, 'wood')).toBe('logs');
      expect(houseWallStyle(culture, 'door')).toBe('door');
    }
    expect(contrast(boards, 1)).toBeGreaterThan(2 * contrast(boards, size));
    expect(contrast(logs, size)).toBeGreaterThan(2 * contrast(logs, 1));
    const repeated = tile('bastide');
    expect(boards.every((v, i) => v === repeated[i])).toBe(true);
    const render = tile('sahel', 'earth'),
      lifts = tile('medina', 'earth');
    expect(contrast(render, 1)).toBeGreaterThan(2 * size * size);
    expect(contrast(lifts, size)).toBeGreaterThan(contrast(lifts, 1));
  });
  it('renders over most timber frames and rarely exposes the ground floor', () => {
    const framed = street.filter(id => frontTimber(id));
    const full = framed.filter(id => frontTimber(id) === 'full');
    expect(framed.length).toBeLessThan(street.length / 2);
    expect(full.length).toBeGreaterThan(0);
    expect(full.length).toBeLessThan(framed.length / 4);
    for (const id of street) expect(frontTimber(id + ':city3d:2:1')).toBe(frontTimber(id));
    expect(houseWallStyle('european-organic', 'timber')).toBe('lime');
    expect(houseWallStyle('bastide', 'plaster')).toBe('lime');
    expect(houseWallStyle('norse-ringfort', 'wood')).toBe('logs');
  });
  it('varies the openings and the paint of neighbours, and keeps those of one house on all its bodies', () => {
    const look = (id: string) => JSON.stringify([frontRhythm(id), frontPaint(id, 'european-organic')]);
    expect(new Set(street.map(look)).size).toBeGreaterThan(190);
    for (const id of street.slice(0, 20)) for (const body of [`${id}:0:0`, `${id}:1:2`, `${id}:city3d:0:1`]) expect(look(body)).toBe(look(id));
  });
  it('gives shutters to a part of the European houses only, and none to the windows set two by two', () => {
    const shuttered = street.filter(id => frontPaint(id, 'european-organic').shutter);
    expect(shuttered.length).toBeGreaterThan(40);
    expect(shuttered.length).toBeLessThan(140);
    expect(shuttered.some(id => frontRhythm(id).paired)).toBe(false);
    expect(street.some(id => frontPaint(id, 'chinese').shutter || frontPaint(id, 'medina').shutter)).toBe(false);
  });
  it('packs the drawing of an opening in 64 values, a door never with shutters', () => {
    for (const id of street)
      for (const door of [true, false]) {
        const style = openingStyle(id, door, true);
        expect(style).toBeGreaterThanOrEqual(0);
        expect(style).toBeLessThan(64);
        expect(style % 2).toBe(door ? 1 : 0);
        expect(style > 31).toBe(!door);
      }
  });
  it('keeps the natural colours in Satellite and takes the ink of the drawn styles', () => {
    expect(cityPaletteLook('terrain').naturalMaterials).toBe(true);
    expect(joineryTones('terrain').share).toBe(0);
    for (const palette of ['parchment', 'ink', 'copperplate', 'survey', 'painted-map', 'atlas']) expect(joineryTones(palette).share).toBeGreaterThan(0);
  });
});
