import { expect, it } from 'vitest';
import { city3dFarmBuildings, city3dFarmSources } from '../../src/render/city3d/display';
import { eachBuildingTriangle } from '../../src/render/urbanBuildingGeometry';
import { standaloneFarmstead } from '../../src/v2/standaloneBuildings';
import { catalogueExterior } from '../../src/v2/atelier/catalogueExterior';
import { example } from '../../src/v2/atelier/document';
import { projectCity } from '../../src/v2/atelier/projection';
import { atelierModel } from '../../src/v2/atelier/scene';
import type { InteriorPlan } from '../../src/v2/atelier/types';
import { STRIDE } from '../../src/v2/interiors/model';

async function draw(role: string, width: number, depth: number, seed: number, variant = 'auto') {
  return catalogueExterior({ ...example(true, true), role, culture: 'european-organic', seed, lot: { width, depth, wealth: 0.55 } }, variant, true, id => id);
}
function meshes(d: Awaited<ReturnType<typeof draw>>) {
  const lot = projectCity(d, { x: 300, y: 150 });
  const placed = standaloneFarmstead({ ...lot, angle: 31 });
  return city3dFarmBuildings(city3dFarmSources([placed], undefined, undefined), {});
}

it('keeps roof panels, beams and a walkable deck on generated slips after placement', async () => {
  for (const [role, w, h] of [
    ['craft.shipyard', 32, 40],
    ['shipyard', 10, 16],
  ] as const) {
    const counts = new Set<number>();
    for (let i = 0; i < 5; i++) {
      const d = await draw(role, w, h, i);
      const parts = d.levels[0].parts;
      counts.add(parts.length);
      expect(parts.every(p => p.roof === 'gable' && p.pitch > 0)).toBe(true);
      const buildings = meshes(d);
      expect(buildings).toHaveLength(parts.length);
      for (const b of buildings)
        for (const overview of [false, true]) {
          let roof = false,
            deck = false,
            timber = false;
          eachBuildingTriangle(
            b,
            t => {
              const zs = t.points.map(p => p[2]);
              if (Math.max(...zs) > d.levels[0].height + 0.2) roof = true;
              if (zs.every(z => Math.abs(z - 0.12) < 0.001)) deck = true;
              if (Math.max(...zs) - Math.min(...zs) > 4) timber = true;
            },
            overview,
          );
          expect({ deck, roof, timber }).toEqual({ deck: true, roof: true, timber: true });
        }
    }
    if (w > 15) expect(counts.size).toBeGreaterThan(1);
  }
});

it('draws the covers over the open shipyard plan and removes them in cutaway', async () => {
  const d = await draw('craft.shipyard', 32, 40, 26);
  const plan: InteriorPlan = { recipe: 'shipyard', culture: d.culture, storeys: [{ wall: 0, rooms: [], stairs: [], windows: [], doors: [], hearths: [] }], attic: false, fallback: 0, faults: [] };
  for (const cut of [-1, 0]) {
    const { data } = atelierModel(d, plan, cut);
    let deck = false,
      roof = false;
    for (let i = 1; i < data.length; i += STRIDE) {
      if (data[i] > 0.13 && data[i] < 0.16) deck = true;
      if (data[i] > d.levels[0].height + 0.2) roof = true;
    }
    expect({ deck, roof }).toEqual({ deck: true, roof: cut < 0 });
  }
});

it('does not cap an explicitly uncovered working deck even from far away', async () => {
  const d = await draw('craft.shipyard', 22, 28, 2, 'site.rect');
  for (const overview of [false, true]) {
    let top = -Infinity;
    for (const b of meshes(d))
      eachBuildingTriangle(
        b,
        t => {
          for (const p of t.points) top = Math.max(top, p[2]);
        },
        overview,
      );
    expect(top).toBeCloseTo(0.12);
  }
});
