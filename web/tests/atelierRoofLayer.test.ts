import { describe, expect, it } from 'vitest';
import { polygonArea } from '../src/gen/core/geom';
import { area, circle, has, rectangle, validateDesign } from '../src/v2/atelier/geometry';
import { mergeRoofs, roofSurfaces, splitRoofs } from '../src/v2/atelier/roofLayer';
import { roofPatches, type RoofTradition } from '../src/v2/atelier/sceneRoof';
import type { Design, Part } from '../src/v2/atelier/types';

const tradition: RoofTradition = { roof: 'gable', pitch: 45, wall: 'timber', cover: 'tile' };
const part = (id: string, x: number, y: number, w: number, h: number, options: Partial<Part> = {}): Part => ({ ...rectangle({ x, y }, { x: x + w, y: y + h }), id, roof: 'auto', pitch: 0, turn: 0, ...options });
const design = (...levels: Part[][]): Design => ({ version: 1, name: 'Wings', role: 'dwelling.house', culture: 'european-organic', seed: 1, levels: levels.map((parts, i) => ({ id: String(i), height: 3, parts, seed: 1, windows: 'auto' })) });
const cover = (p: Part) => roofPatches(p, 3, tradition).filter(patch => patch.kind === 'cover');
const projected = (p: Part) => cover(p).reduce((sum, { points }) => sum + Math.abs(polygonArea(points)), 0);

describe('Atelier roof layer', () => {
  it('uses the first pick’s settings and erases only the roof seam, including on a locked plan', () => {
    const d = design([part('a', 0, 0, 6, 6), part('b', 6, 0, 6, 6, { roof: 'gable', pitch: 40, turn: 90 })]);
    const level = d.levels[0];
    level.fixed = { rooms: [], doors: [], windows: [], stairs: [], hearths: [] };
    const plan = structuredClone(level.fixed);
    const footprints = () => level.parts.map(({ id, outer, holes }) => ({ id, outer, holes }));
    const before = structuredClone(footprints());
    mergeRoofs(level, ['b', 'a'], 'main');
    const reopened = validateDesign(JSON.parse(JSON.stringify(d)));
    const roofs = roofSurfaces(reopened, 0);
    expect(roofs).toHaveLength(1);
    expect(roofs[0]).toMatchObject({ roof: 'gable', pitch: 40, turn: 90, roofGroup: 'main' });
    expect(projected(roofs[0])).toBeCloseTo(72);
    expect(roofPatches(roofs[0], 3, tradition).some(p => p.kind === 'edge' && p.points.every(q => q.x === 6))).toBe(false);
    splitRoofs(level, ['a']);
    expect(roofSurfaces(d, 0)).toHaveLength(2);
    expect(level.parts.every(p => !p.roofGroup)).toBe(true);
    expect(footprints()).toEqual(before);
    expect(level.fixed).toEqual(plan);
  });

  it('refuses different heights, gaps and point contacts without a partial edit', () => {
    for (const other of [part('b', 4, 0, 4, 4, { extra: 1 }), part('b', 5, 0, 4, 4), part('b', 4, 4, 4, 4)]) {
      const level = design([part('a', 0, 0, 4, 4), other]).levels[0];
      const before = structuredClone(level);
      expect(() => mergeRoofs(level, ['a', 'b'], 'bad')).toThrow();
      expect(level).toEqual(before);
    }
  });

  it('extends an existing group around an open courtyard and keeps the inner eaves', () => {
    const d = design([part('north', 0, 0, 12, 3), part('west', 0, 3, 3, 6), part('south', 0, 9, 12, 3), part('east', 9, 3, 3, 6)]);
    mergeRoofs(d.levels[0], ['north', 'west', 'south'], 'U');
    mergeRoofs(d.levels[0], ['north', 'east'], 'court');
    const roofs = roofSurfaces(d, 0);
    expect(roofs).toHaveLength(1);
    expect(roofs[0].holes).toHaveLength(1);
    expect(has(roofs[0], { x: 6, y: 6 })).toBe(false);
    expect(projected(roofs[0])).toBeCloseTo(108);
  });

  it('cuts a joined roof into pickable terraces, omits buried parts and leaves a detached roof alone', () => {
    const d = design([part('west', 0, 0, 6, 6), part('east', 6, 0, 6, 6), part('buried', 14, 0, 6, 6), part('annex', 24, 0, 6, 6)], [part('crossing', 5, 0, 2, 6), part('top', 14, 0, 6, 6)]);
    mergeRoofs(d.levels[0], ['west', 'east'], 'lower');
    const before = structuredClone(d);
    const roofs = roofSurfaces(d, 0);
    expect(roofs).toHaveLength(3);
    const terraces = roofs.filter(p => p.roofGroup === 'lower');
    expect(terraces.map(p => p.id).sort()).toEqual(['east', 'west']);
    for (const p of terraces) {
      expect(projected(p)).toBeCloseTo(30);
      expect(cover(p).every(face => face.points.every(q => q.z === 3.1))).toBe(true);
    }
    expect(roofs.find(p => p.id === 'annex')?.roof).toBe('auto');
    expect(d).toEqual(before);
  });

  it('respects a taller neighbour and keeps an explicitly chosen roof on its wing', () => {
    const d = design([part('wing', 0, 0, 8, 6), part('tower', 8, 0, 4, 6, { extra: 2 })]);
    const [wing, tower] = roofSurfaces(d, 0);
    expect(wing.roof).toBe('flat');
    expect(tower.roof).toBe('auto');
    expect(cover(tower).every(face => face.points.every(p => p.z >= 5.1))).toBe(true);
    d.levels[0].parts[0].roof = 'hip';
    expect(roofSurfaces(d, 0)[0].roof).toBe('hip');
  });

  it('keeps the lower ceiling under an overhang until a raised wing reaches it', () => {
    const d = design([part('base', 0, 0, 12, 8)], [], [part('bridge', 4, 0, 4, 8)]);
    const [below] = roofSurfaces(d, 0);
    expect(below.roof).toBe('flat');
    expect(projected(below)).toBeCloseTo(96);
    const base = d.levels[0].parts[0];
    base.roof = 'gable';
    base.pitch = 70;
    const [pitched] = roofSurfaces(d, 0);
    const top = Math.max(...cover(pitched).flatMap(face => face.points.map(p => p.z)));
    expect(top).toBeGreaterThan(3.1);
    expect(top).toBeLessThanOrEqual(6.00001);
    expect(base.pitch).toBe(70);
    base.extra = 3;
    const raised = roofSurfaces(d, 0);
    expect(raised.map(area)).toEqual([32, 32]);
    expect(raised.every(p => p.id === 'base' && p.extra === 3)).toBe(true);
  });

  it.each([0, 4])('joins equal-width wings with the same ridge height at offset %i', x => {
    const d = design([part('crossbar', 0, 0, 12, 4), part('wing', x, 4, 4, 6)]);
    mergeRoofs(d.levels[0], ['crossbar', 'wing'], 'wings');
    const [roof] = roofSurfaces(d, 0);
    expect(projected(roof)).toBeCloseTo(72);
    const pans = cover(roof);
    expect(pans).toHaveLength(roof.outer.length);
    for (const pan of pans) expect(Math.max(...pan.points.map(p => p.z))).toBeCloseTo(5.1);
  });

  it('joins a short side wing at its own ridge before continuing up the main block', () => {
    const d = design([part('main', -10, -7.5, 20, 15), part('wing', 10, -1, 3, 5)]);
    mergeRoofs(d.levels[0], ['main', 'wing'], 'joined');
    const [roof] = roofSurfaces(d, 0);
    expect(projected(roof)).toBeCloseTo(315);
    const points = cover(roof).flatMap(p => p.points);
    expect(points.some(p => Math.abs(p.x - 10.5) < 1e-6 && Math.abs(p.y - 1.5) < 1e-6 && Math.abs(p.z - 5.6) < 1e-6)).toBe(true);
    expect(Math.max(...points.map(p => p.z))).toBeCloseTo(10.6);
  });

  it('gives a round tower a common apex in a gabled tradition', () => {
    const tower = { ...part('tower', 0, 0, 2, 2), ...circle({ x: 0, y: 0 }, 4, 16) };
    expect(projected(tower)).toBeCloseTo(area(tower));
    expect(cover(tower).every(face => face.points.some(p => Math.hypot(p.x, p.y) < 1e-6 && p.z > 6))).toBe(true);
  });
});
