import { fungalLowBuilding, fungalRoofMesh } from '../src/render/craftedRoofMesh';
import { describe, expect, it } from 'vitest';
import { silhouetteBuilding } from '../src/render/city3d/silhouette';
import { surfaceArea } from '../src/render/city3d/roofGeometry';
import { buildingRoof, pieceTop, pieceVolumes, type MassingPiece, type VolumeDetail } from '../src/render/cityMassing';
import { eachBuildingTriangle } from '../src/render/urbanBuildingGeometry';
import { buildCityBuildings } from '../src/render/cityCanvas';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import type { Surface } from '../../rust/bridge/housesContract';
import { buildingBatches, BUILDING_STRIDE, craftedLayer } from '../src/render/world/buildingsMesh';
import { houseSurfaceLayer } from '../src/render/houseSurfaceTexture';
import { houseSurfaceMapper } from '../src/render/houseSurfaceUv';

const rect = (w = 12, d = 8): Surface => [
  {
    outer: [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: d },
      { x: 0, y: d },
    ],
    holes: [],
  },
];
const circle = (): Surface => [{ outer: Array.from({ length: 16 }, (_, k) => ({ x: 6 + 5 * Math.cos((k * Math.PI) / 8), y: 6 + 5 * Math.sin((k * Math.PI) / 8) })), holes: [] }];
function house(culture: string, footprint: Surface, detail: VolumeDetail, roof: MassingPiece['roof'] = 'dome', eave = 10): PlacedBuilding {
  const massing: MassingPiece[] = footprint.map(shape => ({
    floors: 2,
    eave_m: eave,
    rise_m: roof === 'flat' ? 0 : 4,
    roof,
    ridges: [],
    cover: 'turf',
    wall: 'wood',
    volumes: [{ ...detail, ring: shape.outer.map(p => [p.x, p.y]), floors: 2, eave_m: eave, rise_m: roof === 'flat' ? 0 : 4, roof, ridges: [], cover: culture === 'mongol-ordu' ? 'felt' : 'turf', wall: 'wood' }],
  }));
  return {
    id: culture,
    parcel_id: culture,
    function: 'domestic',
    culture: { culture, pack: '', mode: 'inspired', borrowing: null },
    recipe_id: 'silhouette',
    variant_id: '',
    ground_z_m: 0,
    footprint,
    roof_footprint: footprint,
    volumes: [],
    structural_features: [],
    transform: { origin: { x: 6, y: 6 }, orientation_deg: 0 },
    programme: { role: 'dwelling.house', massing },
  } as unknown as PlacedBuilding;
}

describe('culture house exteriors', () => {
  it.each([
    ['thatch', 2.75],
    ['turf', 2.4],
  ] as const)('clads the ends with boards and keeps %s on its two slopes', (cover, rise) => {
    const source = house('barbarian', rect(7.18, 8.66), {}, 'gable', 2.2);
    const piece = (source as unknown as { programme: { massing: MassingPiece[] } }).programme.massing[0];
    for (const v of [piece, piece.volumes![0]]) {
      v.ridges = [[3.59, 0.05, 3.59, 8.61]];
      v.rise_m = rise;
      v.cover = cover;
    }
    const b = silhouetteBuilding(source);
    let ends = 0,
      pans = 0;
    eachBuildingTriangle(b, face => {
      if (!face.points.some(p => p[2] > 2.1 + rise) || !face.points.some(p => p[2] < 2.25)) return;
      if (Math.abs(face.normal[2]) < 0.1) {
        expect(face.material).toMatch(/^city3d:wall:wood/);
        ends++;
      } else {
        expect(face.material).toContain('city3d:cover:' + cover);
        pans++;
      }
    });
    expect(ends).toBeGreaterThanOrEqual(2);
    expect(pans).toBeGreaterThanOrEqual(2);
  });
  it('preserves the width of a porch wall pointing away from a roundhouse', () => {
    const b = silhouetteBuilding(house('barbarian-celtic', circle(), {}, 'cone', 3));
    const project = houseSurfaceMapper(b)(
      {
        points: [
          [6, 11, 0],
          [6, 13, 0],
          [6, 13, 2],
        ],
        surface: 'wall',
        materials: b.volumes[0].materials,
        normal: [1, 0, 0],
      },
      'city3d:wall:wood',
      false,
    );
    expect(Math.abs(project([6, 13, 0])[0] - project([6, 11, 0])[0])).toBeCloseTo(2);
  });
  it('keeps vertical post grain on a log cabin porch', () => {
    const b = silhouetteBuilding(house('barbarian-norse', rect(), {}, 'gable', 3));
    const layer = (w: number) =>
      craftedLayer(
        {
          points: [
            [0, 0, 0],
            [w, 0, 0],
            [w, 0, 2],
          ],
          surface: 'wall',
          materials: b.volumes[0].materials,
          normal: [0, -1, 0],
        },
        'city3d:wall:wood',
        'barbarian-norse',
        new Map(),
        'dwelling',
      );
    expect(layer(0.31)).toBe(houseSurfaceLayer('wall', 'barbarian-norse', 'joinery'));
    expect(layer(5)).not.toBe(layer(0.31));
  });
  it('keeps straw aligned on a rectangular cone even with a rounded-off summit', () => {
    const b = silhouetteBuilding(house('ethiopian-highland', rect(), {}, 'cone', 3));
    const project = houseSurfaceMapper(b)(
      {
        points: [
          [0, 8, 3],
          [12, 8, 3],
          [6, 3.996, 7],
        ],
        surface: 'roof',
        materials: b.volumes[0].materials,
        normal: [0, Math.SQRT1_2, Math.SQRT1_2],
      },
      'city3d:cover:thatch',
      false,
    );
    expect(project([6, 3.996, 7])[0]).toBeCloseTo(project([6, 8, 3])[0]);
    expect(Math.abs(project([0, 8, 3])[0] - project([12, 8, 3])[0])).toBeCloseTo(12);
  });
  it('projects a barrel gable independently from the skin of its arch', () => {
    const b = silhouetteBuilding(house('native-iroquoian', rect(), {}, 'barrel', 3));
    const project = houseSurfaceMapper(b)(
      {
        points: [
          [12, 0, 3],
          [12, 8, 3],
          [12, 4, 7],
        ],
        surface: 'roof',
        materials: b.volumes[0].materials,
        normal: [1, 0, 0],
      },
      'city3d:cover:bark',
      false,
    );
    expect(Math.abs(project([12, 0, 3])[0] - project([12, 8, 3])[0])).toBeGreaterThan(7);
    expect(project([12, 4, 3])[1] - project([12, 4, 7])[1]).toBeCloseTo(4);
  });
  it('lays radial thatch courses at constant slant distance from the eaves', () => {
    const b = silhouetteBuilding(house('barbarian', circle(), {}, 'cone', 3));
    const mapper = houseSurfaceMapper(b);
    const materials = b.volumes[0].materials;
    const project = mapper(
      {
        points: [
          [11, 6, 3],
          [6, 11, 3],
          [6, 6, 7],
        ],
        surface: 'roof',
        materials,
        normal: [0.5, 0.5, 0.707],
      },
      'city3d:cover:thatch',
      false,
    );
    expect(project([11, 6, 3])[1]).toBeCloseTo(project([6, 11, 3])[1]);
    expect(project([6, 6, 7])[1]).toBeCloseTo(-Math.hypot(4, 5));
  });
  it('places capped flues on a seeded subset of large European roof pans', () => {
    const fitted: boolean[] = [];
    for (let seed = 0; seed < 16; seed++) {
      const source = house('european-organic', rect(), {}, 'hip', 5);
      source.id = 'cottage-' + seed;
      const b = silhouetteBuilding(source);
      let cap = false;
      eachBuildingTriangle(
        b,
        t => {
          if (t.material?.startsWith('city3d:detail:chimney-cap@')) cap = true;
        },
        false,
        undefined,
        0,
        false,
        true,
      );
      fitted.push(cap);
    }
    expect(fitted).toContain(true);
    expect(fitted).toContain(false);
  });
  it('connects the raised tidal threshold to the ground with a boarding ladder', () => {
    const b = silhouetteBuilding(house('merfolk-tidal', rect(), { stilts_m: 2.8 }, 'dome', 6));
    let low = Infinity,
      high = -Infinity;
    eachBuildingTriangle(
      b,
      t => {
        if (!t.material?.startsWith('city3d:detail:tidal-ladder@')) return;
        for (const [, , z] of t.points) {
          low = Math.min(low, z);
          high = Math.max(high, z);
        }
      },
      false,
      undefined,
      0,
      false,
      true,
    );
    expect(low).toBeLessThan(0.3);
    expect(high).toBeGreaterThan(b.volumes[0].z_m);
  });
  it.each([
    ['tibetan-monastery', 'flat', 'battered', 'frieze'],
    ['wizard-city', 'cone', 'tower', 'bronze'],
  ] as const)('adds fitted architectural details to %s only at close range in detailed mode', (culture, roof, form, material) => {
    const b = silhouetteBuilding(house(culture, form === 'tower' ? circle() : rect(), { form, parapet_m: 0.7 }, roof, 18));
    if (culture === 'wizard-city') Object.assign(b, { programme: { landmark: true } });
    const count = (crafted: boolean, overview: boolean) => {
      let total = 0;
      eachBuildingTriangle(
        b,
        face => {
          if (!face.material?.startsWith('city3d:detail:' + material + '@')) return;
          expect(Math.hypot(...face.normal)).toBeCloseTo(1);
          expect(face.points.flat().every(Number.isFinite)).toBe(true);
          total++;
        },
        overview,
        undefined,
        0,
        false,
        crafted,
      );
      return total;
    };
    expect(count(true, false)).toBeGreaterThan(0);
    expect(count(false, false)).toBe(0);
    expect(count(true, true)).toBe(0);
  });
  it.each([
    ['elven', 'tree', 0.22],
    ['myconid-colony', 'mushroom', 0.3],
  ] as const)('%s separates the narrow body from its broad crown', (culture, form, scale) => {
    const source = house(culture, circle(), { form }),
      b = silhouetteBuilding(source),
      v = b.volumes[0];
    const share = surfaceArea(v.levels[0].footprint) / surfaceArea(v.footprint);
    if (form === 'tree') {
      expect(share).toBeGreaterThanOrEqual(0.15 ** 2);
      expect(share).toBeLessThanOrEqual(0.3 ** 2);
    } else expect(share).toBeCloseTo(scale ** 2);
    const crown = form === 'mushroom' ? fungalRoofMesh(v, culture, 'standard')! : v.roof_mesh;
    expect(crown.faces.some(f => f.normal[2] > 0.1)).toBe(true);
    expect(crown.faces.every(f => /@[0-9a-f]{6}$/.test(f.material))).toBe(true);
  });

  it.each(['mongol-ordu', 'tibetan-monastery'])('%s produces finite nonempty roof and wall geometry', culture => {
    const b = silhouetteBuilding(house(culture, culture === 'mongol-ordu' ? circle() : rect(), { form: culture === 'mongol-ordu' ? 'yurt' : 'battered' }, culture === 'mongol-ordu' ? 'tent' : 'flat', culture === 'mongol-ordu' ? 1.6 : 9));
    let triangles = 0;
    eachBuildingTriangle(b, t => {
      triangles++;
      expect(t.points.flat().every(Number.isFinite)).toBe(true);
    });
    expect(triangles).toBeGreaterThan(20);
    if (culture === 'tibetan-monastery') expect(b.volumes[0].envelope).toBe('open');
  });

  it('unwraps a ger around one circumference and across one continuous felt roof', () => {
    const b = silhouetteBuilding(house('mongol-ordu', circle(), { form: 'yurt' }, 'tent', 1.6));
    const mapper = houseSurfaceMapper(b);
    const joins = new Map<string, [number, number]>();
    const counts = { wall: 0, roof: 0 };
    eachBuildingTriangle(b, face => {
      const material = face.material ?? face.materials.coating;
      const roof = material.startsWith('city3d:cover:felt') && face.normal[2] > 0.25;
      const wall = face.surface === 'wall' && !face.material && Math.abs(face.normal[2]) < 0.01;
      if (!wall && !roof) return;
      const project = mapper(face, material, false);
      const chart = roof ? 'roof' : 'wall';
      for (const p of face.points) {
        const uv = project(p),
          key = chart + '/' + p.join(',');
        const shared = joins.get(key);
        if (shared) {
          const delta = (uv[0] - shared[0]) / 3;
          expect(delta).toBeCloseTo(wall ? Math.round(delta) : 0, 6);
          expect(uv[1]).toBeCloseTo(shared[1], 6);
          counts[chart]++;
        } else joins.set(key, uv);
      }
    });
    expect(counts.wall).toBeGreaterThan(15);
    expect(counts.roof).toBeGreaterThan(15);
  });

  it('uses the fungal model for mushroom volumes in mixed cultures without changing their ordinary domes', () => {
    const culture = 'biopunk-organic-city';
    const fungal = silhouetteBuilding(house(culture, circle(), { form: 'mushroom' }));
    const plain = silhouetteBuilding(house(culture, circle(), {}, 'dome'));
    expect(fungalLowBuilding(fungal)).toBeDefined();
    expect(fungalLowBuilding(plain)).toBeUndefined();
    expect(fungalRoofMesh(plain.volumes[0], culture, 'extra')).toBeUndefined();
  });

  it('builds fungal shelves at every detail without generating an obsolete cap', () => {
    const b = silhouetteBuilding(house('myconid-colony', circle(), { form: 'mushroom' }));
    const colors = new Set(b.volumes[0].roof_mesh.faces.flatMap(f => f.material.match(/@[a-f0-9]{6}@([a-f0-9]{6})$/)?.slice(1) ?? []));
    expect(colors.size).toBe(0);
    for (const detail of ['low', 'overview', 'standard', 'extra'] as const) {
      const mesh = fungalRoofMesh(b.volumes[0], 'myconid-colony', detail);
      expect(mesh?.faces.some(f => f.material.startsWith('city3d:cover:cuticle@'))).toBe(true);
    }
    const meshes = buildingBatches([b], [0, 0], { appearance: { style: 'cartographic', diagnostic: 'none', roof: 'crafted' }, materials: [], snowAltitudes: new Map() }, false);
    const textured = new Set<string>();
    for (const { data } of meshes) {
      for (let i = 0; i < data.length; i += BUILDING_STRIDE) {
        if (Math.round((Math.hypot(data[i + 3], data[i + 4], data[i + 5]) - 1) * 32) < 1024) continue;
        const color = data[i + 8].toString(16).padStart(6, '0');
        textured.add(color);
      }
    }
    expect([...textured].some(c => ['c6b99e', 'bdaa87'].includes(c))).toBe(true);
  });

  it('keeps a barrel entirely inside its plan and closes both ends', () => {
    const footprint = rect(40, 6.5),
      massing: MassingPiece[] = [{ floors: 1, eave_m: 1.5, rise_m: 2.6, roof: 'barrel', ridges: [[0.05, 3.25, 39.95, 3.25]], cover: 'bark', wall: 'wood' }];
    const faces = buildingRoof(footprint, massing),
      pans = faces.filter(f => f.normal[2] > 0.08);
    expect(pans.reduce((a, f) => a + surfaceArea([{ outer: f.points, holes: [] }]), 0)).toBeCloseTo(260);
    for (const p of faces.flatMap(f => f.points)) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(40);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(6.5);
    }
    expect(faces.filter(f => Math.abs(f.normal[2]) < 0.01)).toHaveLength(16);
  });

  it('raises multi-storey tidal homes and draws the same deck and post heads in plan', () => {
    const source = house('merfolk-tidal', rect(), { stilts_m: 2.8 }, 'dome', 6),
      b = silhouetteBuilding(source),
      v = b.volumes[0];
    expect(v.z_m).toBe(2.8);
    expect(v.foundation.z_max_m).toBe(v.foundation.z_min_m);
    expect(v.roof_mesh.vertices.some(p => p.z === 0)).toBe(true);
    expect(pieceTop((source as unknown as { programme: { massing: MassingPiece[] } }).programme.massing[0])).toBeCloseTo(12.8);
    const plan = buildCityBuildings({ buildings: [source] });
    expect(plan.items[0].surface).toHaveLength(5);
    expect(surfaceArea([plan.items[0].surface[0]])).toBeGreaterThan(96);
  });

  it('retains a mage tower form with a slender cone and varied physical height', () => {
    const source = house('wizard-city', circle(), { form: 'tower' }, 'cone', 31),
      b = silhouetteBuilding(source);
    expect(b.volumes[0].wall_height_m).toBe(31);
    const m = (source as unknown as { programme: { massing: MassingPiece[] } }).programme.massing[0];
    expect(pieceVolumes(source.footprint[0], m)[0].detail?.form).toBe('tower');
    expect(Math.max(...b.volumes[0].roof_mesh.vertices.map(p => p.z))).toBe(35);
  });

  it('places giant doors outside the wall and scales their opening with the storey', () => {
    const b = silhouetteBuilding(house('giant-hold', rect(30, 20), { body_scale: 3.5 }, 'flat', 17.5)),
      mesh = b.volumes[0].roof_mesh;
    const doors = mesh.faces.filter(f => 'entrance' in f && f.entrance === true).map(f => f.vertices.map(i => mesh.vertices[i]));
    expect(doors.length).toBeGreaterThan(0);
    expect(doors[0].every(p => p.y < 0 || p.y > 20 || p.x < 0 || p.x > 30)).toBe(true);
    expect(Math.max(...doors[0].map(p => p.z))).toBeCloseTo(7.35);
    const drawings = new Map<number, Set<number>>();
    for (const { data } of buildingBatches([b], [0, 0], { appearance: { style: 'cartographic', diagnostic: 'none', roof: 'crafted' }, materials: [], snowAltitudes: new Map() }, false)) {
      for (let i = 0; i < data.length; i += BUILDING_STRIDE) {
        const code = Math.round((Math.hypot(data[i + 3], data[i + 4], data[i + 5]) - 1) * 32);
        const layer = Math.floor(code / 1024);
        if (!drawings.has(layer)) drawings.set(layer, new Set());
        drawings.get(layer)!.add(code % 1024);
      }
    }
    // Closed, or standing open on a lit room (the glow class).
    expect([0, 32].some(code => drawings.get(houseSurfaceLayer('wall', 'giant-hold', 'door'))?.has(code))).toBe(true);
    expect(drawings.get(houseSurfaceLayer('wall', 'giant-hold', 'window'))).toContain(32);
  });
});
