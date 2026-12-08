import { beforeAll, describe, expect, it } from 'vitest';
import { clipCityGroundPacked, loadRenderGeometry } from '../../rust/bridge/renderGeometry';
import type { Layout, Partition, Shape, Street } from '../../rust/bridge/urban';
import { CityGround, cityGroundFor } from '../src/render/cityGround';
import { ringContains } from '../src/render/ringRows';
import { polygonContains } from '../src/gen/core/geom';
import { buildCityScene, buildCityBuildings, cityGroundSubjects } from '../src/render/cityCanvas';
import { cityGlPlanMesh } from '../src/render/city/gl/hostTools';
import { meshFeatureAt, buildStreetStrokes, META, STROKE_STRIDE } from '../src/render/cityGlBuild';
import { buildingColors, DEFAULT_LAYERS } from '../src/render/city/gl/styleTables';
import { streetInk } from '../src/render/city/look';
import { city3dBoardwalks } from '../src/render/city3dBoardwalks';
import { silhouetteBuilding } from '../src/render/city3d/silhouette';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';

const rect = (x: number, y: number, w: number, h = w): Shape => ({
  outer: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
  holes: [],
});
const raster = { n: 4, width: 40, water: Uint8Array.from({ length: 16 }, (_, i) => (i % 4 >= 2 ? 1 : 0)) };

// The ported geometry runs in the Rust WASM package (synchronous calls).
beforeAll(() => loadRenderGeometry());

describe('physical city ground', () => {
  it('retains dry land and exact cadastral picking but no wet ground in any mesh layer', () => {
    const shapes = [rect(0, 0, 10), rect(20, 0, 10), rect(10, 10, 20)],
      street: Street = {
        path: [
          { x: 10, y: 20 },
          { x: 35, y: 20 },
        ],
        widths: [6, 6],
        rank: 4,
        role: 'pier',
      };
    const layout = {
      key: 'shore',
      culture: 'arbitrary',
      center: { x: 20, y: 20 },
      quarters: [{ shape: rect(0, 0, 40), phase: 0, zone: 'core' }],
      streets: [street],
      blocks: shapes.map(shape => ({ shape, kind: 'block', quarter: 0, zone: 'core', axis: { x: 1, y: 0 } })),
      warnings: [],
    } as unknown as Layout;
    const partition = { key: 'shore', parcels: shapes.map((shape, i) => ({ id: `p${i}`, shape, block: i, use: i === 2 ? 'garden' : 'plot', axis: { x: 1, y: 0 }, rank: 1 })), warnings: [] } as unknown as Partition;
    const scene = buildCityScene([layout], [partition], raster),
      mesh = cityGlPlanMesh(scene);
    for (const layer of ['footprint', 'blocks', 'parcels']) {
      expect(meshFeatureAt(mesh, layer, { x: 5, y: 5 })).toBeDefined();
      expect(meshFeatureAt(mesh, layer, { x: 25, y: 5 })).toBeUndefined();
      expect(meshFeatureAt(mesh, layer, { x: 15, y: 15 })).toBeDefined();
      expect(meshFeatureAt(mesh, layer, { x: 25, y: 15 })).toBeUndefined();
    }
    expect(scene.parcels[1].shape).toBe(shapes[1]);
    expect(scene.parcels[1].ground).toEqual([]);
    expect(scene.streets[0].width).toBe(3);
    expect(street.widths[0]).toBe(6);
    const strokes = buildStreetStrokes(scene, mesh.origin),
      values = new Float32Array(strokes.data);
    expect(values[4]).toBe(3);
    expect(values[5]).toBeCloseTo(0.8, 6);
    expect(strokes.data.byteLength).toBeGreaterThanOrEqual(STROKE_STRIDE * 4);
  });
  it.each(['stilt-town', 'lizardfolk-swamp', 'merfolk-tidal'])('keeps the ground of %s empty even without a resolved water mask', culture => {
    const shape = rect(10, 10, 20);
    const layout = {
      key: 'lagoon',
      culture,
      center: { x: 20, y: 20 },
      quarters: [{ shape, phase: 0 }],
      blocks: [{ shape, kind: 'block', quarter: 0 }],
      streets: [
        {
          path: [
            { x: 10, y: 20 },
            { x: 30, y: 20 },
          ],
          widths: [2, 2],
          rank: 4,
          role: 'boardwalk',
        },
      ],
      warnings: [],
    } as unknown as Layout;
    const partition = { key: 'lagoon', parcels: [{ shape, id: 'raised-house', block: 0, use: 'plot' }] } as unknown as Partition;
    const scene = buildCityScene([layout], [partition]);
    expect(cityGroundSubjects([layout], [partition])).toEqual([]);
    expect(scene.footprint).toEqual([]);
    expect(scene.blocks[0].ground).toEqual([]);
    expect(scene.parcels[0].ground).toEqual([]);
    expect(scene.parcels[0].shape).toBe(shape);
    const mesh = cityGlPlanMesh(scene);
    expect(meshFeatureAt(mesh, 'blocks', { x: 20, y: 20 })).toBeUndefined();
    const strokes = buildStreetStrokes(scene, mesh.origin);
    expect(new Uint32Array(strokes.data)[8] & META.boardwalk).toBe(META.boardwalk);
  });
  it('keeps dry islands and rock while exposing lakes and rivers, including water holes', () => {
    const water = new Uint8Array(25).fill(2);
    water[12] = 0;
    water[0] = 4;
    water[1] = 3;
    const ground = new CityGround({ n: 5, width: 50, water }),
      shape = rect(0, 0, 50),
      clipped = ground.clip(shape);
    expect(clipped).toHaveLength(2);
    expect(ground.clip(shape)).toBe(clipped);
    expect(ground.waterAt({ x: 25, y: 25 })).toBe(false);
    expect(ground.waterAt({ x: 15, y: 5 })).toBe(true);
    expect(ground.land()).toHaveLength(2);
    const lake = new CityGround({ n: 3, width: 30, water: Uint8Array.from([0, 0, 0, 0, 2, 0, 0, 0, 0]) }).clip(rect(0, 0, 30));
    expect(lake).toHaveLength(1);
    expect(lake[0].holes).toHaveLength(1);
  });
  it('uses timber for piers even in parchment and keeps bridge paving distinct', () => {
    for (const palette of ['parchment', 'growth', 'atlas', 'terrain'] as const) expect(streetInk('pier', 2, palette).fill).toBe('#b49a6d');
    expect(streetInk('pier', 2, 'parchment').fill).not.toBe(streetInk('bridge', 2, 'parchment').fill);
  });
  it('keeps a thin vector canal visible even when the entire coarse raster is dry', () => {
    const ground = new CityGround({ n: 2, width: 40, water: new Uint8Array(4), geometry: { water: [[rect(19, 0, 2, 40).outer]] } });
    const dry = ground.clip(rect(0, 0, 40));
    expect(dry).toHaveLength(2);
    expect(ground.waterAt({ x: 20, y: 20 })).toBe(true);
    expect(ground.land()).toHaveLength(2);
    expect(dry.flatMap(s => s.outer).every(p => p.x <= 19 || p.x >= 21)).toBe(true);
    const island = new CityGround({ n: 1, width: 40, water: new Uint8Array(1), geometry: { water: [[rect(0, 0, 40).outer, rect(10, 10, 10).outer]] } });
    expect(island.clip(rect(0, 0, 40))).toHaveLength(1);
    expect(island.waterAt({ x: 15, y: 15 })).toBe(false);
    expect(island.waterAt({ x: 25, y: 25 })).toBe(true);
    const lake = new CityGround({ n: 1, width: 40, water: new Uint8Array(1), geometry: { water: [[rect(10, 10, 10).outer]] } });
    expect(lake.land()[0].holes).toHaveLength(1);
  });
  it('clips a coarse river envelope to its physical banks in both plan and ground meshes', () => {
    const water = new Uint8Array(16);
    water[5] = 3;
    water[6] = 3;
    const ground = new CityGround({ n: 4, width: 40, water, geometry: { water: [[rect(19, 0, 2, 40).outer]] } });
    expect(ground.waterAt({ x: 12, y: 15 })).toBe(false);
    expect(ground.waterAt({ x: 20, y: 15 })).toBe(true);
    const dry = ground.clip(rect(0, 0, 40));
    expect(dry).toHaveLength(2);
    expect(
      dry
        .flatMap(s => s.outer)
        .filter(p => p.x > 0 && p.x < 40)
        .every(p => p.x === 19 || p.x === 21),
    ).toBe(true);
  });
});

describe('shared display ground', () => {
  it('tests long rings by rows with the booleans of polygonContains', () => {
    let seed = 12345;
    const random = (): number => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (const points of [48, 257, 3000]) {
      // A wiggly star ring, with a few vertical and horizontal runs and repeated ordinates.
      const ring = Array.from({ length: points }, (_, i) => {
        const a = (i / points) * Math.PI * 2,
          r = 400 + 150 * Math.sin(a * 7) + 40 * random();
        return { x: 1000 + Math.round(r * Math.cos(a)), y: 1000 + (i % 9 ? r * Math.sin(a) : Math.round(r * Math.sin(a))) };
      });
      const probes = [
        ...ring.slice(0, 60).map(p => ({ x: p.x - 3, y: p.y })),
        ...ring.slice(0, 60).map(p => ({ x: p.x + 0.5, y: p.y })),
        ...Array.from({ length: 4000 }, () => ({ x: 300 + 1400 * random(), y: 300 + 1400 * random() })),
        { x: 1000, y: NaN },
        { x: NaN, y: 1000 },
        { x: 1000, y: -1e9 },
        { x: 1000, y: 1e9 },
        { x: 1000, y: Math.min(...ring.map(p => p.y)) },
        { x: 1000, y: Math.max(...ring.map(p => p.y)) },
      ];
      let inside = 0;
      for (const p of probes) {
        const expected = polygonContains(ring, p);
        expect(ringContains(ring, p.x, p.y)).toBe(expected);
        if (expected) inside++;
      }
      expect(inside).toBeGreaterThan(500);
    }
  });
  it('answers waterAt on a long river ring as the edge-by-edge test does', () => {
    const river = Array.from({ length: 400 }, (_, i) => ({ x: i * 2, y: 100 + 30 * Math.sin(i / 20) })).concat(Array.from({ length: 400 }, (_, i) => ({ x: (399 - i) * 2, y: 112 + 30 * Math.sin((399 - i) / 20) })));
    const ground = new CityGround({ n: 2, width: 800, water: new Uint8Array(4), geometry: { water: [[river]] } });
    for (let x = 1; x < 800; x += 7.3) for (let y = 60; y < 150; y += 1.7) expect(ground.waterAt({ x, y })).toBe(polygonContains(river, { x, y }));
  });
  it('clips ahead in shares with the results of the direct clip, and a plan then only reads them', async () => {
    const water = Uint8Array.from({ length: 64 }, (_, i) => (i % 8 >= 6 ? 1 : 0)),
      geometry = { water: [[rect(31, 0, 2, 80).outer]] };
    const shapes = Array.from({ length: 23 }, (_, i) => rect(i * 3.3, (i * 7) % 60, 9, 11));
    const direct = new CityGround({ n: 8, width: 80, water, geometry }).clipMany(shapes);
    const ahead = new CityGround({ n: 8, width: 80, water, geometry });
    let tasks = 0;
    const clipped = await ahead.clipAhead(shapes, 4, async list => {
      tasks = list.length;
      return list.map(task => clipCityGroundPacked(task, task.canals, task.subjects));
    });
    expect(clipped).toBe(23);
    expect(tasks).toBe(4);
    expect(ahead.unclipped(shapes)).toBe(0);
    const read = ahead.clipMany(shapes);
    expect(read).toEqual(direct);
    // A shape the water does not touch stays itself, as in the direct clip.
    read.forEach((pieces, i) => expect(pieces[0] === shapes[i]).toBe(direct[i][0] === shapes[i]));
    expect(read.some((pieces, i) => pieces[0] === shapes[i])).toBe(true);
    expect(read.some((pieces, i) => pieces[0] !== shapes[i])).toBe(true);
    // A failed run clips nothing ahead: the direct clip then does the work.
    const failed = new CityGround({ n: 8, width: 80, water, geometry });
    await expect(
      failed.clipAhead(shapes, 2, async () => {
        throw new Error('no worker');
      }),
    ).rejects.toThrow('no worker');
    expect(failed.unclipped(shapes)).toBe(23);
    expect(failed.clipMany(shapes)).toEqual(direct);
  });
  it('lists for a clip ahead the very shapes a plan clips', () => {
    const shapes = [rect(0, 0, 10), rect(20, 0, 10), rect(10, 10, 20)];
    const layout = {
      key: 'shore',
      culture: 'arbitrary',
      center: { x: 20, y: 20 },
      quarters: [{ shape: rect(0, 0, 40), phase: 0, zone: 'core' }],
      streets: [],
      blocks: shapes.map((shape, i) => ({ shape, kind: i === 2 ? 'reserve' : 'block', quarter: 0, zone: 'core', axis: { x: 1, y: 0 } })),
      warnings: [],
    } as unknown as Layout;
    const partition = { key: 'shore', parcels: shapes.map((shape, i) => ({ id: `p${i}`, shape, block: i, use: i === 1 ? 'reserve' : 'plot', axis: { x: 1, y: 0 }, rank: 1 })), warnings: [] } as unknown as Partition;
    const ground = { n: 4, width: 40, water: Uint8Array.from({ length: 16 }, (_, i) => (i % 4 >= 2 ? 1 : 0)) };
    const subjects = cityGroundSubjects([layout], [partition]);
    expect(subjects).toHaveLength(7);
    cityGroundFor(ground).clipMany(subjects);
    const scene = buildCityScene([layout], [partition], ground);
    expect(scene.ground).toBe(cityGroundFor(ground));
    expect(scene.ground!.unclipped(subjects)).toBe(0);
    expect(scene.blocks.map(b => b.ground)).toEqual(subjects.slice(0, 3).map(s => scene.ground!.clip(s)));
    expect(scene.parcels.map(p => p.ground)).toEqual(subjects.slice(4).map(s => scene.ground!.clip(s)));
  });
  it('shares one clipper between the plans of the same ground, by identity or by content', () => {
    const water = Uint8Array.from({ length: 16 }, (_, i) => (i % 4 >= 2 ? 1 : 0)),
      vector = (): { water: Shape['outer'][][] } => ({ water: [[rect(5, 0, 2, 40).outer]] });
    const a = { n: 4, width: 40, water, geometry: vector() },
      b = { n: 4, width: 40, water: water.slice(), geometry: vector() };
    const ground = cityGroundFor(a),
      shape = rect(0, 0, 40);
    expect(cityGroundFor(a)).toBe(ground);
    expect(cityGroundFor(b)).toBe(ground);
    expect(cityGroundFor(b).clip(shape)).toBe(ground.clip(shape));
    expect(cityGroundFor({ ...a, geometry: { water: [[rect(6, 0, 2, 40).outer]] } })).not.toBe(ground);
    expect(cityGroundFor({ ...a, width: 80 })).not.toBe(ground);
    // A raster edited in place gets a new clipper, and the content-equal raster no longer shares the old one's source.
    b.water[0] = 1;
    expect(cityGroundFor(b)).not.toBe(ground);
    expect(cityGroundFor(b).clip(shape)).not.toEqual(ground.clip(shape));
    expect(cityGroundFor(a)).toBe(ground);
  });
});

describe('raised timber display', () => {
  it('batches deck sides and slender posts without any broad ground foundation', () => {
    const street: Street = {
      path: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
      ],
      widths: [6, 6],
      rank: 3,
      role: 'pier',
    };
    const walks = city3dBoardwalks(
      [street],
      () => -2,
      () => 4,
    );
    expect(walks).toHaveLength(1);
    const volume = walks[0].volumes[0];
    expect(volume.envelope).toBe('open');
    expect(volume.foundation.footprint).toEqual([]);
    expect(volume.levels).toEqual([]);
    const deck = volume.roof_mesh.faces.find(f => f.material === 'city3d:road:bridge_timber')!;
    expect(deck.vertices.map(i => volume.roof_mesh.vertices[i].z)).toEqual([5.3, 5.3, 5.3, 5.3]);
    expect(walks[0].footprint[0].outer.map(p => Math.abs(p.y))).toEqual([1.5, 1.5, 1.5, 1.5]);
    expect(volume.roof_mesh.vertices.length).toBe((1 + 2 * 6) * 8);
    expect(city3dBoardwalks([{ ...street, role: 'road' }])).toEqual([]);
  });
  it('keeps stilt house foundations empty in height and gives the plan a dark edge', () => {
    const shape = rect(0, 0, 10),
      building = {
        id: 'h',
        parcel_id: 'p',
        function: 'domestic',
        culture: { culture: 'any' },
        ground_z_m: 4,
        footprint: [shape],
        roof_footprint: [shape],
        programme: { massing: [{ eave_m: 3, rise_m: 2, roof: 'hip', cover: 'thatch', wall: 'timber', tone: 0.5, volumes: [{ ring: shape.outer.map(p => [p.x, p.y]), eave_m: 3, rise_m: 2, roof: 'hip', cover: 'thatch', wall: 'timber', tone: 0.5, stilts_m: 2.7 }] }] },
      } as unknown as PlacedBuilding;
    const house = silhouetteBuilding(building, () => 4),
      v = house.volumes[0];
    expect(v.z_m).toBeCloseTo(6.7);
    expect(v.foundation.z_min_m).toBe(v.foundation.z_max_m);
    expect(v.roof_mesh.vertices.some(p => p.z < v.z_m)).toBe(true);
    const buildings = buildCityBuildings({ buildings: [building] });
    expect(buildings.items[0].stilts).toBe(true);
    const colors = buildingColors(buildings, { view: 'buildings', lod: 'close', palette: 'parchment', layers: DEFAULT_LAYERS, buildingsVisible: true, diagnostic: 'none' });
    expect(Array.from(colors.line.slice(0, 4))).toEqual([81, 68, 49, 255]);
    const flooded = silhouetteBuilding(
        building,
        () => 2,
        () => 7,
      ),
      raised = flooded.volumes[0];
    expect(raised.z_m).toBeCloseTo(9.7);
    expect(raised.foundation.z_min_m).toBe(raised.foundation.z_max_m);
    expect(raised.roof_mesh.vertices.some(p => p.z < 2)).toBe(true);
  });
});
