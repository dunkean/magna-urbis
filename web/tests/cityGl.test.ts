import { changedStreets } from '../src/render/city/gl/sceneChanges';
import { streetColorsSteps } from '../src/render/city/gl/styleTables';
import { runSteps } from '../src/render/cityGlBuild';
import { describe, expect, it } from 'vitest';
import { buildCityBuildings, buildCityScene } from '../src/render/cityCanvas';
import { cityGlPick, cityGlPlanMesh } from '../src/render/city/gl/hostTools';
import { buildFillMeshSync, buildStreetStrokes, CityGlPacker, mergeTriangulations, meshFeatureAt, META, packBuildings, slicePolygons, splitPolygons, STROKE_STRIDE, triangulatePolygons, visibleFillRanges, visibleRanges } from '../src/render/cityGlBuild';
import { DEFAULT_LAYERS, buildingColors, planColors, streetColors } from '../src/render/city/gl/styleTables';
import { withoutUrbanPlan } from '../src/render/appearanceRecipe';
import type { Layout, Partition, Shape } from '../../rust/bridge/urban';
import type { PlacementBatch } from '../../rust/bridge/urbanArchitecture';

const ring = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const area = (pos: Float32Array, tri: Uint32Array): number => {
  let s = 0;
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i] * 2,
      b = tri[i + 1] * 2,
      c = tri[i + 2] * 2;
    s += Math.abs((pos[b] - pos[a]) * (pos[c + 1] - pos[a + 1]) - (pos[c] - pos[a]) * (pos[b + 1] - pos[a + 1])) / 2;
  }
  return s;
};

describe('cityGl triangulation', () => {
  // A 40 m court-house lot with a 10 m court, far from the origin (float32 relative coordinates).
  const courtyard: Shape = { outer: [...ring(5000, 8000, 40, 30), { x: 5000, y: 8000 }], holes: [ring(5015, 8010, 10, 10).reverse()] };

  it('covers a polygon with a hole exactly and leaves the hole empty', () => {
    const packer = new CityGlPacker({ x: 5020, y: 8015 });
    packer.add(courtyard, 7);
    const mesh = buildFillMeshSync({ polygons: packer.done(), layers: { lots: { features: [7, 8], polygons: [0, 1], chunks: [{ box: [5000, 8000, 5040, 8030], polygons: [0, 1] }] } }, featureCount: 8, origin: { x: 5020, y: 8015 } });
    expect(mesh.positions.length / 2).toBe(8); // closing point dropped
    expect(area(mesh.positions, mesh.triangles)).toBeCloseTo(40 * 30 - 10 * 10, 6);
    expect(mesh.lines.length / 2).toBe(8); // 4 outer + 4 hole edges
    expect(meshFeatureAt(mesh, 'lots', { x: 5005, y: 8005 })).toBe(7);
    expect(meshFeatureAt(mesh, 'lots', { x: 5020, y: 8015 })).toBeUndefined(); // in the court
    expect(meshFeatureAt(mesh, 'lots', { x: 5045, y: 8015 })).toBeUndefined(); // outside
  });

  it('gives the same mesh when split over workers (slice, triangulate, merge)', () => {
    const packer = new CityGlPacker({ x: 0, y: 0 });
    for (let i = 0; i < 50; i++)
      packer.add(i % 3 ? { outer: ring(i * 50, 0, 40, 20 + i), holes: [] } : { ...courtyard, outer: courtyard.outer.map(p => ({ x: p.x - 5000 + i * 50, y: p.y - 8000 })), holes: courtyard.holes.map(h => h.map(p => ({ x: p.x - 5000 + i * 50, y: p.y - 8000 }))) }, i);
    const p = packer.done(),
      whole = triangulatePolygons(p);
    const ranges = splitPolygons(p, 4);
    expect(ranges[0][0]).toBe(0);
    expect(ranges[ranges.length - 1][1]).toBe(50);
    const merged = mergeTriangulations(
      ranges.map(([from, to]) => {
        const s = slicePolygons(p, from, to);
        return { result: triangulatePolygons(s), vertexOffset: s.vertexOffset };
      }),
    );
    expect(Array.from(merged.triangles)).toEqual(Array.from(whole.triangles));
    expect(Array.from(merged.lines)).toEqual(Array.from(whole.lines));
    expect(Array.from(merged.polyTriangles)).toEqual(Array.from(whole.polyTriangles));
  });
});

describe('cityGl scene, picking and styles', () => {
  const layout = {
    key: 'k',
    quarters: [{ shape: { outer: ring(1000, 1000, 100, 100), holes: [] }, phase: 0 }],
    blocks: [{ shape: { outer: ring(1000, 1000, 100, 100), holes: [] }, kind: 'urban', quarter: 0, axis: { x: 1, y: 0 } }],
    streets: [
      {
        path: [
          { x: 990, y: 990 },
          { x: 1110, y: 990 },
          { x: 1110, y: 1110 },
        ],
        widths: [6],
        rank: 0,
        role: 'main',
      },
      {
        path: [
          { x: 1000, y: 1050 },
          { x: 1100, y: 1050 },
        ],
        widths: [3],
        rank: 3,
        role: 'lane',
      },
      {
        path: [
          { x: 1050, y: 900 },
          { x: 1050, y: 990 },
        ],
        widths: [5],
        rank: 1,
        role: 'bridge',
      },
    ],
    enclosures: [],
    phases: [],
  } as unknown as Layout;
  const partition = {
    key: 'k',
    parcels: [
      { id: 'p-court', shape: { outer: ring(1000, 1000, 50, 50), holes: [ring(1020, 1020, 10, 10)] }, use: 'plot', block: 0, axis: { x: 1, y: 0 } },
      { id: 'p-garden', shape: { outer: ring(1050, 1000, 50, 50), holes: [] }, use: 'garden', block: 0, axis: { x: 1, y: 0 } },
    ],
  } as unknown as Partition;
  const scene = buildCityScene([layout], [partition]);
  const batch = { buildings: [{ id: 'b1', parcel_id: 'p-court', function: 'domestic', footprint: [{ outer: ring(1002, 1002, 12, 8), holes: [] }], roof_footprint: [] }], refusals: [], open_spaces: [] } as unknown as PlacementBatch;
  const buildings = buildCityBuildings(batch, scene);

  it('picks building, parcel, court (block) and street-side block like the drawn mesh', () => {
    expect(cityGlPick(scene, buildings, { x: 1005, y: 1005 })).toMatchObject({ kind: 'building', id: 'b1' });
    expect(cityGlPick(scene, buildings, { x: 1040, y: 1010 })).toMatchObject({ kind: 'parcel', id: 'p-court' });
    const court = cityGlPick(scene, buildings, { x: 1025, y: 1025 });
    expect(court.kind).toBe('block');
    expect(court.parcel).toBeUndefined();
    expect(cityGlPick(scene, undefined, { x: 1005, y: 1005 })).toMatchObject({ kind: 'parcel', id: 'p-court' });
    expect(cityGlPick(scene, buildings, { x: 500, y: 500 })).toEqual({});
    // The GPU mesh agrees with the CPU pick: same parcel feature, nothing in the court.
    const mesh = cityGlPlanMesh(scene),
      p0 = mesh.layers.parcels.features[0];
    expect(meshFeatureAt(mesh, 'parcels', { x: 1040, y: 1010 })).toBe(p0);
    expect(meshFeatureAt(mesh, 'parcels', { x: 1075, y: 1025 })).toBe(p0 + 1);
    expect(meshFeatureAt(mesh, 'parcels', { x: 1025, y: 1025 })).toBeUndefined();
    expect(meshFeatureAt(mesh, 'blocks', { x: 1025, y: 1025 })).toBe(mesh.layers.blocks.features[0]);
    const bm = buildFillMeshSync(packBuildings(buildings, mesh.origin));
    expect(meshFeatureAt(bm, 'buildings', { x: 1005, y: 1005 })).toBe(0);
  });

  it('applies custom road and building colours to the GL colour tables', () => {
    const colors = { road: '#112233', roadEdge: '#445566', track: '#778899', building: '#aabbcc', buildingEdge: '#ddeeff' };
    const s = streetColors(scene, 'growth', false, colors),
      plain = streetColors(scene, 'growth', false);
    expect(Array.from(s.inner.slice(0, 3))).toEqual([0x11, 0x22, 0x33]);
    expect(Array.from(s.outer.slice(0, 3))).toEqual([0x44, 0x55, 0x66]);
    expect(Array.from(plain.inner.slice(0, 3))).not.toEqual([0x11, 0x22, 0x33]);
    const state = { view: 'buildings' as const, lod: 'close' as const, palette: 'growth' as const, layers: DEFAULT_LAYERS, buildingsVisible: true, diagnostic: 'none', colors };
    const b = buildingColors(buildings, state);
    expect(Array.from(b.fill.slice(0, 3))).toEqual([0xaa, 0xbb, 0xcc]);
    expect(Array.from(b.line.slice(0, 3))).toEqual([0xdd, 0xee, 0xff]);
    expect(Array.from(buildingColors(buildings, { ...state, diagnostic: 'uses' }).fill.slice(0, 3))).not.toEqual([0xaa, 0xbb, 0xcc]);
  });

  it('keeps minor approaches connected beyond the town LOD with the regional ink and terrain pigment', () => {
    // An unpaved approach of rank 2 or less is a compacted ramp (roadStyle.ts compactedRamp); a regional road keeps the regional bed.
    const approach = { ...scene.streets[0], role: 'regional', rank: 2 };
    const plan = { ...scene, streets: [approach] };
    const mesh = buildStreetStrokes(plan, { x: 1000, y: 1000 });
    const flags = new Uint32Array(mesh.data)[8];
    expect(mesh.firstWithRank[1]).toBe(0);
    expect(flags & META.rank).toBe(2);
    expect(flags & META.regional).toBe(META.regional);
    expect(mesh.bedMask).toBe(1 << 5);
    const colors = streetColors(plan, 'growth', false, undefined, { roadLook: 'ink', emphasis: 1, regionalInk: { fill: '#8faf64', edge: '#41685b', track: '#777777', trackAlpha: 1 } });
    expect([...colors.inner]).toEqual([143, 175, 100, 255]);
    expect([...colors.outer]).toEqual([65, 104, 91, 255]);
  });

  it('preserves a two-pixel clear deck on minor bridges in live and plan strokes without widening other crossings', () => {
    const origin = { x: 1000, y: 1000 };
    for (const planPath of [false, true]) {
      const stroke = (role: string, rank: number) => {
        const street = { ...scene.streets[2], role, rank };
        const mesh = buildStreetStrokes({ ...scene, streets: [street] }, origin, true, planPath);
        const flags = new Uint32Array(mesh.data)[8];
        expect(flags & (META.crossing | META.solidEdge)).toBe(role === 'bridge' ? META.crossing | META.solidEdge : META.crossing);
        return new Float32Array(mesh.data)[5];
      };
      expect(stroke('bridge', 4)).toBe(2);
      expect(stroke('bridge', 0)).toBe(3);
      expect(stroke('ford', 4)).toBeCloseTo(planPath ? 0.8 : 0.9);
    }
  });

  it('sorts street segments minor first, crossings last, with butt ends on bridges', () => {
    const s = buildStreetStrokes(scene, { x: 1000, y: 1000 }, true, true),
      u = new Uint32Array(s.data),
      f = new Float32Array(s.data);
    expect(s.count).toBe(4);
    expect(u[7]).toBe(1); // lane (rank 3) first
    expect(u[3 * STROKE_STRIDE + 7]).toBe(2); // bridge last
    expect(u[3 * STROKE_STRIDE + 8] & (META.crossing | META.buttStart | META.buttEnd)).toBe(META.crossing | META.buttStart | META.buttEnd);
    expect(s.count - s.firstWithRank[1]).toBe(3); // far: main (2 segments) + bridge
    expect(f[STROKE_STRIDE * 2 + 6]).toBeCloseTo(120, 5); // second main segment starts 120 m along
  });

  it('retains per-end widths and curb pieces on the composed street path', () => {
    const layout = {
      key: 't',
      culture: 'european-organic',
      center: { x: 0, y: 0 },
      blocks: [],
      quarters: [],
      warnings: [],
      streets: [
        {
          path: [
            { x: 0, y: 0 },
            { x: 50, y: 0 },
          ],
          widths: [4, 8],
          rank: 1,
          role: 'street',
        },
        {
          path: [
            { x: 0, y: 0 },
            { x: 0, y: 15 },
          ],
          widths: [3, 3],
          rank: 2,
          role: 'stairs',
        },
      ],
    };
    const plan = buildCityScene([layout], []);
    const packed = buildStreetStrokes(plan, { x: 0, y: 0 });
    const main = new Float32Array(packed.streets![0].data);
    expect(main[4]).toBe(4);
    expect(main[9]).toBe(8);
    expect(packed.data.byteLength).toBe(packed.count * 40);
    const bits = new Uint32Array(packed.data);
    const meta = Array.from({ length: packed.count }, (_, i) => bits[i * STROKE_STRIDE + 8]);
    expect(meta.some(flags => flags & META.stairs)).toBe(true);
    expect(meta.some(flags => flags & META.join)).toBe(true);
  });

  it('keeps unchanged street geometry and recomputes rank, culling and colour entries for an edited lane', () => {
    const origin = { x: 1000, y: 1000 },
      previous = buildStreetStrokes(scene, origin);
    const streets = layout.streets.map((s, i) => (i === 1 ? { ...s, rank: 1, widths: [5] } : s));
    const next = buildCityScene([{ ...layout, streets }], [partition]),
      indices = changedStreets(scene, next)!;
    expect(indices).toContain(1);
    const changed = buildStreetStrokes(next, origin, true, false, previous, new Set(indices)),
      fresh = buildStreetStrokes(next, origin);
    expect(changed.streets![2].data).toBe(previous.streets![2].data);
    expect(new Uint8Array(changed.data)).toEqual(new Uint8Array(fresh.data));
    expect(changed.chunks).toEqual(fresh.chunks);
    expect(changed.firstWithRank).toEqual(fresh.firstWithRank);
    const some = runSteps(streetColorsSteps(next, 'growth', false, undefined, undefined, indices)),
      full = streetColors(next, 'growth', false);
    for (const [j, i] of indices.entries()) expect(some.inner.slice(4 * j, 4 * j + 4)).toEqual(full.inner.slice(4 * i, 4 * i + 4));
  });

  it('groups polygons in grid chunks and draws only the chunks in view', () => {
    // Two lots 3 km apart: one chunk each, feature ids stay the scene indices.
    const far = { ...partition, parcels: [...partition.parcels, { id: 'p-far', shape: { outer: ring(4000, 1000, 20, 20), holes: [] }, use: 'plot', block: 0, axis: { x: 1, y: 0 } }] } as unknown as Partition;
    const s2 = buildCityScene([layout], [far]),
      mesh = cityGlPlanMesh(s2),
      l = mesh.layers.parcels;
    expect(l.chunks.length).toBe(2);
    expect(meshFeatureAt(mesh, 'parcels', { x: 4010, y: 1010 })).toBe(l.features[0] + 2);
    const all = visibleRanges(l.chunks, { minX: 0, minY: 0, maxX: 5000, maxY: 2000 }, c => c.triangles);
    expect(all).toEqual([[l.triangles.start, l.triangles.count]]); // consecutive chunks merge into one draw
    const near = visibleRanges(l.chunks, { minX: 990, minY: 990, maxX: 1110, maxY: 1110 }, c => c.triangles);
    const home = l.chunks.find(c => c.box[0] < 1100)!;
    expect(near).toEqual([[home.triangles.start, home.triangles.count]]);
    expect(home.triangles.count).toBe((8 + 2) * 3); // court lot (hole) + garden
    expect(visibleRanges(l.chunks, { minX: -900, minY: -900, maxX: -800, maxY: -800 }, c => c.triangles)).toEqual([]);
    const v = { minX: 0, minY: 0, maxX: 5000, maxY: 2000 };
    const cached = visibleFillRanges(l.chunks, v);
    for (const [left, right] of [
      [0, 5000],
      [0, 1100],
      [2000, 3000],
      [4000, 4000],
      [0, 5000],
    ]) {
      v.minX = left;
      v.maxX = right;
      expect(visibleFillRanges(l.chunks, v)).toBe(cached);
      expect(cached.triangles).toEqual(visibleRanges(l.chunks, v, c => c.triangles).flat());
      expect(cached.lines).toEqual(visibleRanges(l.chunks, v, c => c.lines).flat());
    }
    // Street suffix (level of detail) clips the ranges.
    const st = buildStreetStrokes(scene, { x: 1000, y: 1000 });
    const ranges = visibleRanges(st.chunks!, { minX: 0, minY: 0, maxX: 2000, maxY: 2000 }, c => ({ start: c.first, count: c.count }), 0, st.firstWithRank[1]);
    expect(ranges).toEqual([[st.firstWithRank[1], st.count - st.firstWithRank[1]]]);
  });

  it('switches draws and colours with the level of detail, never the geometry', () => {
    const mesh = cityGlPlanMesh(scene),
      state = { view: 'parcels' as const, palette: 'growth' as const, layers: DEFAULT_LAYERS, buildingsVisible: true, diagnostic: 'none' };
    const far = planColors(scene, mesh, { ...state, lod: 'far' }),
      near = planColors(scene, mesh, { ...state, lod: 'near' });
    expect(far.draws).toMatchObject({ footprint: true, blocks: false, parcels: false, streetCasing: true });
    expect(near.draws).toMatchObject({ footprint: false, blocks: true, parcels: true, parcelLines: true, streetCasing: true });
    const p0 = mesh.layers.parcels.features[0];
    expect(far.fill[p0 * 4 + 3]).toBe(0);
    expect(near.fill[p0 * 4 + 3]).toBe(255);
    expect(Array.from(near.fill.slice((p0 + 1) * 4, (p0 + 1) * 4 + 3))).toEqual([0xa8, 0xbc, 0x89]); // garden
  });

  it('draws no lot or block outline for a culture without lot limits (myconid colony: catalogue plotLines false)', () => {
    const mesh = cityGlPlanMesh(scene),
      state = { view: 'buildings' as const, palette: 'parchment' as const, layers: DEFAULT_LAYERS, buildingsVisible: true, diagnostic: 'none', lod: 'close' as const };
    expect(planColors(scene, mesh, state).draws).toMatchObject({ parcelLines: true, blockLines: true });
    const open = { ...scene, enclosureProfiles: [{ plot: 0, field: 0, material: 'fence', fieldMaterial: 'hedge', front: 0, side: 0, back: 0, hideLotLines: true } as const] };
    const colony = planColors(open, mesh, state);
    expect(colony.draws).toMatchObject({ parcelLines: false, blockLines: false, blocks: true, streetCasing: true });
  });

  it('draws no parcel, block or lot line with the Urban plan off, and keeps the streets', () => {
    const mesh = cityGlPlanMesh(scene);
    for (const view of ['buildings', 'parcels'] as const) {
      const off = planColors(scene, mesh, { view, palette: 'terrain', layers: withoutUrbanPlan(DEFAULT_LAYERS), buildingsVisible: true, diagnostic: 'none', lod: 'close' });
      // The garden stays as ground (a real object), unoutlined; built lots and blocks lose wash and outline.
      expect(off.draws, view).toMatchObject({ parcelLines: false, blocks: false, blockLines: false, streetCasing: true });
    }
  });
});
