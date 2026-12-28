import { describe, expect, it } from 'vitest';
import { area, circle, combine, exposed, has, polygon, rectangle, transform, valid, validateDesign } from '../src/v2/atelier/geometry';
import type { Design, Level, Part, PlanStorey, Shape } from '../src/v2/atelier/types';

const box = (x0: number, y0: number, x1: number, y1: number): Shape => rectangle({ x: x0, y: y0 }, { x: x1, y: y1 });
const part = (id: string, shape: Shape): Part => ({ ...shape, id, roof: 'hip', pitch: 32, turn: 15 });
const level = (id: string, parts: Part[]): Level => ({ id, parts, seed: 1, height: 3, windows: 'auto' });
const fixed = (): PlanStorey => ({
  rooms: [{ kind: 'hall', body: 0, outline: box(0.5, 0.5, 5, 4).outer, area: 15.75, zone: 0 }],
  doors: [{ at: { x: 2, y: 0.5 }, along: { x: 1, y: 0 }, width: 0.9, rooms: [0, null], front: true }],
  windows: [{ at: { x: 5, y: 2 }, along: { x: 0, y: 1 }, width: 0.75, room: 0 }],
  stairs: [{ outline: box(1, 1, 2, 3).outer, foot: { x: 1.5, y: 1 }, head: { x: 1.5, y: 3 } }],
  hearths: [{ outline: box(2, 3.5, 3, 4).outer }],
  furniture: [{ kind: 'bench', outline: box(3, 1, 4.5, 1.5).outer }],
  grounds: [{ kind: 'path', outline: box(0, 0, 5.5, 0.5).outer }],
  wall: 0,
});
const design = (): Design => ({ version: 1, name: 'Courtyard house', role: 'dwelling.house', culture: 'test', seed: 42, levels: [level('ground', [part('main', box(0, 0, 6, 5))])] });

describe('Atelier footprint geometry', () => {
  it('joins four adjoining wings into a courtyard without filling the open centre', () => {
    const wings = [box(0, 0, 12, 3), box(9, 3, 12, 9), box(0, 9, 12, 12), box(0, 3, 3, 9)];
    const original = structuredClone(wings);
    const joined = combine(wings, [], 'union');
    expect(joined).toHaveLength(1);
    expect(joined[0].holes).toHaveLength(1);
    expect(valid(joined[0])).toBe(true);
    expect(area(joined[0])).toBe(108);
    expect(has(joined[0], { x: 1, y: 6 })).toBe(true);
    expect(has(joined[0], { x: 6, y: 6 })).toBe(false);
    expect(has(joined[0], { x: 3, y: 6 })).toBe(false);
    expect(has(joined[0], { x: 0, y: 6 })).toBe(false);
    expect(wings).toEqual(original);
  });

  it('cuts a hole, intersects the remaining floor, and keeps a separate courtyard pavilion', () => {
    const outer = box(0, 0, 10, 10);
    const opening = box(2, 2, 8, 8);
    const cut = combine([outer], [opening], 'difference');
    expect(cut).toHaveLength(1);
    expect(cut[0].holes).toHaveLength(1);
    expect(area(cut[0])).toBe(64);
    expect(combine(cut, [opening], 'intersection')).toEqual([]);

    const pavilion = box(4, 4, 6, 6);
    const withPavilion = combine(cut, [pavilion], 'union');
    expect(withPavilion).toHaveLength(2);
    expect(withPavilion.reduce((sum, shape) => sum + area(shape), 0)).toBe(68);
    expect(withPavilion.filter(shape => has(shape, { x: 5, y: 5 }))).toHaveLength(1);

    const east = combine(withPavilion, [box(5, -1, 11, 11)], 'intersection');
    expect(east.reduce((sum, shape) => sum + area(shape), 0)).toBe(34);
  });

  it('preserves geometry below the urban clipper area floor at millimetre precision', () => {
    const tiny = polygon([
      { x: 0, y: 0 },
      { x: 0.001, y: 0 },
      { x: 0, y: 0.001 },
    ]);
    const clipped = combine([tiny], [box(-1, -1, 1, 1)], 'intersection');
    expect(clipped).toHaveLength(1);
    expect(area(clipped[0])).toBe(0.0000005);
    expect(rectangle({ x: 1.2344, y: -2.0004 }, { x: 4.0004, y: 3.4446 }).outer).toContainEqual({ x: 1.234, y: -2 });
    expect(area(circle({ x: 2, y: 2 }, 2, 64))).toBeCloseTo(Math.PI * 4, 1);
    expect(() => circle({ x: 0, y: 0 }, 1, 2)).toThrow();
  });

  it('rejects degenerate and self-intersecting rings, and holes that touch or nest', () => {
    expect(() => box(0, 0, 5, 0)).toThrow();
    expect(() =>
      polygon([
        { x: 0, y: 0 },
        { x: 4, y: 4 },
        { x: 0, y: 4 },
        { x: 4, y: 0 },
      ]),
    ).toThrow();
    expect(() =>
      polygon([
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 2, y: 0 },
        { x: 4, y: 4 },
        { x: 0, y: 4 },
      ]),
    ).toThrow();
    expect(() =>
      polygon([
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 4 },
        { x: 2, y: 0 },
        { x: 0, y: 4 },
      ]),
    ).toThrow();
    const outer = box(0, 0, 10, 10).outer;
    expect(valid({ outer, holes: [box(0, 2, 2, 4).outer] })).toBe(false);
    expect(valid({ outer, holes: [box(1, 1, 5, 5).outer, box(2, 2, 3, 3).outer] })).toBe(false);
    expect(valid({ outer, holes: [box(7, 7, 9, 9).outer, box(8, 8, 9.5, 9.5).outer] })).toBe(false);
  });

  it('moves and mirrors both rings around the filled-area centroid', () => {
    const courtyard = { outer: box(0, 0, 8, 4).outer, holes: [box(1, 1, 3, 3).outer] };
    const original = structuredClone(courtyard);
    // The full area has centroid (4, 2); removing the left-side hole shifts x to 30/7.
    const reflected = transform(courtyard, { x: 1, y: 2 }, 0, 1, true);
    expect(Math.max(...reflected.outer.map(p => p.x))).toBe(9.571);
    expect(reflected.holes[0]).toContainEqual({ x: 6.571, y: 3 });
    expect(has(reflected, { x: 7.571, y: 4 })).toBe(false);
    expect(area(reflected)).toBeCloseTo(28, 8);

    const turned = transform(box(0, 0, 8, 4), { x: 1, y: 2 }, 90, 2);
    expect(turned.outer).toContainEqual({ x: 9, y: -4 });
    expect(area(turned)).toBe(128);
    expect(courtyard).toEqual(original);
    expect(() => transform(courtyard, { x: 0, y: 0 }, 0, 0)).toThrow();
  });

  it('exposes lower roofs wherever the upper storey has no floor, retaining roof metadata', () => {
    const base = level('ground', [part('main', box(0, 0, 12, 8)), part('wing', box(13, 0, 16, 8))]);
    const upper = level('first', [part('tower', box(4, 0, 8, 8)), part('over-wing', box(13, 0, 16, 8))]);
    const roofs = exposed(base, upper);
    expect(roofs).toHaveLength(2);
    expect(new Set(roofs.map(roof => roof.id)).size).toBe(2);
    for (const roof of roofs) expect(roof).toMatchObject({ roof: 'hip', pitch: 32, turn: 15 });
    expect(roofs.map(area)).toEqual([32, 32]);
    expect(roofs.some(roof => has(roof, { x: 6, y: 4 }))).toBe(false);

    const top = exposed(upper);
    expect(top).toEqual(upper.parts);
    expect(top[0].outer[0]).not.toBe(upper.parts[0].outer[0]);
    const coveredCourtyard = { outer: box(0, 0, 12, 8).outer, holes: [box(3, 2, 9, 6).outer] };
    const courtyardRoof = exposed(level('ground', [base.parts[0]]), level('first', [part('courtyard', coveredCourtyard)]));
    expect(courtyardRoof.map(area)).toEqual([24]);
    expect(has(courtyardRoof[0], { x: 6, y: 4 })).toBe(true);
  });
});

describe('Atelier design import', () => {
  it('snaps the design grid but preserves the exact positions of openings in an accepted plan', () => {
    const input = design();
    input.entrance = { x: 0.3377, y: -1 };
    input.levels[0].height = 3.2501;
    input.levels[0].fixed = fixed();
    input.levels[0].fixed.doors[0].at.x = 2.0004;
    const imported = validateDesign(input);
    expect(imported.entrance).toEqual({ x: 0.338, y: -1 });
    expect(imported.levels[0].height).toBe(3.25);
    expect(imported.levels[0].fixed).toEqual(input.levels[0].fixed);
    expect(imported.levels[0].fixed?.rooms[0].outline[0]).not.toBe(input.levels[0].fixed.rooms[0].outline[0]);
    expect(input.levels[0].fixed.doors[0].at.x).toBe(2.0004);
  });

  it('rejects invalid coordinates, metadata, versions, duplicate IDs and oversized input', () => {
    expect(() => validateDesign({ ...design(), version: 2 })).toThrow(/version/i);
    expect(() => validateDesign({ ...design(), levels: [] })).toThrow(/levels/i);
    expect(() => validateDesign({ ...design(), levels: Array.from({ length: 33 }, () => ({})) })).toThrow(/levels/i);

    const input = design();
    input.levels[0].parts[0].outer[0].x = Infinity;
    expect(() => validateDesign(input)).toThrow(/outer/i);
    input.levels[0].parts[0].outer[0].x = 0;
    input.levels[0].parts[0].pitch = 81;
    expect(() => validateDesign(input)).toThrow(/pitch/i);
    input.levels[0].parts[0].pitch = 32;
    input.levels[0].height = 2.199;
    expect(() => validateDesign(input)).toThrow(/height/i);
    input.levels[0].height = 3;
    input.levels.push(structuredClone(input.levels[0]));
    expect(() => validateDesign(input)).toThrow(/unique ID/i);
  });

  it('rejects malformed fixed outlines, fittings and room references', () => {
    const input = design();
    const storey = fixed();
    input.levels[0].fixed = storey;
    storey.windows[0].room = 99;
    expect(() => validateDesign(input)).toThrow(/windows.*room/i);
    storey.windows[0].room = 0;
    storey.doors[0].rooms = [0, 0];
    expect(() => validateDesign(input)).toThrow(/doors.*rooms/i);
    storey.doors[0].rooms = [0, null];
    storey.furniture![0].outline = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ];
    expect(() => validateDesign(input)).toThrow(/furniture.*outline/i);
  });
});
