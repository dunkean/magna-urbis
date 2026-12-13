import { describe, expect, it } from 'vitest';
import type { Enclosure, Layout, Street } from '../../../rust/bridge/urban';
import type { Vec2, World } from '../../src/gen/types';
import { fmgRoadInk } from '../../src/v2/fmgRoadInk';
import { minimalFeatures } from '../../src/v2/minimalFeatures';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';

const point = (x: number, y: number): Vec2 => ({ x, y });
const street = (role: string, ...path: Vec2[]): Street => ({ role, path, rank: 1, widths: path.map(() => 4) });
const layout = (streets: Street[], enclosures: Enclosure[] = []): Layout => ({ key: 'main', culture: 'test', center: point(50, 50), quarters: [], blocks: [], streets, warnings: [], enclosures });
const world = (water: Vec2[][][], bridges: World['bridges'] = [], y = 50): Pick<World, 'roads' | 'bridges' | 'terrain' | 'mapSize'> => ({
  mapSize: 100,
  roads: [{ path: [point(0, y), point(100, y)], width: 6, kind: 'major', editorSource: 'draw:fmg-route-0:burg' }],
  bridges,
  terrain: { v2CityGround: { geometry: { water } } } as unknown as World['terrain'],
});
const river = [[[point(45, 0), point(55, 0), point(55, 100), point(45, 100)]]];

describe('FMG route highlighting', () => {
  it('uses the replacement deck and both access ramps without drawing a join across an abutment gap', () => {
    const source = world(river, [{ a: point(45, 50), b: point(55, 50), width: 6 }]);
    const town = layout([street('bridge', point(45, 75), point(55, 75)), street('approach', point(40, 50), point(40, 75), point(44.95, 75)), street('approach', point(55, 75), point(60, 75), point(60, 50))]);
    expect(fmgRoadInk(source, [town])?.roads).toBe('M0.00,50.00L40.00,50.00L40.00,75.00L44.95,75.00M45.00,75.00L55.00,75.00L60.00,75.00L60.00,50.00L100.00,50.00');
  });

  it('takes the drawn gate opening instead of a street crossing the curtain nearby', () => {
    const town = layout(
      [street('street', point(20, 35), point(80, 35)), street('gate-street', point(20, 35), point(35, 30), point(75, 30), point(80, 35))],
      [{ kind: 'wall', style: 'curtain', curtain_width_m: 8, path: [point(45, 18), point(65, 18), point(65, 82), point(45, 82), point(45, 18)], gates: [point(45, 30), point(65, 30)] }],
    );
    const ink = fmgRoadInk(world([], [], 35), [town])?.roads;
    expect(ink).toContain('L35.00,30.00L75.00,30.00');
    expect(ink).toMatch(/^M0\.00,35\.00.*L100\.00,35\.00$/);
  });

  it('ends the ink at each bank when the final network does not cross the river', () => {
    expect(fmgRoadInk(world(river), [])?.roads).toBe('M0.00,50.00L45.00,50.00M55.00,50.00L100.00,50.00');
  });

  it('keeps the plain opening and only one copy of the replacement bridge in the compact map', () => {
    const bridge = street('bridge', point(45, 75), point(55, 75));
    const town = layout([bridge, bridge], [
      { kind: 'wall', style: 'curtain', path: [point(5, 5), point(25, 5), point(25, 85), point(5, 85), point(5, 5)], gates: [point(25, 50)] },
    ]);
    const source = world(river, [{ a: point(45, 50), b: point(55, 50), width: 6 }]);
    Object.assign(source.terrain, { coastline: [], lakes: [], rivers: [] });
    const city = { layouts: [town] } as RustTownSnapshot;
    const features = [...minimalFeatures(source as World, { cities: [city], cityByKey: { main: city } })];
    const walls = features.filter(f => f.layer === 'wall');
    expect(walls).toHaveLength(1);
    expect(walls[0].closed).toBe(false);
    expect(walls[0].points[0]).toEqual(point(25, 53.25));
    expect(walls[0].points.at(-1)).toEqual(point(25, 46.75));
    const decks = features.filter(f => f.layer === 'bridge');
    expect(decks).toHaveLength(1);
    expect(decks[0].points.every(p => Math.abs(p.y - 75) <= 2)).toBe(true);
  });
});
