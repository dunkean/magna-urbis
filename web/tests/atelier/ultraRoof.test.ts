import { describe, expect, it } from 'vitest';
import { createUltraRoof } from '../../src/v2/atelier/ultraRoof';
import { slots } from '../../src/render/city3d/materials';
import type { BuildingTriangle, BuildingVector } from '../../src/render/urbanBuildingGeometry';

const colour = [0.61, 0.32, 0.23] as const;

function ridge(cover: string, rise = 0, inward = false): [BuildingTriangle, BuildingTriangle] {
  const a: BuildingVector = [0, 0, 4], b: BuildingVector = [4, 0, 4 + rise];
  const material = `city3d:cover:${cover}`;
  const materials = { ...slots('stone', 'tile'), cladding: material };
  const fall = inward ? -0.5 : 0.5;
  const length = Math.hypot(rise / 4, fall, 1);
  const left: BuildingTriangle = {
    points: [a, b, [2, 2, 4 + rise / 2 - 2 * fall]],
    normal: [-(rise / 4) / length, fall / length, 1 / length], surface: 'roof', materials, material,
  };
  const right: BuildingTriangle = {
    points: [b, a, [2, -2, 4 + rise / 2 - 2 * fall]],
    normal: [-(rise / 4) / length, -fall / length, 1 / length], surface: 'roof', materials, material,
  };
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

  it('joins the wider thatched crown back into the pitch of both roof pans', () => {
    for (const cover of ['thatch', 'reed']) {
      const mesh = details(ridge(cover));
      expect(mesh.faces.some(face => face.material.startsWith('city3d:detail:stitched-thatch-ridge@'))).toBe(true);
      expect(mesh.vertices.some(p => Math.abs(p.y) > 0.3 && p.z < 3.9)).toBe(true);
      expect(mesh.vertices.some(p => p.y === 0 && p.z > 4.2)).toBe(true);
    }
  });
});
