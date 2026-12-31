import { siteVisualScene } from '../../src/ui/urbanSilhouettes';
import { necropolisCondition, townRuin } from '../../src/v2/townRuin';
import { houseSurfaceLayer, HOUSE_TILE_LAYERS } from '../../src/render/houseSurfaceTexture';
import { describe, expect, it } from 'vitest';
import { city3dFarmBuildings, city3dFarmSources } from '../../src/render/city3d/display';
import { CITY3D_MATERIALS } from '../../src/render/city3d/materials';
import { silhouetteBuilding } from '../../src/render/city3d/silhouette';
import { eachBuildingTriangle, type BuildingTriangle } from '../../src/render/urbanBuildingGeometry';
import { buildingBox } from '../../src/render/world/buildingsBlocks';
import { buildingBatches } from '../../src/render/world/buildingsMesh';
import { level, part } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import { projectCity } from '../../src/v2/atelier/projection';
import { atelierModel } from '../../src/v2/atelier/scene';
import type { Design, InteriorPlan } from '../../src/v2/atelier/types';
import { standaloneFarmstead } from '../../src/v2/standaloneBuildings';

const outline = rectangle({ x: -7, y: -5 }, { x: 7, y: 5 });
function dwelling(): Design {
  const make = () => level([part(structuredClone(outline))], 3.2);
  return { version: 1, role: 'dwelling', name: 'Maison', culture: 'european-organic', seed: 631, levels: [make(), make()], condition: 'ruin' };
}
const plan: InteriorPlan = {
  recipe: 'house',
  storeys: [{ rooms: [{ kind: 'hall', outline: outline.outer, body: 0, area: 140 }], furniture: [{ kind: 'bed', outline: rectangle({ x: -1, y: -1 }, { x: 1, y: 1 }).outer }], doors: [], windows: [], hearths: [], stairs: [] }],
  attic: false,
  fallback: 0,
  faults: [],
};

function sources(d: Design) {
  return city3dFarmSources([standaloneFarmstead(projectCity(d, { x: 0, y: 0 }))], undefined, undefined);
}

describe('Broken buildings', () => {
  it('keeps roofless wall runs in Low, Extra and Ultra, including the box pass', () => {
    const [building] = city3dFarmBuildings(sources(dwelling()), {});
    expect(buildingBox(building, true)).toBe(building);
    expect(buildingBox(building, false)).toBe(building);
    function triangles(roof: 'minimal' | 'flat' | 'v2' | 'crafted', ultra: boolean) {
      const faces: BuildingTriangle[] = [];
      const low = roof === 'minimal';
      buildingBatches([low ? buildingBox(building, true) : building], [0, 0], { ultra, appearance: { roof, style: 'cartographic', diagnostic: 'none' }, snowAltitudes: new Map(), materials: CITY3D_MATERIALS, onFace: f => faces.push(f) }, low);
      expect(faces.every(f => f.surface === 'wall' && f.material?.startsWith('city3d:wall:'))).toBe(true);
      expect(faces.every(f => f.points.flat().every(Number.isFinite))).toBe(true);
      expect(faces.some(f => f.points.some(p => p[2] > 4))).toBe(true);
      expect(faces.some(f => f.normal[2] > 0.5)).toBe(true);
      expect(faces.some(f => f.normal[0] > 0.95)).toBe(true);
      expect(faces.some(f => f.normal[0] < -0.95)).toBe(true);
      return faces;
    }
    const low = triangles('minimal', true),
      extra = triangles('crafted', false),
      ultra = triangles('crafted', true);
    const medium = triangles('flat', false);
    expect(low.length).toBeLessThan(medium.length);
    expect(medium.length).toBe(triangles('v2', false).length);
    expect(medium.length).toBeLessThan(extra.length);
    expect(extra.length).toBeLessThan(ultra.length);
    expect(ultra.length).toBeLessThan(4000);
    expect(triangles('minimal', false)).toEqual(low);
  });

  it('leaves the original plan intact and the furniture, clean floors and roofs out of every cut', () => {
    const d = dwelling(),
      before = JSON.stringify({ d, plan });
    const empty = { ...plan, storeys: [] };
    for (const cut of [-1, 0, 1]) {
      const m = atelierModel(d, plan, cut, undefined, [], true, true);
      expect(m.data.every(Number.isFinite)).toBe(true);
      expect(m.data.every((v, i) => i % 12 !== 11 || v <= 0 || v === 17)).toBe(true);
      const atelierEmpty = atelierModel(d, empty, cut, undefined, [], true, true).data;
      expect(atelierEmpty.length).toBe(m.data.length);
      expect(m.data.every((v, i) => atelierEmpty[i] === v)).toBe(true);
      if (cut === 0) expect(m.bounds![1]).toBeLessThanOrEqual(1.06);
    }
    expect(JSON.stringify({ d, plan })).toBe(before);
  });

  it('retains the standing frontage next to native stubs, with no cap across their gaps', () => {
    const [source] = sources(dwelling());
    const a = rectangle({ x: 0, y: 0 }, { x: 3, y: 0.6 }),
      b = rectangle({ x: 5, y: 0 }, { x: 8, y: 0.6 });
    const footprint = [a, b, rectangle({ x: 0, y: 4 }, { x: 8, y: 10 })];
    const massing = ['ruin', 'ruin', 'tile'].map(cover => ({ floors: 1, cover, roof: 'flat', wall: 'brick', ridges: [], eave_m: 3, rise_m: 0 }));
    const partial = { ...source, footprint, roof_footprint: footprint.slice(-1), historicalCondition: 'partial-ruin' as const, programme: { role: 'dwelling.ruin', massing } };
    const building = silhouetteBuilding(partial);
    for (const overview of [true, false]) {
      const faces: BuildingTriangle[] = [];
      eachBuildingTriangle(building, t => faces.push(t), overview);
      // The roof mesh also carries the intact facade's projecting lit windows.
      const cover = faces.filter(t => t.surface === 'roof' && !t.material?.startsWith('city3d:wall:lit@'));
      expect(cover.length).toBeGreaterThan(0);
      expect(cover.every(t => t.points.every(p => p[1] >= 4))).toBe(true);
      expect(faces.filter(t => t.points[0][1] < 1 && t.points[0][2] > 1).every(t => t.points.every(p => p[0] <= 3 || p[0] >= 5))).toBe(true);
    }
  });
});

describe('Material and condition across detail levels', () => {
  it.each(['wood', 'timber'])('keeps the original %s finish on both sides and uses wood debris', wall => {
    const d = dwelling();
    d.culture = 'barbarian-norse';
    d.levels.forEach(l => (l.wallMaterial = wall));
    const [intact] = city3dFarmBuildings(sources({ ...d, condition: 'maintained' }), {});
    const [ruined] = city3dFarmBuildings(sources(d), {});
    if (!('volumes' in intact) || !intact.volumes) throw Error('No intact volume');
    const original = intact.volumes[0].materials.coating;
    expect(original).toContain('city3d:wall:' + wall + '@');
    for (const [roof, ultra] of [
      ['minimal', false],
      ['flat', false],
      ['v2', false],
      ['crafted', false],
      ['crafted', true],
    ] as const) {
      const faces: BuildingTriangle[] = [];
      const layers = new Set<number>();
      buildingBatches(
        [ruined],
        [0, 0],
        {
          ultra,
          appearance: { roof, style: 'cartographic', diagnostic: 'none' },
          snowAltitudes: new Map(),
          materials: CITY3D_MATERIALS,
          onFace(f, _c, _cls, layer) {
            faces.push(f);
            if (f.material === original) layers.add(1 + ((layer - 1) % HOUSE_TILE_LAYERS));
          },
        },
        roof === 'minimal',
      );
      expect(faces.every(f => /^city3d:wall:(wood|timber)@/.test(f.material ?? ''))).toBe(true);
      const vertical = faces.filter(f => f.material === original && Math.abs(f.normal[1]) > 0.99);
      expect(vertical.some(f => f.normal[1] > 0)).toBe(true);
      expect(vertical.some(f => f.normal[1] < 0)).toBe(true);
      if (roof === 'crafted') expect(layers.has(houseSurfaceLayer('wall', d.culture, wall))).toBe(true);
    }
  });

  it('keeps a wooden wall even when no edge can yield a separate stub', () => {
    const [source] = sources(dwelling());
    const footprint = [rectangle({ x: 0, y: 0 }, { x: 0.48, y: 0.48 })];
    const massing = [{ floors: 1, cover: 'tile', roof: 'flat' as const, wall: 'wood', tint: '#987654', ridges: [], eave_m: 3, rise_m: 0 }];
    const result = townRuin({ ...source, footprint, programme: { role: 'dwelling', massing } }, undefined, 'ruined');
    expect(result.programme?.massing).toMatchObject([{ cover: 'ruin', wall: 'wood', tint: '#987654' }]);
  });

  it('only breaches the rear of one wing and retains the original editable wings', () => {
    const d = dwelling();
    d.condition = 'neglected';
    d.levels[0].parts.push(part(rectangle({ x: 10, y: 2 }, { x: 13, y: 5 })));
    const copy = structuredClone(d);
    const placed = projectCity(d, { x: 0, y: 0 });
    const remains = standaloneFarmstead(placed).parts!;
    expect(placed.rings).toHaveLength(2);
    expect(remains.some(p => p.roof === 'none')).toBe(true);
    expect(remains.filter(p => p.roof !== 'none').length).toBeGreaterThanOrEqual(2);
    expect(standaloneFarmstead(placed).parts).toEqual(remains);
    expect(d).toEqual(copy);
    const faces: BuildingTriangle[] = [];
    const mapped = city3dFarmBuildings(sources(d), {});
    const broken = mapped.filter(b => b.historicalCondition === 'ruined');
    expect(broken.length).toBeGreaterThan(0);
    for (const b of mapped) eachBuildingTriangle(b, f => faces.push(f), false, undefined, 0, false, true);
    expect(faces.some(f => f.surface === 'roof')).toBe(true);
    for (const b of broken) {
      const debris: BuildingTriangle[] = [];
      eachBuildingTriangle(b, f => debris.push(f), false, undefined, 0, false, true);
      expect(debris.length).toBeGreaterThan(0);
      expect(debris.every(f => f.surface === 'wall')).toBe(true);
    }
  });

  it('uses the game box, grain, and texture modes in the workshop', () => {
    const d = { ...dwelling(), condition: 'maintained' as const };
    const models = (['minimal', 'flat', 'v2', 'crafted'] as const).map(q => atelierModel(d, plan, -1, undefined, [], true, false, q));
    const count = (index: number, pattern: number) => models[index].data.filter((value, i) => i % 12 === 11 && value === pattern).length;
    expect(models[0].count).toBeLessThan(models[1].count);
    expect(count(0, 18)).toBe(0);
    expect(count(1, 18)).toBeGreaterThan(0);
    expect(count(2, 18)).toBeGreaterThan(count(1, 18));
    expect(models[3].data.some((value, i) => i % 12 === 11 && value < 0)).toBe(true);
  });

  it('mixes occupied and collapsed necropolis buildings, protecting housing and other cultures', () => {
    const sites = Array.from({ length: 64 }, (_, i) => ({
      id: 'house-' + i,
      parcel_id: 'p' + i,
      offset: i,
      function: 'domestic' as const,
      culture: { culture: 'necropolis', pack: '', mode: 'historical_inspired' as const, borrowing: null },
      programme: { role: 'dwelling.house', households: i % 2, massing: [{ wall: 'stone', cover: 'tile', roof: 'hip', eave_m: 5, rise_m: 2, floors: 2, ridges: [] }] },
      surface: [outline],
      preview: true,
      ground_z_m: 0,
      entrance: { x: 0, y: -5 },
      access_id: '',
    }));
    const scene = siteVisualScene(sites);
    expect(scene.buildings.some(b => b.historicalCondition === 'ruined')).toBe(true);
    expect(scene.buildings.some(b => b.footprint.length > 1 && b.domestic_units === 1)).toBe(true);
    expect(scene.buildings.some(b => b.footprint.length === 1)).toBe(true);
    expect(scene.buildings.map(b => b.domestic_units)).toEqual(sites.map(s => s.programme.households));
    expect(scene.buildings).toEqual(siteVisualScene(structuredClone(sites)).buildings);
    expect(siteVisualScene(sites.map(s => ({ ...s, culture: { ...s.culture, culture: 'european-organic' } }))).buildings.every(b => b.footprint.length === 1)).toBe(true);
    expect(necropolisCondition('necropolis', 'funerary.mausoleum.ruin', '1')).toBe('ruin');
  });
});
