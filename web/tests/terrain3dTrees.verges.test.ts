import { expect, it } from 'vitest';
import { buildNearTrees, TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';
import { LAND_CLASSES } from '../src/render/style/landClasses';
import { fieldVerge } from '../src/render/vegetation/fieldVerge';
import { seatedTrees, treeRootInputs, treeRootSource } from '../src/render/vegetation/rootSource';
import { TerrainHeights } from '../src/render/world/heights';
import { treeWater } from '../src/render/world/treesWater';

const width = 192;
const raster = { x: 0, y: 0, n: 48, width, key: 'verge' };
const bytes = (n: number, colour: (x: number) => number[]) => {
  const data = new Uint8Array(4 * n * n);
  for (let i = 0; i < n * n; i++) data.set(colour((((i % n) + 0.5) * width) / n), i * 4);
  return data;
};

/** Four touching field holdings, each with three parallel strips. Only the holding boundaries turn the rows. */
function fields(turn = true): TreeInputs {
  const detail = bytes(width, x => {
    const edge = Math.min(x % 16, 16 - (x % 16));
    return [30 + 50 * (Math.floor(x / 16) % 4), turn ? 45 * Math.floor(x / 48) : 0, 255, Math.min(255, Math.round(127.5 + (127.5 * edge) / 6))];
  });
  return {
    field: { ...raster, rgba: bytes(raster.n, () => [195, 72, 0, 128]) },
    occupation: { ...raster, rgba: bytes(raster.n, () => [255, 0, 1, 255]), detail: { ...raster, n: width, rgba: detail } },
    climate: { temperature: 10, precipitation: 1400 },
    seed: 1369,
    renderV2: 1,
    zone: 1,
    season: 0.5,
    water: treeWater({ raster: { n: 1, width, water: new Uint8Array(1) } }),
    height: () => 20,
  };
}
const trees = (input: TreeInputs, minX = 0, maxX = width) => buildNearTrees(input, { x: 0, y: 0, forwardX: 0, forwardY: 1, area: { minX, maxX, minY: 0, maxY: width } });
const roots = (data: Float32Array) => Array.from({ length: data.length / TREE_STRIDE }, (_, i) => Array.from(data.subarray(i * TREE_STRIDE, (i + 1) * TREE_STRIDE))).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

it('grows broken hedges between some parallel strips, leaving crop interiors and dry cropland open', () => {
  const input = fields();
  expect(fieldVerge(input.occupation!.detail, 47.5, 15, 20)).toBe(true);
  expect(fieldVerge(input.occupation!.detail, 15.5, 15, 20)).toBe(true);
  expect(fieldVerge(input.occupation!.detail, 9.5, 15, 20)).toBe(false);
  const planted = roots(trees(input));
  expect(roots(trees(fields(false)))).toEqual(planted);
  expect(planted.length).toBeGreaterThan(40);
  expect(planted.some(([x]) => Math.abs(x - 48 * Math.round(x / 48)) > 8)).toBe(true);
  // The 4 m lattice visits 48 cells along each of the 12 balks. Only broken sections are planted.
  expect(planted.length).toBeLessThan(12 * 48 * 0.9);
  for (const [x, , , radius, height] of planted) {
    expect(Math.abs(x - 16 * Math.round(x / 16))).toBeLessThanOrEqual(2);
    expect(radius).toBeLessThanOrEqual(3.6);
    expect(height).toBeLessThanOrEqual(9.9);
  }
  input.field.rgba = bytes(raster.n, () => [230, 160, 0, 128]);
  expect(roots(trees(input)).length).toBeGreaterThan(40);
  input.climate = { temperature: 24, precipitation: 30 };
  expect(trees(input)).toHaveLength(0);
});

it('keeps the same planted trees at block seams and on the root worker without an orchard', () => {
  const input = fields();
  const merged = Float32Array.from([...trees(input, 0, 96), ...trees(input, 96, 192)]);
  expect(roots(merged)).toEqual(roots(trees(input)));
  const heights = new TerrainHeights(new Float32Array(24 * 24).fill(20), 24, width, 0, 1, true);
  const source = treeRootSource(input, heights, undefined)!;
  expect(source.occupation?.detail?.rgba).toBe(input.occupation!.detail!.rgba);
  expect(trees(treeRootInputs(source))).toEqual(trees(seatedTrees(input, heights, undefined)));
});

it('uses the bank envelope on open meadows and still excludes water, ways, buildings and planted interiors', () => {
  const input = fields(false);
  input.field.rgba = bytes(raster.n, () => [0, 65, 0, 128]);
  // The river bank is at x = 80 m, its dry gallery reaches 16 m inland.
  input.field.bank = bytes(raster.n, x => [128 + Math.min(127, Math.round((Math.abs(x - 80) * 127) / 60)), 128, 32, 180]);
  input.water = x => Number(x < 80);
  const setLand = (cls: number, room: number) => {
    input.occupation!.rgba = bytes(raster.n, () => [255, 0, cls, room]);
  };
  setLand(2, 255);
  // The occupation can call a thin strip of planted land a meadow. The finer holding still takes priority.
  expect(trees(input)).toHaveLength(0);
  const crops = input.occupation!.detail;
  input.occupation!.detail = undefined;
  const grove = roots(trees(input));
  expect(grove.length).toBeGreaterThan(5);
  for (const [x, , , radius, height] of grove) {
    expect(x).toBeGreaterThanOrEqual(80);
    expect(x).toBeLessThan(97);
    expect(radius).toBeLessThanOrEqual(4.25);
    expect(height).toBeLessThanOrEqual(12);
  }
  for (const [cls, room] of [
    [2, 128],
    [8, 255],
    [9, 0],
    [5, 255],
  ]) {
    setLand(cls, room);
    expect(trees(input)).toHaveLength(0);
  }
  input.occupation!.detail = { ...crops!, rgba: bytes(width, () => [32, 0, 255, 255]) };
  setLand(1, 255);
  expect(trees(input)).toHaveLength(0);
});

it.each(['paddy', 'terrace'] as const)('leaves %s beds free of cereal hedgerows on the page and worker', kind => {
  const input = fields();
  input.occupation!.detail!.classes = { x: 0, y: 0, width, n: 1, data: Uint8Array.of(128 + LAND_CLASSES.indexOf(kind) + 1) };
  expect(trees(input)).toHaveLength(0);
  const heights = new TerrainHeights(new Float32Array(24 * 24).fill(20), 24, width, 0, 1, true);
  expect(trees(treeRootInputs(treeRootSource(input, heights, undefined)!))).toHaveLength(0);
});

it('leaves a continuous forest unchanged when the same holdings grid is available elsewhere on the map', () => {
  const input = fields();
  input.occupation!.rgba = bytes(raster.n, () => [0, 255, 0, 255]);
  const before = trees(input);
  expect(before.length).toBeGreaterThan(0);
  input.occupation!.detail = undefined;
  expect(trees(input)).toEqual(before);
});
