import { describe, expect, it } from 'vitest';
import { bbox, cross, polygonArea, sub } from '../src/gen/core/geom';
import { area, circle, has, polygon, rectangle } from '../src/v2/atelier/geometry';
import { mergeRoofs, roofSurfaces } from '../src/v2/atelier/roofLayer';
import { roofPatches, type RoofTradition } from '../src/v2/atelier/sceneRoof';
import type { Design, Part, Point, Roof, Shape } from '../src/v2/atelier/types';

const tradition: RoofTradition = { roof: 'gable', pitch: 35, wall: 'timber', cover: 'tile' };
const profiles = ['flat', 'gable', 'hip', 'shed', 'pyramid', 'cone', 'dome', 'barrel', 'ring', 'tent'] as const satisfies readonly Roof[];
const box = (x0: number, y0: number, x1: number, y1: number): Shape => rectangle({ x: x0, y: y0 }, { x: x1, y: y1 });
const part = (shape: Shape, roof: Roof, id = 'main'): Part => ({ ...shape, id, roof, pitch: 35, turn: 0 });
const covers = (p: Part) => roofPatches(p, 3, tradition).filter(patch => patch.kind === 'cover');

function sample(cover: ReturnType<typeof covers>, p: Point): number | undefined {
  for (const { points } of cover) {
    const [a] = points;
    for (let i = 2; i < points.length; i++) {
      const b = points[i - 1],
        c = points[i];
      const ab = sub(b, a),
        ac = sub(c, a),
        ap = sub(p, a);
      const determinant = cross(ab, ac);
      if (Math.abs(determinant) < 1e-10) continue;
      const u = cross(ap, ac) / determinant,
        v = cross(ab, ap) / determinant;
      if (u >= -1e-7 && v >= -1e-7 && u + v <= 1 + 1e-7) return a.z + u * (b.z - a.z) + v * (c.z - a.z);
    }
  }
}

const recessed = polygon([
  { x: 0, y: 0 },
  { x: 14, y: 0 },
  { x: 14, y: 5 },
  { x: 9, y: 5 },
  { x: 9, y: 12 },
  { x: 4, y: 12 },
  { x: 4, y: 8 },
  { x: 0, y: 8 },
]);
const court = { ...recessed, holes: [box(4, 2, 8, 4).outer] };

const cases: [string, Shape][] = [
  ['a rectangle', box(0, 0, 14, 8)],
  ['a round tower', circle({ x: 8, y: 5 }, 5, 40)],
  ['a recessed footprint', recessed],
  ['a recessed courtyard', court],
];

describe('Atelier explicit roof profiles', () => {
  it.each(cases)('keeps every profile distinct and covers the exposed plan of %s', (_, shape) => {
    const { minX, minY, maxX, maxY } = bbox(shape.outer);
    const probes = Array.from({ length: 121 }, (_, i) => ({ x: minX + ((maxX - minX) * ((i % 11) + 0.33)) / 11, y: minY + ((maxY - minY) * (Math.floor(i / 11) + 0.67)) / 11 }));
    const signatures = profiles.map(roof => {
      const faces = covers(part(shape, roof));
      expect(
        faces.reduce((sum, { points }) => sum + Math.abs(polygonArea(points)), 0),
        roof,
      ).toBeCloseTo(area(shape), 6);
      return probes
        .map(p => {
          const height = sample(faces, p);
          expect(height !== undefined, `${roof} at ${p.x}, ${p.y}`).toBe(has(shape, p));
          return height?.toFixed(4);
        })
        .join('|');
    });
    expect(new Set(signatures).size).toBe(profiles.length);
  });

  it('updates both exposed fragments of a joint roof without filling the upper-floor cut', () => {
    const low = [part(box(0, 0, 7, 8), 'flat', 'west'), part(box(7, 0, 14, 8), 'flat', 'east')];
    const upper = part(box(5, 0, 9, 8), 'flat', 'upper');
    const design: Design = {
      version: 1,
      name: 'Wings',
      role: 'dwelling.house',
      culture: 'european-organic',
      seed: 1,
      levels: [
        { id: 'lower', parts: low, height: 3, seed: 1, windows: 'auto' },
        { id: 'upper', parts: [upper], height: 3, seed: 1, windows: 'auto' },
      ],
    };
    mergeRoofs(design.levels[0], ['west', 'east'], 'wings');
    for (const roof of ['flat', 'hip', 'dome', 'tent'] as const) {
      for (const member of low) member.roof = roof;
      const surfaces = roofSurfaces(design, 0);
      expect(surfaces.map(surface => surface.id).sort()).toEqual(['east', 'west']);
      for (const surface of surfaces) {
        expect(surface).toMatchObject({ roofGroup: 'wings', roof });
        const faces = covers(surface);
        expect(faces.reduce((sum, { points }) => sum + Math.abs(polygonArea(points)), 0)).toBeCloseTo(40, 6);
        expect(sample(faces, { x: 7, y: 4 })).toBeUndefined();
        expect(faces.some(face => face.points.some(p => p.z > 3.2))).toBe(roof !== 'flat');
      }
    }
  });
});
