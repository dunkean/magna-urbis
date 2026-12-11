import { describe, expect, it } from 'vitest';
import type { TerrainData } from '../../rust/bridge/terrain';
import { materialTerrainSource } from '../src/v2/display/materialInputs';
import { projectEngineTerrain } from '../src/v2/terrainProjection';

const n = 7;
const width = 700;
const coast = 0;
const diagonalSea = n + 1;
const basin = 4 * n + 4;
const basinShore = basin + 1;
const lakeLevel = -5;

function coastalTerrain(): TerrainData {
  const height = new Float32Array(n * n).fill(20);
  for (const cell of [coast, diagonalSea, basin, basinShore]) height[cell] = -12;
  const lakeLabels = new Uint32Array(n * n);
  const lakeDepth = new Float32Array(n * n);
  const filled = height.slice();
  const waterField = new Float32Array(n * n).fill(-1);
  for (const cell of [basin, basinShore]) {
    lakeLabels[cell] = 1;
    lakeDepth[cell] = lakeLevel - height[cell];
    filled[cell] = lakeLevel;
    waterField[cell] = 1;
  }
  const seaMask = new Uint8Array(n * n);
  seaMask[coast] = seaMask[diagonalSea] = 1;
  return {
    x: 0,
    y: 0,
    width,
    resolution: n,
    height,
    globalMinHeight: -12,
    caveMask: new Uint8Array(0),
    hydrology: {
      resolution: n,
      baseHeight: height,
      filled,
      lakeLabels,
      lakeDepth,
      waterField,
      lakeMeta: new Float32Array([1, lakeLevel, 20_000, 7, 450, 450]),
      lakeOffsets: new Uint32Array([0]),
      riverOffsets: new Uint32Array([0]),
      seaMask,
    },
  } as TerrainData;
}

describe('V2 sea and lake classification below zero', () => {
  it('projects both the retained mask and an eight-connected fallback without flooding the enclosed basin with sea', () => {
    const data = coastalTerrain();
    for (const seaMask of [data.hydrology!.seaMask, undefined]) {
      const terrain = projectEngineTerrain({ ...data, hydrology: { ...data.hydrology!, seaMask } });
      expect([terrain.water[coast], terrain.water[diagonalSea], terrain.water[basin], terrain.water[basinShore]]).toEqual([1, 1, 2, 2]);
      expect(terrain.filled[basin]).toBe(lakeLevel);
      expect(terrain.seaFraction).toBe(2 / (n * n));
    }
  });

  it('packs the negative lake surface independently of the coast', () => {
    const source = materialTerrainSource(coastalTerrain());
    expect(source.lake!.data).toHaveLength(n * n * 4);
    expect(Array.from(source.lake!.data.subarray(4 * basin + 2, 4 * basin + 4))).toEqual([lakeLevel, 1]);
    expect(source.lake!.data[4 * coast + 3]).toBe(0);
  });

  it('keeps a smooth signed distance at the coast and excludes the enclosed basin', () => {
    const terrain = coastalTerrain();
    terrain.hydrology!.seaMask!.set(Uint8Array.from(terrain.height, (_, i) => Number(i % n < 2)));
    const side = 4 * n;
    const field = Float32Array.from({ length: side * side }, (_, i) => {
      const x = ((i % side) + 0.5) * width / side;
      const y = (Math.floor(i / side) + 0.5) * width / side;
      return Math.hypot(x - 475, y - 475) < 100 ? -12 : (x - 168) * 0.05;
    });
    terrain.field = { n: side, data: field, exact: true, floor: 0 };
    const texture = materialTerrainSource(terrain).coast!;
    expect(texture.n).toBeGreaterThan(side);
    const at = (metres: number) => Math.floor((metres * texture.n) / width);
    const row = at(350) * texture.n;
    const shore = texture.data.subarray(row + at(130), row + at(205));
    expect(shore[0]).toBeGreaterThan(0);
    expect(shore.at(-1)).toBeLessThan(0);
    expect(new Set(shore.filter(distance => Math.abs(distance) < 5)).size).toBeGreaterThan(4);
    for (let y = at(360); y <= at(590); y++) {
      const basinRow = texture.data.subarray(y * texture.n + at(360), y * texture.n + at(590));
      expect(basinRow.every(distance => distance < 0)).toBe(true);
    }
  });
});
