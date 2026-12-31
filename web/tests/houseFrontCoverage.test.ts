import { describe, expect, it } from 'vitest';
import catalogue from '../../rust/crates/core/src/urban/catalogue.json';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { baseVolume } from '../src/render/city3d/volume';
import { facadeDoor, facadeQuad } from '../src/render/city3d/features';
import { OPENING, LIT_WINDOW } from '../src/render/city3d/materials';
import { RoofBuilder } from '../src/render/city3d/roofGeometry';
import { cultureHouseFronts, detailedHouseFront } from '../src/render/houseFronts';
import { buildHouseFront } from '../src/render/houseFrontKit';
import { eachBuildingTriangle } from '../src/render/urbanBuildingGeometry';
const prior =
  'indian-temple dravidian-temple rajput-fort south-asian-metropolis european-organic bastide hanseatic flemish-cloth-town industrial-victorian haussmannian garden-city rynek-town wizard-city gnomish american-grid global-high-rise modernist-functionalist gulf-contemporary chinese-megacity korean-high-rise japanese-contemporary corporate-arcology futuristic-space-colony cyberpunk solarpunk dystopian-brutalism'.split(
    ' ',
  );
const footprint = [
  {
    outer: [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 6 },
      { x: 0, y: 6 },
    ],
    holes: [],
  },
];
const material = { coating: 'city3d:wall:plaster', cladding: 'city3d:cover:tile', base: 'stone', frame: 'wood', roof_frame: 'wood', infill: 'plaster' };
const volume = baseVolume('house', footprint, 0, 3, 1, material, new RoofBuilder().mesh(), 'RF-GABLE', { footprint, z_min_m: 0, z_max_m: 0 });
const house = (culture: string) => ({ id: 'front-test', function: 'domestic', culture: { culture }, ground_z_m: 0, entrance: { x: 4, y: 0 }, footprint, roof_footprint: footprint, volumes: [volume], structural_features: [], courtyards: [] }) as unknown as PlacedBuilding;
describe('regional dwelling frontages', () => {
  it('assigns a volumetric design to all remaining catalogue cultures', () => {
    const remaining = Object.keys(catalogue.cultures).filter(c => !prior.includes(c));
    expect(remaining).toHaveLength(89);
    for (const id of remaining) {
      const draw = cultureHouseFronts[id];
      expect(draw, id).toBeTypeOf('function');
      const mesh = buildHouseFront({ x: 0, y: 0, z: 0, nx: 0, ny: 1 }, { width: 4.5, depth: 1.7, height: 3.2, seed: 57, floor: 0, wall: material.coating, cover: material.cladding }, draw);
      expect(mesh.faces.length, id).toBeGreaterThan(4);
      expect(Math.max(...mesh.vertices.map(p => p.y)), id).toBeGreaterThan(0.23);
      expect(
        mesh.vertices.every(p => Number.isFinite(p.x + p.y + p.z)),
        id,
      ).toBe(true);
      expect(
        mesh.faces.reduce((n, f) => n + f.vertices.length - 2, 0),
        id,
      ).toBeLessThan(440);
    }
  });
  it('uses the building identifier to choose reproducible porch construction on a street', () => {
    for (const culture of ['byzantine-greek', 'sahel', 'stilt-town', 'swahili-stone-town', 'wizard-city']) {
      const b = house(culture);
      const topology = new Set<string>();
      for (let lot = 0; lot < 36 && topology.size < 3; lot++) {
        const id = 'lot/428/' + lot;
        const front = detailedHouseFront({ ...b, id });
        expect(front, culture).toBeTruthy();
        const faces = front!.mesh.faces.map(f => f.vertices.length).join(',');
        if (lot === 0) expect(detailedHouseFront({ ...b, id })?.mesh).toEqual(front!.mesh);
        topology.add(faces);
      }
      expect(topology.size, culture).toBeGreaterThanOrEqual(3);
    }
  });
  it('fits an actual clear frontage once and avoids a neighbouring wing and a courtyard', () => {
    const b = house('roman-core'),
      a = detailedHouseFront(b);
    expect(a?.frame.ny).toBe(-1);
    expect(detailedHouseFront(b)).toBe(a);
    const surrounding = [
      {
        outer: [
          { x: -5, y: -5 },
          { x: 13, y: -5 },
          { x: 13, y: 11 },
          { x: -5, y: 11 },
        ],
        holes: [],
      },
    ];
    expect(detailedHouseFront({ ...b, courtyards: surrounding })).toBeNull();
    expect(detailedHouseFront({ ...b, volumes: [volume, { ...volume, role: 'minor', footprint: surrounding }] })).toBeNull();
    const reach = (crafted: boolean, overview: boolean) => {
      let edge = 0;
      eachBuildingTriangle(
        b,
        t => {
          for (const p of t.points) edge = Math.min(edge, p[1]);
        },
        overview,
        undefined,
        0,
        false,
        crafted,
      );
      return edge;
    };
    expect(reach(false, false)).toBe(0);
    expect(reach(true, true)).toBe(0);
    expect(reach(true, false)).toBeLessThan(-0.25);
  });
  it('keeps corner entrances, raised thresholds and adjacent windows in their measured facade coordinates', () => {
    for (const culture of ['byzantine-greek', 'venetian-lagoon', 'sahel', 'stilt-town', 'swahili-stone-town']) {
      for (const angle of [0, 0.61, 2.1]) {
        const at = (s: number, d: number) => ({ x: 43 + Math.cos(angle) * s - Math.sin(angle) * d, y: -17 + Math.sin(angle) * s + Math.cos(angle) * d });
        const ring = [at(0, 0), at(9, 0), at(9, 5), at(0, 5)];
        const shape = [{ outer: ring, holes: [] }],
          mesh = new RoofBuilder(),
          bottom = 3.7;
        facadeDoor(mesh, ring[0], ring[1], 1, 0.4, 1.5, bottom, bottom + 2.16, 0.04, LIT_WINDOW);
        facadeQuad(mesh, ring[0], ring[1], 1, 2.3, 3.2, bottom + 0.95, bottom + 2.1, 0.04, OPENING);
        const v = { ...volume, footprint: shape, z_m: 3, wall_height_m: 4, levels: [{ index: 0, footprint: shape, z_m: 3, height_m: 4 }], roof_mesh: mesh.mesh(), stiltHeight_m: 3 };
        const b = { ...house(culture), footprint: shape, volumes: [v], entrance: at(1, -3) };
        const frame = detailedHouseFront(b)?.frame;
        expect(frame, culture).toBeDefined();
        expect(frame!.x).toBeCloseTo(at(0.95, 0).x, 7);
        expect(frame!.y).toBeCloseTo(at(0.95, 0).y, 7);
        expect(frame!.z).toBeCloseTo(bottom);
        expect(frame!.doorWidth).toBeCloseTo(1.1);
        expect(frame!.doorHeight).toBeCloseTo(2.16);
        expect(frame!.width).toBeLessThanOrEqual(1.91);
        expect(frame!.windows).toHaveLength(1);
        expect(frame!.windows![0].x).toBeCloseTo(-1.8);
        expect(frame!.windows![0].bottom).toBeCloseTo(0.95);
      }
    }
  });
  it('fits a Chinese gallery, Newar window projection and Javanese veranda to the same measured openings', () => {
    const [a, b] = footprint[0].outer,
      source = new RoofBuilder(),
      openings = [[3.45, 4.55, 0, 2.1]];
    facadeDoor(source, a, b, 1, 3.45, 4.55, 0, 2.1, 0.04, LIT_WINDOW);
    for (const x of [1.85, 5.15])
      for (const [bottom, top] of [
        [0.95, 2.05],
        [3.8, 5.16],
      ]) {
        facadeQuad(source, a, b, 1, x, x + 1, bottom, top, 0.04, OPENING);
        openings.push([x, x + 1, bottom, top]);
      }
    const v = { ...volume, wall_height_m: 6.5, roof_mesh: source.mesh() },
      unchanged = JSON.stringify(v.roof_mesh);
    const fitted = (culture: string) => {
      const { frame, mesh } = detailedHouseFront({ ...house(culture), volumes: [v] })!;
      expect(frame.windows).toHaveLength(4);
      expect(mesh.faces.reduce((sum, f) => sum + f.vertices.length - 2, 0)).toBeLessThan(440);
      // Even in a straight-on view no ornament projects across the glazing or the doorway.
      const blocked = mesh.faces.some(face => {
        const xs = face.vertices.map(i => mesh.vertices[i].x),
          zs = face.vertices.map(i => mesh.vertices[i].z);
        return openings.some(([l, r, low, high]) => Math.max(...xs) > l && Math.min(...xs) < r && Math.max(...zs) > low && Math.min(...zs) < high);
      });
      expect(blocked, culture).toBe(false);
      return mesh.vertices;
    };
    const gallery = fitted('chinese'),
      bay = fitted('newar'),
      veranda = fitted('javanese-courts');
    expect(Math.max(...gallery.map(p => p.z))).toBeGreaterThan(5.5);
    expect(Math.min(...gallery.map(p => p.z))).toBe(0);
    expect(Math.min(...bay.map(p => p.z))).toBeGreaterThan(2.9);
    expect(Math.min(...bay.map(p => p.y))).toBeCloseTo(-0.88);
    expect(Math.max(...veranda.map(p => p.z))).toBeLessThan(3.2);
    expect(Math.min(...veranda.map(p => p.y))).toBeCloseTo(-2.05);
    expect(JSON.stringify(v.roof_mesh)).toBe(unchanged);
  });
  it('leaves the neighbouring doorway open on a short frontage', () => {
    const [a, b] = footprint[0].outer,
      source = new RoofBuilder();
    for (const x of [3.45, 5.25]) facadeDoor(source, a, b, 1, x, x + 1.1, 0, 2.1, 0.04, LIT_WINDOW);
    const front = detailedHouseFront({ ...house('javanese-courts'), volumes: [{ ...volume, roof_mesh: source.mesh() }] })!;
    expect(front.frame.x).toBeCloseTo(4);
    expect(Math.max(...front.mesh.vertices.map(v => v.x))).toBeLessThan(5.25);
  });
  it('keeps native low-eaved snow and hide shelters eligible for their fitted entrance', () => {
    for (const culture of ['inuit-camp', 'native-plains']) {
      const b = house(culture);
      b.volumes = [{ ...volume, wall_height_m: 0.15, roof_height_m: 2.9 }];
      expect(detailedHouseFront(b)?.frame.height, culture).toBeGreaterThan(1.5);
    }
  });
});
