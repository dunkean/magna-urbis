import { describe, expect, it } from 'vitest';
import { aaaDetails } from '../../src/v2/atelier/aaaDetails';
import { level, part } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import type { Design, InteriorPlan } from '../../src/v2/atelier/types';

function fixture() {
  const outline = rectangle({ x: -5, y: 0 }, { x: 5, y: 6 });
  const floor = level([part(outline)]);
  floor.wallMaterial = 'stone';
  const design: Design = {
    version: 1, name: 'Inn', culture: 'european-organic', role: 'commerce.inn',
    condition: 'maintained', seed: 80, basements: 1, levels: [floor, floor],
  };
  const storey: InteriorPlan['storeys'][number] = {
    rooms: [{ kind: 'hall', area: 60, outline: outline.outer, body: 0 }],
    doors: [{ front: true, at: { x: 0, y: 0 }, along: { x: 1, y: 0 }, width: 1.1, rooms: [0, null] }],
    windows: [-2.8, 2.8].map(x => ({ at: { x, y: 0 }, along: { x: 1, y: 0 }, width: 0.9, room: 0 })),
    stairs: [], hearths: [], looseWalls: [{ a: { x: -4, y: 4 }, b: { x: 4, y: 4 } }],
  };
  const plan: InteriorPlan = { recipe: 'inn', attic: false, fallback: 0, faults: [], ground: 1, storeys: [storey, storey] };
  return { design, plan, floor, storey };
}

describe('AAA facade details', () => {
  it('uses ground-relative positions and protects all thresholds and bays using the current plan', () => {
    const { design, plan, floor, storey } = fixture();
    const mesh = aaaDetails(design, plan);
    expect(mesh).toEqual(aaaDetails(design, plan));
    expect(mesh).toEqual(aaaDetails({ ...design, basements: 0, levels: [floor] }, { ...plan, ground: 0, storeys: [storey] }));
    const materials = mesh.faces.map(face => face.material);
    for (const name of ['lantern-horn', 'painted-sign', 'flower', 'dressed-stone']) {
      expect(materials.some(material => material.startsWith('city3d:detail:' + name + '@'))).toBe(true);
    }
    expect(materials.every(material => /^city3d:detail:[a-z-]+@[0-9a-f]{6}$/.test(material))).toBe(true);
    expect(mesh.vertices.every(v => Number.isFinite(v.x + v.y + v.z) && v.z >= 0 && v.z < floor.height)).toBe(true);
    const front = mesh.vertices.filter(v => v.y <= 1e-8 && Math.abs(v.x) < 4.74);
    expect(front.length).toBeGreaterThan(0);
    for (const opening of [...storey.doors, ...storey.windows]) {
      expect(front.every(v => Math.abs(v.x - opening.at.x) >= opening.width / 2 + 0.5 - 1e-8)).toBe(true);
    }
  });

  it('leaves room seams, missing building envelopes and loose walls clear', () => {
    const { design, plan, floor } = fixture();
    const setback = part(rectangle({ x: -4, y: 1 }, { x: 4, y: 5 }));
    const mesh = aaaDetails({ ...design, levels: [floor, { ...floor, parts: [setback] }] }, plan);
    expect(mesh.faces).toHaveLength(0);
  });

  it('uses a sconce in modern styles and grows only ivy on neglected temperate buildings', () => {
    const { design, plan } = fixture();
    const finishes = (d: Design) => aaaDetails(d, plan).faces.map(face => face.material);
    const modern = finishes({ ...design, culture: 'american-grid' });
    expect(modern).toContain('city3d:detail:opal-diffuser@f3e0ac');
    expect(modern.some(m => m.includes('lantern-horn'))).toBe(false);
    const abandoned = finishes({ ...design, condition: 'neglected' });
    expect(abandoned).toContain('city3d:detail:ivy-stem@5c563c');
    expect(abandoned.some(m => /flower|lantern|painted-sign/.test(m))).toBe(false);
    expect(finishes({ ...design, culture: 'medina', condition: 'neglected' }).some(m => m.includes('ivy-stem'))).toBe(false);
  });
});
