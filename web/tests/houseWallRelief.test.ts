import { describe, expect, it } from 'vitest';
import { HOUSE_TILE_SIZE } from '../src/render/houseSurfaceTexture';
import { paintHouseWall } from '../src/render/houseWallArt';

function brickPixels(culture: string) {
  const data = new Uint8ClampedArray(HOUSE_TILE_SIZE ** 2 * 4);
  const canvas = { createImageData: () => ({ data }), putImageData: () => {} } as unknown as CanvasRenderingContext2D;
  paintHouseWall(canvas, HOUSE_TILE_SIZE, culture, 'brick');
  return data;
}

describe('crafted wall relief', () => {
  it('keeps mortar in the brick beds and the swatch close to its neutral paint value', () => {
    const data = brickPixels('european-organic');
    let bed = 0,
      field = 0,
      bedCount = 0,
      fieldCount = 0,
      sum = 0;
    for (let y = 0; y < HOUSE_TILE_SIZE; y++) {
      const position = ((y + 0.5) * 36) / HOUSE_TILE_SIZE;
      const distance = Math.abs(position - Math.round(position));
      for (let x = 0; x < HOUSE_TILE_SIZE; x++) {
        const green = data[(y * HOUSE_TILE_SIZE + x) * 4 + 1];
        sum += green;
        if (distance < 0.05) {
          bed += green;
          bedCount++;
        } else if (distance > 0.25) {
          field += green;
          fieldCount++;
        }
      }
    }
    expect(field / fieldCount - bed / bedCount).toBeGreaterThan(15);
    expect(Math.abs(sum / HOUSE_TILE_SIZE ** 2 - 209)).toBeLessThan(6);
  });

  it('keeps seeded courses stable and retains regional hand brickwork', () => {
    const first = brickPixels('european-organic');
    const copy = brickPixels('european-organic');
    expect(first.every((v, i) => v === copy[i])).toBe(true);
    const regional = brickPixels('hanseatic');
    expect(first.some((v, i) => v !== regional[i])).toBe(true);
  });
});
