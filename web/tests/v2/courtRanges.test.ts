import { describe, expect, it } from 'vitest';
import { netPolygonArea } from '../../src/gen/core/geom';
import { massingFootprint, pieceRoof, pieceVolumes, type MassingPiece } from '../../src/render/cityMassing';
import { houseOf } from '../../src/v2/interiors/card';
import { clip, shape, size } from '../../src/v2/atelier/planFootprint';
import { valid } from '../../src/v2/atelier/geometry';

const ring = (...points: number[][]) => points.map(([x, y]) => ({ x, y }));
const rect = (x: number, y: number, w: number, h: number) => ring([x, y], [x + w, y], [x + w, y + h], [x, y + h]);
const court = { outer: ring([4, 0], [41, 0.4], [37, 33], [8, 35], [4, 38], [2, 35], [0, 36]), holes: [ring([7, 3], [37, 3.4], [34, 30], [8, 32], [4, 34], [3, 32]).reverse()] };
const pair = { outer: rect(0, 0, 42, 30), holes: [rect(3, 3, 14, 24), rect(22, 4, 16, 22)] };
const flat: MassingPiece = { roof: 'flat', floors: 2, eave_m: 6, rise_m: 0, ridges: [], wall: 'earth', cover: 'earth' };
const volume = (outer: typeof court.outer) => ({ ...flat, ring: outer.map(({ x, y }): [number, number] => [x, y]) });

describe('courtyard houses', () => {
  for (const [label, land] of [
    ['oblique', court],
    ['double', pair],
  ] as const) {
    it('sends entire wings to the room solver, ' + label, () => {
      const house = houseOf({ id: 'house', footprint: [land], programme: { massing: [flat] } }, 'dwelling.house')!;
      const wings = house.card.bodies.map(body => shape(body.outline));
      if (land === court) expect(wings).toHaveLength(4);
      expect(wings.every(p => valid(p) && p.outer.length >= 4)).toBe(true);
      expect(house.eaves).toEqual(wings.map(() => 6));
      expect(size(wings)).toBeCloseTo(size([land]), 6);
      expect(size(clip(wings, [land], 'xor'))).toBeLessThan(1e-6);
    });

    for (const roof of ['flat', 'dome', 'hip'] as const) {
      it('keeps the ' + label + ' court open on legacy ' + roof + ' buildings', () => {
        const mass = { ...flat, roof, rise_m: roof === 'flat' ? 0 : 3, volumes: [volume(land.outer)] };
        expect(massingFootprint([land], [mass])).toEqual([land]);
        const faces = pieceRoof(land, mass, 0);
        const area = faces.reduce((s, f) => s + netPolygonArea(f.points, f.holes), 0);
        expect(area).toBeCloseTo(size([land]), 5);
      });
    }
  }

  it('keeps the recessed elbow in a tenement from La’louliyyine in four wings', () => {
    // Relative coordinates in metres, collinear samples omitted.
    const land = {
      outer: ring([0, 0], [-58.47, -16.86], [-56.88, -23.39], [-30, -25.42], [-22, -53.01], [13.4, -42.8], [11.81, -29.7], [8.59, -8.59], [7.59, -4.72]),
      holes: [ring([1.67, -5.76], [4.11, -7.24], [4.66, -9.39], [7.85, -30.23], [9.01, -39.9], [-19.27, -48.06], [-26.93, -21.64], [-53.62, -19.62], [-0.65, -4.35])],
    };
    for (const hole of [land.holes[0], [...land.holes[0]].reverse()]) {
      const house = houseOf({ id: 'medina', footprint: [{ ...land, holes: [hole] }] }, 'dwelling.tenement')!;
      const wings = house.card.bodies.map(body => shape(body.outline));
      expect(wings).toHaveLength(4);
      expect(size(clip(wings, [land], 'xor'))).toBeLessThan(1e-6);
    }
  });

  it('retains authored wings, details and an elevated bridge over the opening', () => {
    const land = { outer: rect(0, 0, 20, 20), holes: [rect(4, 4, 12, 12)] };
    const pieces = [rect(0, 0, 20, 4), rect(0, 16, 20, 4), rect(0, 4, 4, 12), rect(16, 4, 4, 12)].map(volume);
    const bridge = { ...volume(rect(4, 8, 12, 2)), base_m: 3 };
    const volumes = pieceVolumes(land, { ...flat, volumes: [...pieces, bridge] });
    expect(volumes).toHaveLength(5);
    expect(volumes[4].base_m).toBe(3);
  });
});
