import { describe, expect, it } from 'vitest';
import type { Enclosure, Point } from '../../../rust/bridge/urban';
import type { World } from '../../src/gen/types';
import { tableScene, uvttDocument, uvttFrame, type UvttFrame } from '../../src/v2/uvtt';

const ring = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

function townWorld(enclosure: Enclosure, footprint = ring(40, 40, 20, 10)): World {
  const town = { layouts: [{ key: 'main', quarters: [], streets: [], blocks: [], enclosures: [enclosure] }], scene: { buildings: [{ footprint: [{ outer: footprint, holes: [] }] }] } };
  return { stats: {}, debug: { v2RustCities: { main: town } } } as unknown as World;
}

const areaOf = ({ view, width, height }: UvttFrame) => ({ x: view.cx - width / view.scale / 2, y: view.cy - height / view.scale / 2, width: width / view.scale, height: height / view.scale });
const documentOf = (world: World, frame: UvttFrame, image: string, buildings: boolean, city = true) => uvttDocument(tableScene(world, areaOf(frame), buildings, city), frame, image);

const enclosure: Enclosure = { path: ring(10, 20, 90, 55), kind: 'wall', style: 'curtain', curtain_width_m: 4, gates: [{ x: 50, y: 20 }] };

describe('Universal VTT export', () => {
  it('uses one physical projection for a rectangular image, walls and an interactive gate', () => {
    for (const [across, down, edge] of [
      [30, 20, 1600],
      [40, 30, 4096],
    ]) {
      const table = uvttFrame({ x: 0, y: 0, width: across * 1.5, height: down * 1.5 }, edge, 1.5);
      expect([table.width / table.pixelsPerGrid, table.height / table.pixelsPerGrid, table.metresPerGrid]).toEqual([across, down, 1.5]);
    }
    const frame = uvttFrame({ x: 10, y: 15, width: 150, height: 80 }, 1500, 5);
    const map = documentOf(townWorld(enclosure), frame, 'embedded PNG', true);
    expect(frame.width).toBe(1500);
    expect(frame.height).toBe(800);
    expect(frame.metresPerGrid).toBe(5);
    expect(map.format).toBe(0.3);
    expect(map.resolution).toEqual({ map_origin: { x: 0, y: 0 }, map_size: { x: 30, y: 16 }, pixels_per_grid: 50 });
    expect(map.image).toBe('embedded PNG');
    expect(map.portals).toHaveLength(2);
    const gate = map.portals[0];
    expect(gate.closed).toBe(true);
    expect(gate.freestanding).toBe(false);
    expect(gate.position.x).toBeCloseTo(8);
    expect(gate.position.y).toBeCloseTo(0.9);
    const startsAndEnds = map.line_of_sight.flatMap(line => [line[0], line.at(-1)]);
    for (const endpoint of gate.bounds) expect(startsAndEnds).toContainEqual(endpoint);
    // The house stands in under its eaves, by 0.8 m at most, and opens at its door.
    const house = map.line_of_sight.at(-1)!;
    expect(Math.min(...house.map(p => p.x))).toBeCloseTo(6.16);
    expect(Math.max(...house.map(p => p.y))).toBeCloseTo(6.84);
    for (const jamb of map.portals[1].bounds) expect([house[0], house.at(-1)!].some(p => Math.hypot(p.x - jamb.x, p.y - jamb.y) < 1e-6)).toBe(true);
    expect(documentOf(townWorld(enclosure), frame, '', false).line_of_sight).toHaveLength(map.line_of_sight.length - 1);
    expect(documentOf(townWorld(enclosure), frame, '', true, false)).toMatchObject({ line_of_sight: [], portals: [] });
  });

  it('clips to the image without joining lines through a cropped corner, and closes a door the edge cuts', () => {
    const frame = uvttFrame({ x: 50, y: 15, width: 30, height: 38 }, 760, 5);
    const map = documentOf(townWorld(enclosure), frame, '', true);
    // The half of the gate inside the picture: without it the wall would stay open.
    expect(map.portals).toHaveLength(1);
    expect(Math.min(...map.portals[0].bounds.map(p => p.x))).toBe(0);
    expect(map.line_of_sight).toHaveLength(2);
    for (const point of [...map.line_of_sight.flat(), ...map.portals[0].bounds]) {
      expect(point.x).toBeGreaterThanOrEqual(0);
      expect(point.y).toBeGreaterThanOrEqual(0);
      expect(point.x).toBeLessThanOrEqual(6);
      expect(point.y).toBeLessThanOrEqual(7.6);
    }
    // A clipped building remains an open polyline at the edge of the image.
    const house = map.line_of_sight.find(line => line.length > 2)!;
    expect(house[0].x).toBe(0);
    expect(house.at(-1)!.x).toBe(0);
    expect(house[0].y).not.toBe(house.at(-1)!.y);
  });

  it('chooses an importer-friendly grid at city and regional scales', () => {
    for (const extent of [13, 750, 15000, 400000]) {
      const frame = uvttFrame({ x: 0, y: 0, width: extent, height: extent }, 1600);
      expect(frame.pixelsPerGrid).toBeGreaterThanOrEqual(50);
      expect(Number.isInteger(frame.pixelsPerGrid)).toBe(true);
      expect(frame.metresPerGrid * frame.view.scale).toBeCloseTo(frame.pixelsPerGrid);
    }
  });

  it('leaves a shore break open and keeps open water arches free of vision barriers', () => {
    const shore: Enclosure = {
      ...enclosure,
      gates: [],
      gatehouses: [
        {
          gate: 0,
          kind: 'shore',
          shape: { outer: [], holes: [] },
          passage: [
            { x: 30, y: 20 },
            { x: 60, y: 20 },
          ],
          passage_width_m: 30,
          height_m: 1,
        },
      ],
    };
    const frame = uvttFrame({ x: 0, y: 0, width: 110, height: 100 }, 1100, 5);
    const shoreline = documentOf(townWorld(shore), frame, '', false);
    const water = documentOf(townWorld({ ...shore, gatehouses: [{ ...shore.gatehouses![0], kind: 'water' }] }), frame, '', false);
    expect(shoreline.portals).toEqual([]);
    expect(water.portals).toEqual([]);
    expect(shoreline.line_of_sight).toEqual(water.line_of_sight);
    expect(water.line_of_sight).toHaveLength(1);
    expect(water.line_of_sight[0][0]).not.toEqual(water.line_of_sight[0].at(-1));
  });
});
