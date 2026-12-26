import { describe, expect, it } from 'vitest';
import { groundDifference, groundGeometry } from '../src/render/ground/inputs';
import type { AnyGroundBakeContext } from '../src/render/ground/module';

const N = 256,
  WIDTH = 2560;
const grid = <T extends Float32Array | Uint8Array>(data: T) => ({ x: 0, y: 0, width: WIDTH, n: N, data });
const height = grid(new Float32Array(N * N)),
  land = grid(new Uint8Array(N * N * 4)),
  river = (y: number): number[] => [100, y, 900, y, 8, 8, 0, 0, 0];
const ground = (source: object = {}, rivers?: number[], encoding = { min: 0, span: 100 }) =>
  groundGeometry({ source: { height, occupation: land, ...source }, heightEncoding: encoding, configuration: { rivers: rivers && Float32Array.from(rivers) } } as unknown as AnyGroundBakeContext);

describe('what an edit changes on the ground', () => {
  it('finds a house on the occupied land, and nothing elsewhere', () => {
    const data = land.data.slice();
    data[(120 * N + 60) * 4 + 1] = 200;
    const edit = groundDifference(ground(), ground({ occupation: { ...land, data } }))!;
    expect(edit.meets(590, 1190, 615, 1215)).toBe(true);
    expect(edit.meets(700, 0, WIDTH, WIDTH)).toBe(false);
    expect(edit.meets(0, 0, 560, WIDTH)).toBe(false);
  });
  it('finds the river that was drawn and leaves the others', () => {
    const edit = groundDifference(ground({}, river(500)), ground({}, [...river(500), ...river(2000)]))!;
    expect(edit.meets(400, 1950, 500, 2050)).toBe(true);
    expect(edit.meets(0, 0, WIDTH, 1900)).toBe(false);
  });
  it('overlooks banks moved by less than a centimetre, not a dug bed', () => {
    const data = height.data.slice().fill(0.004);
    data[10 * N + 200] = -2;
    const edit = groundDifference(ground(), ground({ height: { ...height, data } }))!;
    expect(edit.meets(2000, 100, 2010, 110)).toBe(true);
    expect(edit.meets(0, 0, 1900, WIDTH)).toBe(false);
  });
  it('gives up on another map', () => {
    expect(groundDifference(ground(), ground({ height: { ...height, width: 5000 }, occupation: { ...land, width: 5000 } }))).toBeUndefined();
    expect(groundDifference(ground(), ground({}, undefined, { min: 0, span: 200 }))).toBeUndefined();
  });
});
