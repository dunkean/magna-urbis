import { describe, expect, it } from 'vitest';
import { createUltraRoof } from '../../src/v2/atelier/ultraRoof';
import { slots } from '../../src/render/city3d/materials';
import type { BuildingTriangle, BuildingVector } from '../../src/render/urbanBuildingGeometry';

const colour = [0.61, 0.32, 0.23] as const;

function ridge(cover: string, rise = 0, inward = false): [BuildingTriangle, BuildingTriangle] {
  const a: BuildingVector = [0, 0, 4],
    b: BuildingVector = [4, 0, 4 + rise];
  const material = `city3d:cover:${cover}`;
  const materials = { ...slots('stone', 'tile'), cladding: material };
  const fall = inward ? -0.5 : 0.5;
  const length = Math.hypot(rise / 4, fall, 1);
  const left: BuildingTriangle = { points: [a, b, [2, 2, 4 + rise / 2 - 2 * fall]], normal: [-(rise / 4) / length, fall / length, 1 / length], surface: 'roof', materials, material };
  const right: BuildingTriangle = { points: [b, a, [2, -2, 4 + rise / 2 - 2 * fall]], normal: [-(rise / 4) / length, -fall / length, 1 / length], surface: 'roof', materials, material };
  return [left, right];
}

function details(faces: BuildingTriangle[]) {
  const roof = createUltraRoof({ seed: 39 });
  faces.forEach(face => roof.face(face, colour));
  return roof.finish();
}

describe('Ultra measured roof caps', () => {
  it('covers the existing narrow cap with jointed tile courses and deduplicates pans', () => {
    const [left, right] = ridge('tile');
    const mesh = details([left, right]);
    expect(mesh.faces.length).toBeGreaterThan(100);
    expect(details([left, right, right, left])).toEqual(mesh);
    expect(mesh.faces.every(face => face.material.startsWith('city3d:detail:terracotta-ridge-tile@'))).toBe(true);
    expect(mesh.vertices.some(p => Math.abs(p.y) > 0.2 && p.z < 4)).toBe(true);
    expect(mesh.vertices.filter(p => Math.abs(p.y) < 1e-8 && p.x > 0 && p.x < 4).every(p => p.z > 4.077)).toBe(true);
  });

  it('follows a sloping hip and uses fasteners on a folded metal cap', () => {
    const mesh = details(ridge('zinc', 1));
    expect(mesh.faces.some(face => face.material.startsWith('city3d:detail:flashing-fastener@'))).toBe(true);
    expect(mesh.vertices.some(p => Math.abs(p.y) < 1e-8 && p.x > 3.8 && p.z > 5)).toBe(true);
    expect(mesh.vertices.some(p => Math.abs(p.y) < 1e-8 && p.x < 0.2 && p.z < 4.2)).toBe(true);
  });

  it('leaves valleys, unmatched pans and unsupported roof finishes alone', () => {
    expect(details(ridge('tile', 0, true)).faces).toHaveLength(0);
    expect(details(ridge('tile').slice(0, 1)).faces).toHaveLength(0);
    expect(details(ridge('earth')).faces).toHaveLength(0);
    const [left, right] = ridge('slate');
    expect(details([left, { ...right, normal: left.normal }]).faces).toHaveLength(0);
    expect(details([left, { ...right, material: 'city3d:detail:ridge@ccbbaa' }]).faces).toHaveLength(0);
  });

  it('covers a split dormer ridge only when both sides agree along its full length', () => {
    const [pan, other] = ridge('tile');
    const strip = (x: number, y: number, z = 4.01): BuildingTriangle => ({
      ...other,
      points: [
        [x, 0, z],
        [y, 0, z],
        [(x + y) / 2, -2, z - 1],
      ],
    });
    const first = strip(0, 1.5),
      second = strip(4, 1.5);
    const cap = details([first, second, pan]);
    expect(cap.faces.length).toBeGreaterThan(20);
    expect(details([pan, second, first])).toEqual(cap);
    expect(details([pan, first])).toEqual(details([]));
    expect(details([pan, first, strip(4, 1.6)])).toEqual(details([]));
    expect(details([pan, first, strip(4, 1.5, 4.06)])).toEqual(details([]));
    expect(details([pan, first, { ...second, normal: pan.normal }])).toEqual(details([]));
  });

  it('adds an uneven cut only on a measured, exposed eave and keeps its ends tucked in', () => {
    const [pan, opposite] = ridge('tile', 0, true);
    const trim: BuildingTriangle = { ...opposite, material: 'city3d:detail:ridge@ccbbaa' };
    const mesh = details([pan, trim]);
    expect(details([trim, pan])).toEqual(mesh);
    expect(details([pan])).toEqual(details([]));
    expect(details([pan, opposite, trim])).toEqual(details([]));
    expect(details([ridge('steel', 0, true)[0], trim])).toEqual(details([]));
    expect(mesh.faces.length).toBeGreaterThan(6);
    expect(mesh.vertices.every(v => v.y <= 0 && v.y > -0.12)).toBe(true);
    expect(mesh.vertices.filter(v => v.x === 0 || v.x === 4).every(v => v.y >= -0.045)).toBe(true);
    const tips = mesh.vertices.filter(v => v.y < -0.05);
    expect(new Set(tips.map(v => v.z)).size).toBeGreaterThan(5);
    const ruin = createUltraRoof({ seed: 39, condition: 'ruin' });
    for (const f of [pan, trim]) ruin.face(f, colour);
    expect(ruin.finish().faces).toHaveLength(0);
  });

  it('bounds extra geometry for a complex of thatched roofs', () => {
    const faces: BuildingTriangle[] = [];
    for (let i = 0; i < 80; i++) {
      const [pan, trim] = ridge('thatch', 0, true);
      for (const f of [pan, { ...trim, material: 'city3d:detail:ridge@ccbbaa' }]) {
        const shift = ([x, y, z]: BuildingVector): BuildingVector => [x + 5 * i, y, z];
        const [a, b, c] = f.points;
        faces.push({ ...f, points: [shift(a), shift(b), shift(c)] });
      }
    }
    const mesh = details(faces);
    expect(mesh.faces.length).toBeGreaterThan(200);
    expect(mesh.faces.reduce((sum, f) => sum + f.vertices.length - 2, 0)).toBeLessThanOrEqual(576);
  });

  it('joins the wider thatched crown back into the pitch of both roof pans', () => {
    for (const cover of ['thatch', 'reed']) {
      const mesh = details(ridge(cover));
      expect(mesh.faces.some(face => face.material.startsWith('city3d:detail:stitched-thatch-ridge@'))).toBe(true);
      expect(mesh.vertices.some(p => Math.abs(p.y) > 0.3 && p.z < 3.9)).toBe(true);
      expect(mesh.vertices.some(p => p.y === 0 && p.z > 4.2)).toBe(true);
    }
  });
});
