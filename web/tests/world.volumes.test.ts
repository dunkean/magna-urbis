import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { batch, mockGl, overviewTown, rawOf, relief, sources } from './helpers/worldBuildings';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { eachBuildingTriangle, type Building3dScene, type BuildingTriangle } from '../src/render/urbanBuildingGeometry';
import { roofEdgeMasks } from '../src/render/roofEdges';
import type { RoofMode } from '../src/render/roofMode';
import { buildCityBuildings } from '../src/render/cityCanvas';
import { packBuildings, slicePolygons, triangulatePolygons } from '../src/render/cityGlBuild';
import { concatPolygons } from '../src/render/city/gl/pages';
import { assembleTriangulation, polygonHashes, reusePlan } from '../src/render/city/gl/triangulationCache';
import { city3dBuildings, city3dBuildingsSteps } from '../src/render/city3d/display';
import { city3dLotEnclosures } from '../src/render/city3d/yards';
import type { LiveFrame } from '../src/render/live/contract';
import { BUILDING_BLOCK, BlockGrouping, TownAltitudes, blockLevel, blockPart, worldPaint, worldSeat, yardBlockLevel } from '../src/render/world/buildingsBlocks';
import { createWorldBuildingsLayer } from '../src/render/world/buildingsLayer';
import { BuildingBlockCache } from '../src/render/world/buildingsCache';
import { GroundShape, SHAPE_BLOCK } from '../src/render/world/groundShape';
import { expandBuildingPart, indexBuildingPart } from '../src/render/world/buildingsIndex';
import { GroundDiagnostics, layerDiagnosticsEnabled } from '../src/render/live/layerDiagnostics';
import type { LiveLayerStats } from '../src/render/live/contract';
import { BUILDING_STRIDE, buildingBatches } from '../src/render/world/buildingsMesh';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { TREES_BLOCK, treeBlockSteps, treeCloseShare, treeSolidShare } from '../src/render/world/treesBlocks';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { bareTreeMesh, bareMiddleMesh, bareDistantMesh } from '../../rust/bridge/bareTree';
import { TREE_MESHES } from '../src/render/world/treesShader';
import { buildingTriangleBudget, clampViewDepth, setViewDepth, VIEW_DEPTH_DEFAULT, VIEW_DEPTH_MAX } from '../src/render/world/viewDepth';
import { hazeDistance } from '../src/render/world/volumes';
import type { View } from '../src/render/view';
import { buildNearTrees, TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';
import { gpuContext } from '../src/render/gpu/context';

beforeEach(() => vi.stubGlobal('__muLayerDiagnostics', true));
afterEach(() => {
  setViewDepth(VIEW_DEPTH_DEFAULT);
  vi.unstubAllGlobals();
  // vitest keeps every mock function, with the arguments of its calls: the vertex arrays uploaded to the mock contexts
  // of earlier tests would stay alive, and their garbage collection would land in the work slices measured here.
  vi.clearAllMocks();
});

const W = 1600,
  H = 900;
/** The display scene of those houses, seated on the relief as the page makes it. */
const town = (count: number, heights: TerrainHeights, spacing?: number) => city3dBuildings(batch(sources(count, spacing)), { heightAt: rawOf(heights) })!;
/** Every block of a scene, grouped at once. */
function grouped(scene: Building3dScene, heights: TerrainHeights) {
  const grouping = new BlockGrouping(scene, heights, heights.exaggeration);
  expect(grouping.step(Infinity)).toBe(true);
  return grouping.blocks;
}
/** The frame the compositor would hand the layers for a view. */
function frame(gl: WebGL2RenderingContext, view: View, heights: TerrainHeights, width = W, height = H): LiveFrame {
  const camera = createFrameCamera();
  frameCamera(camera, view, width, height, width, height, 1, heights);
  return { gl, view, cssW: width, cssH: height, dpr: 1, width, height, camera, target: null, now: 0, moving: false, quality: 'full' } as unknown as LiveFrame;
}

describe('world buildings', () => {
  it('carries partial composed-roof outlines through 2D packing and 3D triangle ink', () => {
    const base = sources(1)[0];
    const outer = [
      { x: 0, y: 0 },
      { x: 8, y: 0 },
      { x: 8, y: 3 },
      { x: 0, y: 3 },
    ];
    const footprint = [{ outer, holes: [] }];
    const pan = [0, 0, 2, 8, 0, 2, 8, 3, 5, 0, 3, 5];
    const make = (pan_lines: [number, number, number][][]) => {
      const volumes = [{ ring: outer.map(p => [p.x, p.y]), roof: 'shed', eave_m: 2, rise_m: 3, pans: [pan], pan_lines }];
      const source = { ...base, footprint, roof_footprint: footprint, programme: { massing: [{ eave_m: 2, roof: 'shed', rise_m: 3, cover: 'tile', wall: 'plaster', volumes }] } } as PlacedBuilding;
      return batch([source]);
    };
    const changedSource = make([
      [
        [0, 0.25, 0.75],
        [1, 0, 1],
      ],
    ]);
    const origin = { x: 0, y: 0 },
      kept = packBuildings(
        buildCityBuildings(
          make([
            [
              [0, 0, 0.25],
              [0, 0.75, 1],
              [1, 0, 1],
            ],
          ]),
        ),
        origin,
      ).polygons,
      changed = packBuildings(buildCityBuildings(changedSource), origin).polygons;
    const joined = concatPolygons([kept, changed]);
    const q = kept.polys.length - 1 + changed.polys.findIndex(r => !!changed.omitOutline?.[changed.rings[r]]);
    const slice = slicePolygons(joined, q, q + 1);
    const outline = triangulatePolygons(slice);
    expect(outline.triangles.length).toBeGreaterThan(0);
    expect(Array.from(outline.lines, i => [slice.coords[i * 2], slice.coords[i * 2 + 1]])).toEqual([
      [2, 0],
      [6, 0],
      [8, 0],
      [8, 3],
    ]);
    const prior = { polygons: kept, result: triangulatePolygons(kept) };
    const fresh = reusePlan(prior, changed, polygonHashes(changed));
    const assembled = assembleTriangulation(prior, changed, fresh.from, fresh.missing, triangulatePolygons(fresh.missing));
    expect(assembled).toEqual(triangulatePolygons(changed));

    const model = city3dBuildings(changedSource, { heightAt: () => 0 })!;
    const triangles: BuildingTriangle[] = [];
    eachBuildingTriangle(model.buildings[0], triangle => triangles.push(triangle));
    const masks = roofEdgeMasks(triangles);
    const strokes = triangles.flatMap((triangle, i) => (triangle.roofInk === undefined || !masks[i] ? [] : [triangle.points.slice(1).map(p => p.slice(0, 2))]));
    expect(strokes).toEqual([
      [
        [2, 0],
        [6, 0],
      ],
      [
        [8, 0],
        [8, 3],
      ],
    ]);
    expect(triangles.filter(triangle => triangle.roofInk === 0)).toHaveLength(4);
  });

  it('assigns the building samplers before the warm-up draw', () => {
    const gl = mockGl(),
      heights = relief(4000),
      scene = town(1, heights),
      layer = createWorldBuildingsLayer(gl, { scene: () => scene, appearance: () => ({ style: 'cartographic', diagnostic: 'none' }), terrain: () => heights, invalidate: () => {} });
    vi.mocked(gl.getUniformLocation).mockImplementation((program, name) => ({ program, name }));
    vi.mocked(gl.drawArrays).mockImplementationOnce(() => {
      const program = vi.mocked(gl.useProgram).mock.lastCall![0];
      for (const [unit, name] of ['uCoverGrain', 'uHouseSurface', 'uLook', 'uSelection'].entries()) expect(gl.uniform1i).toHaveBeenCalledWith({ program, name }, unit);
    });
    while (layer.work!(8, undefined)) {}
    expect(gl.drawArrays).toHaveBeenCalledWith(gl.TRIANGLES, 0, 3);
    layer.dispose();
  });

  it('marks V1 eaves and changes of roof plane without marking coplanar triangle seams', () => {
    const materials = { cladding: 'city3d:cover:tile' } as BuildingTriangle['materials'];
    const roof = (points: BuildingTriangle['points'], normal: BuildingTriangle['normal']): BuildingTriangle => ({ points, normal, materials, surface: 'roof' });
    const a = [0, 0, 4] as const,
      b = [4, 0, 4] as const,
      c = [4, 2, 6] as const,
      d = [0, 2, 6] as const,
      e = [4, 4, 4] as const;
    const point = (p: readonly [number, number, number]): BuildingTriangle['points'][number] => [...p];
    const pan = [0, -1, 1] as const;
    const triangles = [roof([point(a), point(b), point(c)], [...pan]), roof([point(a), point(c), point(d)], [...pan]), roof([point(d), point(c), point(e)], [0, 1, 1])];
    expect([...roofEdgeMasks(triangles)]).toEqual([0b101, 0b011, 0b111]);
    expect([...roofEdgeMasks(triangles, false, true)]).toEqual([0b000101, 0b001011, 0b100111]);
  });

  it('keeps the eave and ridge of a warped roof pan while suppressing its diagonal in 2D and 3D', () => {
    const base = sources(1)[0];
    const footprint = [
      {
        outer: [
          { x: 0, y: 0 },
          { x: 8, y: 1 },
          { x: 8, y: 7 },
          { x: 0, y: 7 },
        ],
        holes: [],
      },
    ];
    const source = { ...base, footprint, roof_footprint: footprint, programme: { role: 'house', massing: [{ floors: 2, eave_m: 6, rise_m: 4, roof: 'gable', ridges: [[0, 3, 8, 3]], cover: 'tile', wall: 'plaster' }] } } as PlacedBuilding;
    const model = city3dBuildings(batch([source]), { heightAt: () => 0 })!;
    const triangles: BuildingTriangle[] = [];
    eachBuildingTriangle(model.buildings[0], triangle => triangles.push(triangle));
    const split = triangles.flatMap((triangle, i) => (triangle.hiddenEdge === undefined ? [] : [i]));
    expect(split).toHaveLength(2);
    expect(triangles[split[0]].normal).not.toEqual(triangles[split[1]].normal);
    const masks = roofEdgeMasks(triangles);
    expect(split.map(i => masks[i])).toEqual([0b101, 0b011]);

    const plan = buildCityBuildings(batch([source]));
    expect(plan.roofs?.shapes.flatMap(shape => (shape.hiddenEdge === undefined ? [] : [shape.hiddenEdge]))).toEqual([2, 0]);
    const packed = packBuildings(plan, { x: 0, y: 0 }).polygons;
    const { hiddenEdges } = packed;
    expect(hiddenEdges?.filter(edge => edge > 0)).toHaveLength(2);
    hiddenEdges!.forEach((edge, i) => {
      if (!edge) return;
      const outline = triangulatePolygons(slicePolygons(packed, i, i + 1));
      expect(outline.triangles).toHaveLength(3);
      expect(outline.lines).toEqual(edge === 3 ? Uint32Array.of(0, 1, 1, 2) : Uint32Array.of(1, 2, 2, 0));
    });
  });

  it('writes five distinct roof treatments in the same vertex format', () => {
    const heights = relief(4000),
      scene = town(1, heights),
      block = grouped(scene, heights)[0],
      seat = worldSeat(heights, heights.exaggeration),
      appearance = { style: 'cartographic', diagnostic: 'none', colors: { building: '#002040' } } as const;
    const data = (roof: RoofMode, edges = false) => blockPart(block, roof === 'crafted' ? blockLevel(block, 300, 'crafted') : blockLevel(block, 30, roof === 'minimal'), worldPaint(scene, { ...appearance, roof, edges }, new TownAltitudes()), seat, 0, 1);
    const v1 = data('v2', true),
      v2 = data('v2'),
      crafted = data('crafted'),
      flat = data('flat'),
      minimal = data('minimal');
    const color = (i: number) => i % BUILDING_STRIDE >= 6 && i % BUILDING_STRIDE <= 8;
    expect(v1.map((v, i) => (color(i) ? Math.abs(v) : v))).toEqual(v2);
    expect(v1.some((v, i) => color(i) && Object.is(v, -0))).toBe(true);
    expect(v2.some((v, i) => color(i) && (v < 0 || Object.is(v, -0)))).toBe(false);
    const indexed = indexBuildingPart(v1.slice(), 0);
    expect(new Uint32Array(expandBuildingPart(indexed).buffer)).toEqual(new Uint32Array(v1.buffer));
    const sloped = (mesh: Float32Array) => {
      const out: number[] = [];
      for (let i = 0; i < mesh.length; i += BUILDING_STRIDE) {
        const length = Math.hypot(mesh[i + 3], mesh[i + 4], mesh[i + 5]),
          up = mesh[i + 4] / length;
        if (up > 0.1 && up < 0.99) out.push(i);
      }
      return out;
    };
    const slopes = sloped(v2);
    expect(slopes.length).toBeGreaterThan(0);
    // A drawing rides above the existing material code in the normal. Both walls and roof slopes
    // need one, and the special finish must preserve their geometry and the underlying palette.
    const drawings = { wall: new Set<number>(), roof: new Set<number>() };
    let tintedPans = 0;
    expect(crafted.length).toBeGreaterThanOrEqual(v2.length);
    for (let i = 0; i < crafted.length; i += BUILDING_STRIDE) {
      const length = Math.hypot(crafted[i + 3], crafted[i + 4], crafted[i + 5]);
      const code = Math.round((length - 1) * 32);
      const layer = Math.floor(code / 1024);
      const up = crafted[i + 4] / length;
      if (layer && up > 0.1 && up < 0.99) drawings.roof.add(layer);
      if (layer && Math.abs(up) < 0.01) drawings.wall.add(layer);
      if (layer && up > 0.1 && up < 0.99 && crafted[i + 8] === 0x002040) {
        expect(code % 1024).toBeGreaterThan(0);
        tintedPans++;
      }
    }
    expect(drawings.roof.size).toBeGreaterThan(0);
    expect(drawings.wall.size).toBeGreaterThan(0);
    expect(tintedPans).toBeGreaterThan(0);
    expect(sloped(flat)).toEqual(slopes);
    for (const i of slopes) {
      expect(flat.slice(i, i + 3)).toEqual(v2.slice(i, i + 3));
      expect(flat.slice(i + 6, i + 9)).toEqual(v2.slice(i + 6, i + 9));
      expect(Math.hypot(flat[i + 3], flat[i + 4], flat[i + 5])).toBeCloseTo(1, 6);
    }
    expect(sloped(minimal)).toEqual([]);
    expect(minimal.length).toBeLessThan(v2.length);
    expect(blockLevel(block, 30, 'overview')).toBe(3);
    const textured = (roof: RoofMode, edges = false) => buildingBatches(scene.buildings, block.origin, { appearance: { ...appearance, roof, edges, textured: true }, roofInk: edges, materials: [], snowAltitudes: new TownAltitudes() }, false);
    const pbr = textured('v2', true),
      plain = textured('v2');
    expect(textured('crafted').every(batch => batch.vcolor)).toBe(true);
    expect(pbr.some(batch => batch.data.some((v, i) => i % BUILDING_STRIDE === 8 && !Number.isInteger(v)))).toBe(true);
    expect(pbr.map(batch => batch.data.map((v, i) => (i % BUILDING_STRIDE === 8 ? Math.floor(v) : v)))).toEqual(plain.map(batch => batch.data));
  });

  it('reuses the original GPU blocks when switching back from a minimal roof', () => {
    const heights = relief(4000),
      scene = town(4, heights),
      gl = mockGl();
    let roof: RoofMode = 'v2';
    const layer = createWorldBuildingsLayer(gl, { scene: () => scene, terrain: () => heights, appearance: () => ({ style: 'cartographic', diagnostic: 'none', roof }), topView: () => true, invalidate: () => {} });
    const view = frame(gl, { cx: 325, cy: 325, scale: 4 }, heights);
    const draw = () => {
      while (layer.work!(Infinity, view));
      layer.draw(view);
      while (layer.work!(Infinity, view));
      layer.draw(view);
      expect(layer.presented()).toBe(true);
      return layer.stats!().triangles;
    };
    const detailed = draw();
    roof = 'minimal';
    expect(draw()).toBeLessThan(detailed);
    const uploads = vi.mocked(gl.bufferData).mock.calls.length;
    roof = 'v2';
    expect(draw()).toBe(detailed);
    expect(vi.mocked(gl.bufferData).mock.calls).toHaveLength(uploads);
    layer.dispose();
  });

  it('uses the same resident roof triangles overhead and at the start of a tilt, even below the plan scale', () => {
    const heights = relief(4000),
      scene = town(16, heights),
      gl = mockGl();
    const layer = createWorldBuildingsLayer(gl, { scene: () => scene, terrain: () => heights, appearance: () => ({ style: 'cartographic', diagnostic: 'none' }), topView: () => true, invalidate: () => {} });
    const view = { cx: 350, cy: 350, scale: 0.08 };
    const flat = frame(gl, view, heights);
    layer.draw(flat);
    expect(layer.presented()).toBe(false);
    while (layer.work!(Infinity, flat));
    layer.draw(flat);
    expect(layer.presented()).toBe(true);
    const drawn = layer.stats!().triangles;
    expect(drawn).toBeGreaterThan(0);
    const uploaded = vi.mocked(gl.bufferData).mock.calls.length;
    layer.draw(frame(gl, { ...view, pitch: 0.0001 }, heights));
    expect(layer.stats!().triangles).toBe(drawn);
    expect(vi.mocked(gl.bufferData).mock.calls.length).toBe(uploaded);
    const close = frame(gl, { ...view, scale: 4 }, heights);
    layer.draw(close);
    expect(layer.presented()).toBe(false);
    expect(layer.stats!().triangles).toBe(drawn);
    while (layer.work!(Infinity, close));
    layer.draw(close);
    expect(layer.presented()).toBe(true);
    expect(layer.stats!().triangles).toBeGreaterThan(drawn);
    layer.dispose();
  });

  it('can publish a visible LOD set larger than the eviction budget, block by block', () => {
    const heights = relief(4000),
      scene = town(36, heights, 48),
      gl = mockGl();
    const layer = createWorldBuildingsLayer(gl, { scene: () => scene, terrain: () => heights, appearance: () => ({ style: 'cartographic', diagnostic: 'none' }), topView: () => true, budgetBytes: 1, invalidate() {} });
    const view = frame(gl, { cx: 420, cy: 420, scale: 2 }, heights);
    let time = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => ++time);
    try {
      for (let slice = 0; slice < 200; slice++) {
        layer.draw(view);
        if (layer.presented()) break;
        // A block is drawn as soon as its own levels are built; the set is presented once every block is.
        layer.work!(12, view);
      }
      expect(layer.presented()).toBe(true);
      expect(layer.stats!().triangles).toBeGreaterThan(0);
    } finally {
      clock.mockRestore();
      layer.dispose();
    }
  });

  it('leaves overhead fences to the plan and keeps a ribbon at the start of a tilt', () => {
    const heights = relief(4000),
      gl = mockGl(),
      buildings = city3dLotEnclosures(
        [
          {
            path: [
              { x: 330, y: 350 },
              { x: 370, y: 350 },
            ],
            material: 'fence',
            side: 'front',
          },
        ],
        rawOf(heights),
      ),
      scene = { buildings },
      layer = createWorldBuildingsLayer(gl, { scene: () => scene, terrain: () => heights, appearance: () => ({ style: 'cartographic', diagnostic: 'none' }), topView: () => true, invalidate: () => {} }),
      view = { cx: 350, cy: 350, scale: 6 };
    const draw = (pitch: number) => {
      const shown = frame(gl, { ...view, pitch }, heights);
      while (layer.work!(Infinity, shown));
      layer.draw(shown);
      while (layer.work!(Infinity, shown));
      layer.draw(shown);
      return layer.stats!().triangles;
    };
    expect(draw(0)).toBe(0);
    const ribbon = draw(0.0001);
    expect(ribbon).toBeGreaterThan(0);
    expect(draw(0.5)).toBeGreaterThan(ribbon);
    expect(draw(0.0001)).toBe(ribbon);
    const [yard] = grouped(scene, heights);
    expect(yardBlockLevel(yard, 3.4, 2)).toBe(2);
    expect(yardBlockLevel(yard, 3.4, 1)).toBe(1);
    expect(yardBlockLevel(yard, 6, 2, 0.9)).toBe(2);
    expect(yardBlockLevel(yard, 6, 1, 0.9)).toBe(1);
    // Every pale next to the camera, for the looks that draw it.
    expect([12, 9].map(px => yardBlockLevel(yard, px, 1, Infinity, 1, true))).toEqual([0, 1]);
    expect(yardBlockLevel(yard, 9, 0, Infinity, 1, true)).toBe(0);
    // The depth setting keeps them as it keeps the houses.
    expect(yardBlockLevel(yard, 0.1)).toBe(yard.levels);
    expect(yardBlockLevel(yard, 0.1, 0, Infinity, 2)).toBeLessThan(yard.levels);
    layer.dispose();
  });

  it('inks the rim of a parapet, not the other level faces of a wall', () => {
    const face = (points: [number, number, number][], material: string, normal: [number, number, number] = [0, 0, 1]) => ({ points, normal, material, materials: {}, surface: 'roof' }) as unknown as BuildingTriangle,
      rim: [number, number, number][] = [
        [0, 0, 5],
        [6, 0, 5],
        [5.7, 0.3, 5],
      ],
      ledge: [number, number, number][] = [
        [0, 0, 3],
        [0.3, 0, 3],
        [0.3, 0.2, 3],
      ];
    expect([...roofEdgeMasks([face(rim, 'city3d:wall:plaster'), face(ledge, 'city3d:wall:plaster'), face(rim, 'city3d:wall:plaster', [0, 0.6, 0.8])])]).toEqual([7, 0, 0]);
    const [a, b, c] = rim;
    const d: [number, number, number] = [0, 0.3, 5.2];
    expect([...roofEdgeMasks([face(rim, 'city3d:wall:stone'), face([a, c, d], 'city3d:wall:stone', [0, -0.5, 0.8])], true)]).toEqual([0b101, 0b011]);
  });

  it('stands a far box on its footing, and weighs a farm by its buildings, not by the rails of its pens', () => {
    const heights = relief(4000),
      scene = town(1, heights),
      [block] = grouped(scene, heights),
      paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes()),
      data = blockPart(block, 3, paint, worldSeat(heights, heights.exaggeration), 0, 1);
    let low = 0;
    for (let i = 1; i < data.length; i += BUILDING_STRIDE) low = Math.min(low, data[i]);
    expect(low).toBeLessThan(-1.5);
    const rails = Array.from({ length: 60 }, (_, k) => {
      const x = 320 + k,
        outer = [
          { x, y: 360 },
          { x: x + 0.24, y: 360 },
          { x: x + 0.24, y: 368 },
          { x, y: 368 },
        ];
      return {
        ...sources(1)[0],
        id: `rail-${k}`,
        footprint: [{ outer, holes: [] }],
        roof_footprint: [{ outer, holes: [] }],
        programme: { massing: [{ floors: 1, eave_m: 1.1, rise_m: 0, roof: 'flat', ridges: [], cover: 'shingle', wall: 'wood', tone: 0.4 }] },
      } as unknown as PlacedBuilding;
    });
    const farm = city3dBuildings(batch([...sources(4), ...rails]), { heightAt: rawOf(heights) })!,
      [yard] = grouped(farm, heights);
    expect(yard.buildings.length).toBe(64);
    expect(yard.width).toBeGreaterThan(5);
  });

  it('stands silhouette houses on the drawn terrain under them, with their real height, in the blocks they cover', () => {
    const heights = relief(4000),
      scene = town(40, heights),
      blocks = grouped(scene, heights);
    expect(scene.buildings.length).toBe(40);
    expect(blocks.reduce((n, b) => n + b.buildings.length, 0)).toBe(40);
    // Placed at the map's corner, the houses still go to the blocks of their footprints.
    expect(blocks.every(block => block.origin[0] >= block.side && block.origin[1] >= block.side)).toBe(true);
    for (const block of blocks) expect(block.origin[0] % block.side).toBe(0);
    const seat = worldSeat(heights, heights.exaggeration),
      paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes()),
      block = blocks[0],
      house = block.buildings[0],
      data = blockPart(block, 1, paint, seat, 0, 1);
    expect(data.length).toBeGreaterThan(0);
    // The centre of the footprint: the drawn terrain there, within the slope across a 10 m house.
    const xs = house.footprint[0].outer.map(p => p.x),
      ys = house.footprint[0].outer.map(p => p.y),
      drawn = heights.heightAt((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2);
    let top = -Infinity;
    for (let i = 0; i < data.length; i += BUILDING_STRIDE) {
      expect(Math.abs(data[i + 9] - drawn)).toBeLessThan(3 * heights.exaggeration);
      top = Math.max(top, data[i + 1]);
    }
    // Two storeys of 3 m and a 4 m roof above the ground: real metres, not exaggerated.
    expect(top).toBeCloseTo(10, 1);
  });

  it('composes the town in steps as at once', () => {
    const heights = relief(4000),
      source = batch(sources(100)),
      whole = city3dBuildings(source, { heightAt: rawOf(heights) })!,
      work = city3dBuildingsSteps(source, { heightAt: rawOf(heights) });
    let step = work.next(),
      steps = 0;
    while (!step.done) {
      step = work.next();
      steps++;
    }
    expect(steps).toBeGreaterThan(2);
    expect(step.value!.buildings).toEqual(whole.buildings);
  });

  it('draws a building detailed from 10 px, as an overview from 6, as a box from 3, not under', () => {
    const block = grouped(town(4, relief(4000)), relief(4000))[0];
    expect([40, 10, 8, 6, 5, 3, 2].map(px => blockLevel(block, px))).toEqual([2, 2, 3, 3, 4, 4, 5]);
    expect(blockLevel(block, 40, true)).toBe(4);
    // Next to the camera, and only in a look that asks for it, houses are Extra's.
    expect([200, 40].map(px => blockLevel(block, px, 'nearest'))).toEqual([1, 2]);
    expect(blockLevel(block, 200)).toBe(2);
    // Grouped cell by cell: the cells cover the buildings in order.
    expect(block.cells[block.cells.length - 1]).toBe(block.buildings.length);
  });

  it('draws a tilted frame from blocks built in slices, nothing in the top view', () => {
    const heights = relief(4000),
      scene = town(9000, heights, 22),
      gl = mockGl(),
      layer = createWorldBuildingsLayer(gl, { scene: () => scene, appearance: () => ({ style: 'cartographic', diagnostic: 'none' }), terrain: () => heights, invalidate: () => {} });
    const flat = frame(gl, { cx: 1300, cy: 1300, scale: 0.6 }, heights);
    layer.draw(flat);
    expect(layer.stats!().drawCalls).toBe(0);
    const tilted = frame(gl, { cx: 1300, cy: 1300, scale: 0.6, pitch: 1, yaw: 0.4 }, heights);
    const started = performance.now();
    let slices = 0;
    // Overviews of every block first, then what the frame wants.
    while (layer.work!(8, undefined)) slices++;
    for (let pass = 0; pass < 4; pass++) {
      layer.draw(tilted);
      while (layer.work!(8, tilted)) slices++;
    }
    const buildMs = performance.now() - started;
    const draws = () => vi.mocked(gl.drawArrays).mock.calls.length + vi.mocked(gl.drawElements).mock.calls.length;
    const drawCalls = draws();
    layer.draw(tilted);
    const stats = layer.stats!();
    expect(draws() - drawCalls).toBe(stats.drawCalls);
    expect(gl.drawElements).toHaveBeenCalled();
    expect(stats.drawCalls).toBeGreaterThan(0);
    // A frame uploads nothing.
    const uploads = vi.mocked(gl.bufferData).mock.calls.length;
    layer.draw(tilted);
    expect(vi.mocked(gl.bufferData).mock.calls.length).toBe(uploads);
    console.info(
      `world buildings: 9000 houses, ${stats.blocks} blocks drawn, ${stats.drawCalls} draws, ${Math.round(stats.triangles)} triangles, ${(stats.bytes / 1048576).toFixed(1)} MiB, built in ${Math.round(buildMs)} ms over ${slices} slices (longest ${stats.sliceMs.toFixed(1)} ms), draw ${stats.ms.toFixed(2)} ms`,
    );
  });
});

/** A uniform stand over a 2400 m map from (0, 0): field bytes cover, height (x 50 m), needle share. */
function stand(cover: number, height: number, needle: number): TreeInputs {
  const n = 32,
    rgba = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) rgba.set([cover, height, needle, 255], i * 4);
  return { field: { x: 0, y: 0, width: 2400, n, rgba, key: `${cover}-${height}-${needle}` }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.5, water: () => 0, height: () => 20 };
}

describe('world trees', () => {
  it('builds per block exactly the trees the 3D view builds around an eye', () => {
    const inputs = stand(200, 90, 120),
      eye = { x: 1200, y: 1200, forwardX: 0, forwardY: 1, distance: 250 };
    const stream = buildNearTrees(inputs, eye),
      blocks = new Map<string, Float32Array>();
    const started = performance.now();
    let trees = 0,
      count = 0;
    for (let by = Math.floor((1200 - 260) / TREES_BLOCK); by <= Math.floor((1200 + 260) / TREES_BLOCK); by++)
      for (let bx = Math.floor((1200 - 260) / TREES_BLOCK); bx <= Math.floor((1200 + 260) / TREES_BLOCK); bx++) {
        const work = treeBlockSteps(inputs, bx, by);
        let step = work.next();
        while (!step.done) step = work.next();
        const block = step.value.data.subarray(0, step.value.count * TREE_STRIDE);
        trees += block.length / TREE_STRIDE;
        count++;
        for (let i = 0; i < block.length; i += TREE_STRIDE) blocks.set(`${(block[i] + bx * TREES_BLOCK).toFixed(2)},${(block[i + 1] + by * TREES_BLOCK).toFixed(2)}`, block.subarray(i, i + TREE_STRIDE));
      }
    const ms = (performance.now() - started) / count;
    expect(stream.length).toBeGreaterThan(1000 * TREE_STRIDE);
    for (let i = 0; i < stream.length; i += TREE_STRIDE) {
      const found = blocks.get(`${stream[i].toFixed(2)},${stream[i + 1].toFixed(2)}`);
      expect(found).toBeDefined();
      for (let k = 2; k < TREE_STRIDE; k++) expect(found![k]).toBe(stream[i + k]);
    }
    console.info(`world trees: ${count} blocks of ${TREES_BLOCK} m, ${Math.round(trees / count)} trees per block, ${ms.toFixed(1)} ms per block`);
  });

  it('draws coarser lathes as the trees get smaller on screen', () => {
    // The close mesh has a ten-sided stem and crown, the middle has two eight-sided
    // crown rims and a four-sided stem, and the distant silhouette is still six triangles.
    expect(TREE_MESHES.map(mesh => mesh.indices.length / 3)).toEqual([130, 36, 6]);
    for (const [level, mesh] of [bareTreeMesh, bareMiddleMesh, bareDistantMesh].entries()) {
      expect(mesh.indices.length).toBeLessThanOrEqual(TREE_MESHES[level].indices.length);
      expect(Math.max(...mesh.indices)).toBeLessThan(mesh.vertices.length / 4);
      expect(Math.max(...TREE_MESHES[level].indices)).toBeLessThan(TREE_MESHES[level].vertices.length / 4);
    }
    // A small zoom change swaps a few individuals between levels, using the same prefix of the block.
    expect([18, 28, 38].map(treeSolidShare)).toEqual([0, 0.5, 1]);
    expect([64, 88, 112].map(treeCloseShare)).toEqual([0, 0.5, 1]);
  });

  it('keeps the trees around the target whatever the pitch', () => {
    // Match the terrain to the emitted root heights. Increase resolution and scale together
    // so even the shortest trees near the target clear the size cutoff without tightening the view.
    // The 1500 m distance gives the dense stand room under the silhouette budget.
    const heights = new TerrainHeights(new Float32Array(4).fill(20), 2, 2400, 0, 2),
      inputs = stand(220, 180, 120),
      gl = mockGl(),
      layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => heights, distance: () => 1500, shown: () => true, invalidate: () => {} });
    const inner: number[] = [],
      front: number[] = [];
    let clock = 0;
    for (let pitch = 0.3; pitch <= 1.2001; pitch += 0.15) {
      const view = frame(gl, { cx: 1200, cy: 1200, scale: 2, pitch, yaw: 0.2 }, heights, W * 2, H * 2);
      for (let pass = 0; pass < 4; pass++) {
        // The trees stand up over time (TreeRise): the clock runs between the frames.
        (view as { now: number }).now = clock += 100;
        layer.draw(view);
        while (layer.work!(8, view));
      }
      layer.draw(view);
      inner.push(layer.stats!().inner);
      front.push(layer.stats!().front);
    }
    expect(inner[0]).toBeGreaterThan(0);
    for (const count of inner) expect(count).toBe(inner[0]);
    // As the orbit goes down, the trees in front of the eye stay: a low camera stands among them.
    for (const count of front) expect(count).toBeGreaterThan(0);
    console.info(`world trees, pitch 0.3 to 1.2: around the target ${inner.join(' ')}; in front of the eye ${front.join(' ')}`);
  });

  it('draws a tilted frame from the blocks around the target, built once', () => {
    const heights = relief(2400),
      inputs = stand(220, 100, 120),
      gl = mockGl(),
      layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => heights, distance: () => 600, shown: () => true, invalidate: () => {} });
    const view = { cx: 1200, cy: 1400, scale: 8, pitch: 1.1, yaw: 0.3 },
      tilted = frame(gl, view, heights);
    const started = performance.now();
    for (let pass = 0; pass < 8; pass++) {
      layer.draw(tilted);
      while (layer.work!(8, tilted));
    }
    const buildMs = performance.now() - started;
    layer.draw(tilted);
    const stats = layer.stats!();
    expect(stats.drawCalls).toBeGreaterThan(0);
    const built = stats.built;
    expect(built).toBeGreaterThan(0);
    const turned = frame(gl, { ...view, cx: 1230, yaw: 0.9 }, heights);
    // Blocks just entering the frustum can upload their retained placements once.
    layer.draw(turned);
    expect(stats.built).toBe(built);
    // The turn also asks work to fill any new blocks outside the original view.
    while (layer.work!(8, turned));
    const warmed = stats.built;
    const uploads = vi.mocked(gl.bufferData).mock.calls.length;
    for (const pose of [tilted, turned]) {
      layer.draw(pose);
      while (layer.work!(8, pose));
    }
    expect(stats.built).toBe(warmed);
    expect(vi.mocked(gl.bufferData).mock.calls.length).toBe(uploads);
    console.info(
      `world trees: ${stats.blocks} blocks drawn, ${stats.drawCalls} draws, ${stats.instances} trees, ${Math.round(stats.triangles)} triangles (${Math.round(stats.triangles * 3)} vertices), ${(stats.bytes / 1048576).toFixed(1)} MiB, built in ${Math.round(buildMs)} ms (block ${stats.blockMs.toFixed(1)} ms, longest slice ${stats.sliceMs.toFixed(1)} ms), draw ${stats.ms.toFixed(2)} ms`,
    );
  });
});

describe('world buildings by distance', () => {
  /** Builds what a view wants, as the compositor's slices would, then draws it once more for the stats. */
  function settle(layer: ReturnType<typeof createWorldBuildingsLayer>, view: LiveFrame) {
    for (let pass = 0; pass < 6; pass++) {
      layer.draw(view);
      while (layer.work!(8, view));
    }
    layer.draw(view);
    return { ...layer.stats!() };
  }

  it('keeps the default thresholds and haze, extends them together, and retains every far house at maximum depth', () => {
    const heights = relief(40000, 128),
      scene = city3dBuildings(batch(sources(10000, 22, 18900)), { heightAt: rawOf(heights) })!,
      gl = mockGl(),
      layer = createWorldBuildingsLayer(gl, { scene: () => scene, appearance: () => ({ style: 'cartographic', diagnostic: 'none' }), terrain: () => heights, invalidate: () => {} }),
      view = frame(gl, { cx: 20000, cy: 20000, scale: 0.04, pitch: (55 * Math.PI) / 180 }, heights),
      block = grouped(scene, heights)[0];
    expect(buildingTriangleBudget(VIEW_DEPTH_DEFAULT)).toBe(300000);
    expect(buildingTriangleBudget(VIEW_DEPTH_MAX)).toBe(3000000);
    expect(clampViewDepth(NaN)).toBe(VIEW_DEPTH_DEFAULT);
    expect(clampViewDepth(100)).toBe(VIEW_DEPTH_MAX);
    expect(blockLevel(block, 2)).toBe(block.levels);
    expect(blockLevel(block, 2, false, 2)).toBe(4);
    expect(blockLevel(block, 0.001, false, VIEW_DEPTH_MAX)).toBe(4);
    const haze = Math.max(2 * view.camera.distance, 100);
    expect(hazeDistance(view.camera)).toBe(haze);
    const original = settle(layer, view);
    expect(original.triangles).toBe(0);
    setViewDepth(VIEW_DEPTH_MAX);
    expect(hazeDistance(view.camera)).toBe(haze * VIEW_DEPTH_MAX);
    const extended = settle(layer, view);
    // All 10k houses fit the frustum, below the default size cutoff. Each box has at least ten triangles.
    expect(extended.triangles).toBeGreaterThanOrEqual(10000 * 10);
    expect(extended.triangles).toBeLessThanOrEqual(buildingTriangleBudget(VIEW_DEPTH_MAX));
    setViewDepth(VIEW_DEPTH_DEFAULT);
    expect(settle(layer, view).triangles).toBe(original.triangles);
  });

  it('draws a large town as boxes far away, nothing under a pixel, roofs in a turned top view', () => {
    const { heights, gl, createLayer } = overviewTown();
    const layer = createLayer();
    while (layer.work!(8, undefined));
    const views = {
      whole: frame(gl, { cx: 20000, cy: 20000, scale: 0.04, pitch: Math.PI / 4 }, heights),
      town: frame(gl, { cx: 20000, cy: 20000, scale: 0.6, pitch: (55 * Math.PI) / 180 }, heights),
      close: frame(gl, { cx: 20000, cy: 20000, scale: 4, pitch: (70 * Math.PI) / 180 }, heights),
      turned: frame(gl, { cx: 20000, cy: 20000, scale: 2, pitch: 0, yaw: 0.5 }, heights),
    };
    const out: Record<string, { drawCalls: number; triangles: number }> = {};
    for (const [name, view] of Object.entries(views)) out[name] = settle(layer, view);
    console.info(
      `world buildings, 10000 houses on a 40 km map: ${Object.entries(out)
        .map(([name, s]) => `${name} ${s.drawCalls} draws ${Math.round(s.triangles)} triangles`)
        .join(', ')}`,
    );
    expect(out.whole.triangles).toBeLessThan(100000);
    expect(out.whole.drawCalls).toBeLessThan(40);
    expect(out.town.triangles).toBeLessThan(out.close.triangles + 400000);
    // A turned top view is a tilted frame at rise 0: the houses lie as roofs on the flat terrain, never missing.
    expect(views.turned.camera.tilted).toBe(true);
    expect(views.turned.camera.rise).toBe(0);
    expect(out.turned.drawCalls).toBeGreaterThan(0);
  });
});

describe('world trees and water', () => {
  it('keeps trees off the drawn channel only, not off its banks', async () => {
    const { riverCover } = await import('../src/render/world/treesWater');
    // A 6 m river along y = 100, from x = 0 to 400.
    const cover = riverCover(new Float32Array([0, 100, 400, 100, 6, 6, 0, 0, 1]));
    expect(cover(200, 100)).toBe(true);
    expect(cover(200, 102.9)).toBe(true);
    expect(cover(200, 103.5)).toBe(false);
    expect(cover(200, 112)).toBe(false);
    expect(cover(450, 100)).toBe(false);
  });
});

describe('world trees cost', () => {
  it('stays bounded by the tree distance, not by the view', () => {
    const heights = relief(2400),
      inputs = stand(235, 110, 120),
      rows: string[] = [],
      out: Record<string, number> = {};
    for (const distance of [600, 1000, 1500]) {
      const gl = mockGl(),
        layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => heights, distance: () => distance, shown: () => true, invalidate: () => {} });
      const views = {
        close: { cx: 1200, cy: 1200, scale: 12, pitch: (70 * Math.PI) / 180, yaw: 0.3 },
        mid: { cx: 1200, cy: 1200, scale: 1, pitch: (55 * Math.PI) / 180, yaw: 0.3 },
        town: { cx: 1200, cy: 1200, scale: 0.3, pitch: Math.PI / 4, yaw: 0.3 },
        low: { cx: 1200, cy: 1200, scale: 2, pitch: 1.2, yaw: 0.3 },
      };
      for (const [name, v] of Object.entries(views)) {
        const view = frame(gl, v, heights);
        for (let pass = 0; pass < 6; pass++) {
          layer.draw(view);
          while (layer.work!(8, view));
        }
        layer.draw(view);
        const s = layer.stats!();
        out[`${name}@${distance}`] = s.triangles;
        rows.push(`${name}@${distance}: ${s.drawCalls} draws, ${s.instances} trees, ${Math.round(s.triangles / 1000)}k triangles (coarser ${s.coarser.toFixed(1)}, thinner ${s.thinner.toFixed(1)})`);
      }
    }
    console.info(`world trees cost: ${rows.join('; ')}`);
    for (const view of ['close', 'mid', 'town', 'low']) expect(out[`${view}@600`]).toBeLessThan(300000);
  });
});

describe('optional layer diagnostics', () => {
  it('keeps coarse-tile ages across consecutive top frames and tilted frames', () => {
    const stats: LiveLayerStats = { drawCalls: 0, triangles: 0, ms: 0 },
      diagnostics = new GroundDiagnostics(stats);
    diagnostics.ancestor(1, 10);
    diagnostics.topFrame(10);
    expect([stats.otherTier, stats.coarseAgeMs]).toEqual([1, 0]);
    diagnostics.ancestor(1, 50);
    diagnostics.ancestor(2, 50);
    diagnostics.topFrame(50);
    expect([stats.otherTier, stats.coarseAgeMs]).toEqual([2, 40]);
    diagnostics.tiltedFrame(3, 4);
    expect([stats.otherTier, stats.drapeOtherTier, stats.coarseAgeMs]).toEqual([3, 4, 40]);
    diagnostics.ancestor(1, 100);
    diagnostics.topFrame(100);
    expect([stats.otherTier, stats.coarseAgeMs]).toEqual([1, 90]);
    diagnostics.topFrame(120);
    expect([stats.otherTier, stats.coarseAgeMs]).toEqual([0, 0]);
  });

  it('enables all fields for committed test-mode probes and allows an explicit override', () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('location', { search: '?test=1' });
    expect(layerDiagnosticsEnabled()).toBe(true);
    vi.stubGlobal('__muLayerDiagnostics', false);
    expect(layerDiagnosticsEnabled()).toBe(false);
    vi.stubGlobal('location', { search: '' });
    vi.stubGlobal('__muLayerDiagnostics', true);
    expect(layerDiagnosticsEnabled()).toBe(true);
  });

  it('draws identical buildings and trees with detailed probes enabled or disabled', () => {
    const heights = relief(2400),
      scene = town(64, heights),
      inputs = stand(100, 90, 120);
    const samples = [false, true].map(enabled => {
      vi.stubGlobal('__muLayerDiagnostics', enabled);
      const gl = mockGl(),
        view = frame(gl, { cx: 700, cy: 700, scale: 8, pitch: 1, yaw: 0.2 }, heights);
      const buildings = createWorldBuildingsLayer(gl, { scene: () => scene, appearance: () => ({ style: 'cartographic', diagnostic: 'none' }), terrain: () => heights, invalidate: () => {} });
      const trees = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => heights, distance: () => 600, shown: () => true, invalidate: () => {} });
      for (const layer of [buildings, trees]) {
        for (let pass = 0; pass < 3; pass++) {
          layer.draw(view);
          while (layer.work!(Infinity, view));
        }
        layer.draw(view);
        expect('sliceMs' in layer.stats!()).toBe(enabled);
      }
      const count = (s: LiveLayerStats) => [s.drawCalls, s.triangles, s.bytes, s.instances];
      return {
        buildings: count(buildings.stats!()),
        trees: count(trees.stats!()),
        draws: vi.mocked(gl.drawArrays).mock.calls.map(call => call.slice(1)),
        indexed: vi.mocked(gl.drawElements).mock.calls.map(([, n, type, offset]) => [n, type === gl.UNSIGNED_SHORT, offset]),
        instances: vi.mocked(gl.drawElementsInstanced).mock.calls.map(([, n, , offset, instances]) => [n, offset, instances]),
      };
    });
    expect(samples[0]).toEqual(samples[1]);
    expect(samples[0].buildings[0]).toBeGreaterThan(0);
    expect(samples[0].trees[0]).toBeGreaterThan(0);
  });
});

describe('building level cache', () => {
  it('pauses offscreen uploads while the visible meshes fill the budget and resumes when it grows', () => {
    let budget = 1;
    const heights = relief(2400),
      scene = town(9, heights, 130),
      cache = new BuildingBlockCache(mockGl(), () => budget),
      paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes()),
      seat = worldSeat(heights, heights.exaggeration);
    cache.setBlocks(grouped(scene, heights));
    const [visible, offscreen] = cache.slots;
    visible.seen = 1;
    visible.need = 4;
    cache.work(Infinity, 1, paint, seat, vi.fn(), false);
    expect(visible.levels[2]).toBeDefined();
    budget = cache.bytes;
    cache.work(Infinity, 1, paint, seat, vi.fn());
    expect(offscreen.levels.some(Boolean)).toBe(false);
    budget = 96 * 1024 * 1024;
    cache.work(Infinity, 1, paint, seat, vi.fn());
    expect(offscreen.levels.at(-1)).toBeDefined();
    cache.clear();
  });

  it('builds the levels the top view requests and defers the off-screen overview', () => {
    const heights = relief(2400),
      scene = town(9, heights, 130),
      cache = new BuildingBlockCache(mockGl(), () => undefined),
      paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes()),
      seat = worldSeat(heights, heights.exaggeration);
    cache.setBlocks(grouped(scene, heights));
    const [visible, offscreen] = cache.slots;
    visible.seen = 1;
    visible.need = 4;
    const built = vi.fn();
    expect(cache.work(Infinity, 1, paint, seat, built, false)).toBe(false);
    expect(built).toHaveBeenCalledOnce();
    expect(visible.levels[2]).toBeDefined();
    expect(offscreen.levels.some(Boolean)).toBe(false);
    cache.work(Infinity, 1, paint, seat, built);
    expect(offscreen.levels.at(-1)).toBeDefined();
  });

  it('uploads the same cell draws and vertex attributes across multiple mesh parts', () => {
    const heights = relief(2400),
      scene = town(80, heights, 12);
    const block = grouped(scene, heights)[0],
      gl = mockGl();
    const cache = new BuildingBlockCache(gl, () => undefined);
    const paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes());
    const seat = worldSeat(heights, heights.exaggeration);
    cache.setBlocks([block]);
    cache.work(Infinity, 0, paint, seat, () => {});
    const levelIndex = block.levels - 1;
    const level = cache.slots[0].levels[levelIndex]!;
    expect(level.indexBytes).toBe(2);
    const attributes = new Float32Array(level.vertices * BUILDING_STRIDE),
      indices = new Uint16Array(level.vertices);
    const uploads = vi.mocked(gl.bufferSubData).mock.calls as unknown as [number, number, Float32Array | Uint16Array, number?, number?][];
    for (const [target, offset, source, start = 0, length = source.length] of uploads) {
      if (target === gl.ARRAY_BUFFER) attributes.set(source.subarray(start, start + length), offset / 4);
      else if (target === gl.ELEMENT_ARRAY_BUFFER) indices.set(source.subarray(start, start + length), offset / 2);
    }
    const reconstructed = new Float32Array(attributes.length);
    for (let i = 0; i < level.vertices; i++) {
      const at = indices[i] * BUILDING_STRIDE;
      reconstructed.set(attributes.subarray(at, at + BUILDING_STRIDE), i * BUILDING_STRIDE);
    }
    const original = new Float32Array(attributes.length);
    let written = 0;
    for (let cell = 0; cell < block.cells.length - 1; cell++) {
      expect(level.cellFirst[cell]).toBe(written / BUILDING_STRIDE);
      for (let from = block.cells[cell]; from < block.cells[cell + 1]; from += 8) {
        const data = blockPart(block, levelIndex, paint, seat, from, Math.min(from + 8, block.cells[cell + 1]));
        original.set(data, written);
        written += data.length;
      }
    }
    expect(written).toBe(original.length);
    expect(level.bytes).toBeLessThan(original.byteLength);
    expect(new Uint32Array(reconstructed.buffer)).toEqual(new Uint32Array(original.buffer));
  });

  it('preserves every vertex bit and triangle in meshes with signed zeros, different face paints and multiple slices', () => {
    const a = [1, 2, 3, 1, 0, 0, 0.25, 0.5, 0.75, 20];
    const b = [...a],
      c = [...a],
      hard = [...a],
      seam = [...a],
      raised = [...a];
    b[0] = 2;
    c[2] = 0;
    hard[4] = -0;
    seam[6] = 0.5;
    raised[9] = 21;
    const source = new Float32Array([...a, ...b, ...c, ...c, ...b, ...a, ...hard, ...seam, ...raised]);
    const words = new Uint32Array(source.buffer);
    for (const base of [0, 65534, 70000]) {
      const part = indexBuildingPart(source.slice(), base);
      const compact = new Uint32Array(part.data.buffer);
      expect(part.unique).toBeLessThan(part.indices.length);
      for (let i = 0; i < part.indices.length; i++) {
        const from = (part.indices[i] - base) * BUILDING_STRIDE;
        expect(compact.slice(from, from + BUILDING_STRIDE)).toEqual(words.slice(i * BUILDING_STRIDE, (i + 1) * BUILDING_STRIDE));
      }
      expect(new Uint32Array(expandBuildingPart(part).buffer)).toEqual(words);
    }
  });

  it('builds the finer level of a block in view between short runs of neighbourhood boxes', () => {
    const heights = relief(2400),
      scene = town(16, heights, 300),
      gl = mockGl(),
      cache = new BuildingBlockCache(gl, () => undefined),
      paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes()),
      seat = worldSeat(heights, heights.exaggeration);
    cache.setBlocks(grouped(scene, heights));
    const [visible, ...around] = cache.slots;
    expect(around.length).toBeGreaterThan(8);
    visible.seen = 1;
    visible.need = 4;
    cache.requested([visible], 1, 1);
    expect(cache.work(Infinity, 1, paint, seat, () => {})).toBe(false);
    const made = vi.mocked(gl.createVertexArray).mock.results.map(result => result.value),
      order = (slot: (typeof cache.slots)[number], level: number) => made.indexOf(slot.levels.at(level)!.vao);
    const detail = order(visible, 2),
      boxesFirst = around.filter(slot => order(slot, -1) < detail).length;
    // The boxes of the block in view first, a few of its neighbours', its detail, then the rest of the neighbourhood.
    expect(order(visible, -1)).toBeLessThan(detail);
    expect(boxesFirst).toBeGreaterThan(0);
    expect(boxesFirst).toBeLessThanOrEqual(4);
    expect(around.every(slot => slot.levels.at(-1))).toBe(true);
  });

  it('submits to the house shadows every triangle with a vertex facing up, cell by cell, and no other', () => {
    const heights = relief(2400),
      scene = town(80, heights, 12),
      block = grouped(scene, heights)[0],
      gl = mockGl(),
      cache = new BuildingBlockCache(gl, () => undefined),
      paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes()),
      seat = worldSeat(heights, heights.exaggeration);
    cache.setBlocks([block]);
    cache.work(Infinity, 0, paint, seat, () => {});
    const levelIndex = block.levels - 1,
      level = cache.slots[0].levels[levelIndex]!,
      shadow = level.shadow!;
    expect(level.indexBytes).toBe(2);
    // The level's indices as uploaded, and the shadow list (the one element array specified with its data).
    const indices = new Uint16Array(level.vertices);
    for (const [target, offset, source] of vi.mocked(gl.bufferSubData).mock.calls as unknown as [number, number, Uint16Array][]) if (target === gl.ELEMENT_ARRAY_BUFFER) indices.set(source, offset / 2);
    const lists = vi.mocked(gl.bufferData).mock.calls.filter(([target, data]) => target === gl.ELEMENT_ARRAY_BUFFER && ArrayBuffer.isView(data));
    expect(lists).toHaveLength(1);
    const listed = Array.from(lists[0][1] as unknown as Uint16Array);
    // Every triangle of the original order with a vertex normal up (the shader keeps those over 0.05), per cell.
    const expected: number[] = [],
      first = [0];
    let refs = 0,
      kept = 0;
    for (let cell = 0; cell < block.cells.length - 1; cell++) {
      for (let from = block.cells[cell]; from < block.cells[cell + 1]; from += 8) {
        const data = blockPart(block, levelIndex, paint, seat, from, Math.min(from + 8, block.cells[cell + 1]));
        const up = (v: number) => data[v * BUILDING_STRIDE + 4] / Math.hypot(data[v * BUILDING_STRIDE + 3], data[v * BUILDING_STRIDE + 4], data[v * BUILDING_STRIDE + 5]);
        for (let t = 0; t < data.length / BUILDING_STRIDE; t += 3) {
          const most = Math.max(up(t), up(t + 1), up(t + 2));
          if (most > 0.05) kept++;
          if (most > 0.04) expected.push(refs + t, refs + t + 1, refs + t + 2);
        }
        refs += data.length / BUILDING_STRIDE;
      }
      first.push(expected.length);
    }
    expect(refs).toBe(level.vertices);
    expect(kept).toBeGreaterThan(0);
    expect(expected.length).toBeGreaterThanOrEqual(kept * 3);
    expect(expected.length).toBeLessThan(level.vertices);
    expect(shadow.vertices).toBe(expected.length);
    expect(Array.from(shadow.cellFirst)).toEqual(first);
    expect(listed).toEqual(expected.map(ref => indices[ref]));
  });

  it('charges built geometry to the context ledger once, through adoption, until it is deleted', () => {
    const heights = relief(2400),
      scene = town(9, heights, 130),
      blocks = grouped(scene, heights),
      gl = mockGl(),
      ledger = gpuContext(gl).ledger,
      paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes()),
      seat = worldSeat(heights, heights.exaggeration),
      cache = new BuildingBlockCache(gl, () => undefined);
    const charged = (owner: string) => ledger.stats().owners[owner]?.bytes ?? 0;
    cache.setBlocks(blocks);
    expect(cache.work(Infinity, 0, paint, seat, () => {})).toBe(false);
    expect(cache.bytes).toBeGreaterThan(0);
    expect(charged('buildings:levels')).toBe(cache.bytes);
    expect(charged('buildings:uploads')).toBe(0);
    const next = new BuildingBlockCache(gl, () => undefined);
    expect(next.adoptBlocks(blocks, cache, () => true)).toBe(blocks.length);
    expect(charged('buildings:levels')).toBe(next.bytes);
    next.clear();
    expect(charged('buildings:levels')).toBe(0);
  });

  it('keeps a block when the shaped ground moved elsewhere in its tile, and builds it again when it moved under it', () => {
    const heights = relief(2400),
      scene = town(9, heights, 130),
      blocks = grouped(scene, heights),
      paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes()),
      cacheOf = () => new BuildingBlockCache(mockGl(), () => undefined, undefined, heights),
      moved = (from: GroundShape | undefined, i: number, j: number): GroundShape => {
        const shape = from ? GroundShape.from(from) : new GroundShape(2400);
        shape.level(i, j, 2);
        return shape;
      },
      { minX, minY } = blocks[0],
      tile = (at: number) => Math.floor(at / SHAPE_BLOCK),
      key = tile(minY) * Math.ceil(2400 / SHAPE_BLOCK) + tile(minX);
    // Every node of the tile exists from the start; the far corner of the tile, or the block's own corner, moves.
    heights.shape = moved(undefined, tile(minX) * 128 + 1, tile(minY) * 128 + 1);
    const cache = cacheOf();
    cache.setBlocks([blocks[0]]);
    expect(cache.work(Infinity, 0, paint, worldSeat(heights, heights.exaggeration, cache.sampledGround), () => {})).toBe(false);
    const count = cache.slots[0].levels.filter(Boolean).length;
    expect(count).toBeGreaterThan(0);
    for (const level of cache.slots[0].levels) if (level) level.groundTiles = new Map([[key, heights.shape.ground[0]]]);
    heights.shape = moved(heights.shape, tile(minX) * 128 + 2, tile(minY) * 128 + 2);
    const elsewhere = cacheOf();
    elsewhere.adoptBlocks([blocks[0]], cache, () => true);
    expect(minX - tile(minX) * SHAPE_BLOCK).toBeGreaterThan(10);
    expect(elsewhere.slots[0].levels.filter(Boolean)).toHaveLength(count);
    heights.shape = moved(heights.shape, Math.ceil(minX / 2) + 1, Math.ceil(minY / 2) + 1);
    const under = cacheOf();
    under.adoptBlocks([blocks[0]], elsewhere, () => true);
    expect(under.slots[0].levels.some(Boolean)).toBe(false);
  });

  it('protects the current draw tick and stops background rebuilding after an eviction', () => {
    const heights = relief(2400),
      scene = town(4, heights),
      gl = mockGl(),
      cache = new BuildingBlockCache(gl, () => 1);
    const blocks = grouped(scene, heights),
      paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none' }, new TownAltitudes()),
      seat = worldSeat(heights, heights.exaggeration);
    cache.setBlocks(blocks);
    expect(cache.work(Infinity, 0, paint, seat, () => {})).toBe(false);
    expect(cache.bytes).toBeGreaterThan(1);
    const uploads = vi.mocked(gl.bufferSubData).mock.calls.length;
    expect(cache.work(Infinity, 1, paint, seat, () => {})).toBe(false);
    expect(cache.bytes).toBe(0);
    expect(cache.work(Infinity, 2, paint, seat, () => {})).toBe(false);
    expect(vi.mocked(gl.bufferSubData).mock.calls.length).toBe(uploads);
    // A visible request still builds after spilling; its draw tick protects the resulting level.
    const slot = cache.slots[0];
    slot.need = 4;
    slot.seen = 2;
    const built = vi.fn();
    expect(cache.work(Infinity, 2, paint, seat, built)).toBe(false);
    expect(built).toHaveBeenCalledOnce();
    expect(slot.levels[2]).toBeDefined();
    const deletes = vi.mocked(gl.deleteBuffer).mock.calls.length;
    cache.contextLost();
    expect(cache.bytes).toBe(0);
    expect(slot.levels.every(level => !level)).toBe(true);
    expect(vi.mocked(gl.deleteBuffer).mock.calls.length).toBe(deletes);
  });
});

describe('world buildings hold', () => {
  it('clears every cache a held presentation keeps when scene changes follow each other before a complete set', () => {
    const heights = relief(4000),
      gl = mockGl(),
      scenes = [0, 1, 2].map(() => town(400, heights, 22));
    let scene = scenes[0];
    const adopt = vi.spyOn(BuildingBlockCache.prototype, 'adoptBlocks');
    try {
      const layer = createWorldBuildingsLayer(gl, { scene: () => scene, appearance: () => ({ style: 'cartographic', diagnostic: 'none' }), terrain: () => heights, invalidate: () => {} });
      const tilted = frame(gl, { cx: 520, cy: 520, scale: 0.6, pitch: 1, yaw: 0.4 }, heights);
      const settle = () => {
        for (let pass = 0; pass < 6; pass++) {
          layer.draw(tilted);
          while (layer.work!(8, tilted));
        }
      };
      settle();
      expect(layer.stats!().drawCalls).toBeGreaterThan(0);
      // Two local edits (new houses each time), the second adopted before the first has drawn a complete set.
      for (const next of scenes.slice(1)) {
        scene = next;
        while (layer.work!(8, tilted));
      }
      const previous = adopt.mock.calls.map(call => call[1]);
      // Both adoptions kept the levels they did not take for the held presentation.
      expect(adopt.mock.calls.map(call => call[3])).toEqual([false, false]);
      expect(previous[0].slots.length).toBeGreaterThan(0);
      settle();
      // The new scene drew a complete set: the hold ended and released both previous caches.
      for (const cache of previous) {
        expect(cache.slots).toHaveLength(0);
        expect(cache.bytes).toBe(0);
      }
      layer.dispose();
    } finally {
      adopt.mockRestore();
    }
  });
});
