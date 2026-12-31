import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Surface } from '../../rust/bridge/housesContract';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { silhouetteBuilding } from '../src/render/city3d/silhouette';
import { city3dBridges } from '../src/render/city3d/bridges';
import { wallPiece, WallMesh } from '../src/render/city3d/wallGeometry';
import { moatDecks } from '../src/render/city3dMoat';
import type { Building3dVisual } from '../src/render/urbanBuildingGeometry';
import { WALK_EYE_HEIGHT } from '../src/render/world/camera';
import { TerrainHeights } from '../src/render/world/heights';
import { moveFreeEye } from '../src/render/world/navigation';
import { Terrain3dCollisions, WALK_RADIUS } from '../src/render/world/terrain3dCollisions';
import { createViewerNavigation } from '../src/ui/viewerNavigation';

const footprint: Surface = [
  {
    outer: [
      { x: 100, y: 100 },
      { x: 110, y: 100 },
      { x: 110, y: 110 },
      { x: 100, y: 110 },
    ],
    holes: [],
  },
];
const house = silhouetteBuilding(
  { id: 'house', recipe_id: 'silhouette', ground_z_m: 20, footprint, roof_footprint: footprint, volumes: [], circulation: [], entrance: footprint[0].outer[0], useful_area_m2: 0, domestic_units: 1, culture: { culture: 'european-organic' } } as unknown as PlacedBuilding,
  () => 20,
);
const relief = new TerrainHeights(new Float32Array(4).fill(20), 2, 1000, 0, 3);

describe('single camera walk collisions', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('stands on the rendered bridge strips from bank to bank, including a stationary camera and a replaced span', () => {
    const [bridge] = city3dBridges(
      [
        {
          path: [
            { x: 96, y: 120 },
            { x: 144, y: 120 },
          ],
          widths: [4],
          role: 'bridge',
        },
      ],
      () => 20,
    );
    const collisions = new Terrain3dCollisions({ buildings: [bridge] }, relief, relief.exaggeration);
    const nav = createViewerNavigation(
      () => true,
      () => {},
    );
    nav.setRelief(() => relief);
    nav.setWalkCollisions(() => collisions);
    nav.setView({ cx: 96, cy: 120, scale: 4, pitch: 1, yaw: Math.PI / 2 });
    nav.setNavigation('walk');
    const road = 60 + WALK_EYE_HEIGHT;
    expect(nav.camera.eye).toBeCloseTo(road + 0.12);
    nav.stride(1, 0, 2);
    // 48 m span with 0.6 m camber. Terrain x3, road thickness unchanged.
    expect(nav.camera.eye).toBeCloseTo(road + 0.72);
    expect(collisions.walkHeight(120, 122.2, 60)).toBeCloseTo(60.72); // below the parapet
    expect(collisions.walkHeight(120, 122.5, 60)).toBe(60);
    expect(collisions.solid(120, 120, 60, 62)).toBe(false);
    const end = moveFreeEye(nav.camera, 'walk', 1, 0, 0, 2, false, relief, collisions);
    expect(end.eye).toBeCloseTo(road + 0.12);
    expect(moveFreeEye(end, 'walk', 1, 0, 0, 0.2, false, relief, collisions).eye).toBeCloseTo(road);
    collisions.replace({ ...bridge, volumes: [] });
    expect(nav.camera.eye).toBeCloseTo(road);
  });

  it('stands on a moat span above the cut without taking the height of the raised rails', () => {
    const mesh = new WallMesh();
    const crossing = {
      kind: 'bridge',
      run: 0,
      path: [
        { x: 10, y: 30 },
        { x: 42, y: 30 },
      ],
      half_width_m: 2,
    };
    moatDecks(
      { form: 'dry', crossings: [crossing] },
      () => 10,
      (...args) => mesh.prism(...args),
      'stone',
      'stone',
    );
    const bridge = wallPiece('city3d-wall:0:0:moat-bridge', 'gate', mesh, 'stone')!;
    const land = { width: 100, low: 18, high: 30, heightAt: () => 18, groundAt: () => 30 };
    const collisions = new Terrain3dCollisions({ buildings: [bridge] }, land, 3);
    expect(collisions.walkHeight(26, 30, 18)).toBeCloseTo(30.3);
    expect(collisions.walkHeight(26, 32.2, 18)).toBeCloseTo(30.3);
    expect(collisions.walkHeight(26, 33, 18)).toBe(18);
  });

  it('uses the wet causeway across a depression but leaves the ground and flight path outside the road alone', () => {
    const bed = (x: number) => (x > 100 && x < 140 ? 3 : 10);
    const water = (x: number) => (x > 100 && x < 140 ? 8 : NaN);
    const buildings = city3dBridges(
      [
        {
          path: [
            { x: 90, y: 80 },
            { x: 150, y: 80 },
          ],
          widths: [5],
          role: 'causeway',
        },
      ],
      bed,
      water,
    );
    const land = { width: 1000, low: 3, high: 10, heightAt: bed };
    const collisions = new Terrain3dCollisions({ buildings }, land);
    const view = { cx: 120, cy: 80, scale: 4, pitch: Math.PI / 2, yaw: 0, eye: 6 };
    expect(moveFreeEye(view, 'walk', 0, 0, 0, 0, false, land, collisions).eye).toBeCloseTo(10.12 + WALK_EYE_HEIGHT);
    expect(moveFreeEye(view, 'fly', 0, 0, 0, 0, false, land, collisions).eye).toBe(6);
    expect(collisions.walkHeight(120, 83, 3)).toBe(3);
  });

  it('stops wheel/touch strides, slides on held keys and stops the same eye flying into a house', () => {
    const collisions = new Terrain3dCollisions({ buildings: [house] }, relief, relief.exaggeration);
    const nav = createViewerNavigation(
      () => true,
      () => {},
    );
    nav.resize(800, 600);
    nav.setRelief(() => relief);
    const index = vi.fn(() => collisions);
    nav.setWalkCollisions(index);
    nav.setView({ cx: 95, cy: 104, scale: 4, pitch: 1, yaw: Math.PI / 2 });
    nav.setNavigation('walk');
    nav.stride(1, 0, 0.5);
    expect(nav.camera.cx).toBeCloseTo(100 - WALK_RADIUS, 4);
    expect(nav.camera.eye).toBeCloseTo(60 + WALK_EYE_HEIGHT);
    // A diagonal held key retains the tangent along the facade.
    nav.setView({ ...nav.camera, yaw: 0 });
    vi.spyOn(performance, 'now').mockReturnValue(0);
    nav.hold({ code: 'KeyD' } as KeyboardEvent);
    nav.hold({ code: 'KeyS' } as KeyboardEvent);
    nav.step(50);
    expect(nav.camera.cx).toBeCloseTo(100 - WALK_RADIUS, 4);
    expect(nav.camera.cy).toBeGreaterThan(104.4);
    nav.releaseAll();
    const reads = index.mock.calls.length;
    nav.setNavigation('fly');
    nav.setView({ ...nav.camera, yaw: Math.PI / 2, pitch: Math.PI / 2 });
    nav.stride(1, 0, 0.1);
    // A flyer's body meets the same facade.
    expect(nav.camera.cx).toBeCloseTo(100 - WALK_RADIUS, 4);
    expect(index.mock.calls.length).toBeGreaterThan(reads);
  });

  it('recovers on entering walk inside a house and reads a replacement town index', () => {
    let collisions: Terrain3dCollisions | undefined = new Terrain3dCollisions({ buildings: [house] }, relief, relief.exaggeration);
    const nav = createViewerNavigation(
      () => true,
      () => {},
    );
    nav.setRelief(() => relief);
    nav.setWalkCollisions(() => collisions);
    nav.setView({ cx: 101, cy: 105, scale: 4, pitch: 1, yaw: Math.PI / 2 });
    nav.setNavigation('walk');
    expect(nav.camera.cx).toBeCloseTo(100 - WALK_RADIUS, 4);
    collisions = undefined;
    nav.stride(1, 0, 0.5);
    expect(nav.camera.cx).toBeCloseTo(106 - WALK_RADIUS, 4);
  });

  it('seats fortification solids on exaggerated terrain while keeping an elevated gate lintel passable', () => {
    const solid = (low: number): Building3dVisual => ({ ...house, id: 'city3d-wall:gate', recipe_id: 'city3d-wall', walkSolids: [{ footprint, z_min_m: low, z_max_m: 30 }] });
    const view = { cx: 95, cy: 105, scale: 4, pitch: Math.PI / 2, yaw: Math.PI / 2, eye: 60 + WALK_EYE_HEIGHT };
    const gate = new Terrain3dCollisions({ buildings: [solid(24)] }, relief, relief.exaggeration);
    expect(moveFreeEye(view, 'walk', 1, 0, 0, 1, false, relief, gate).cx).toBeCloseTo(107);
    const wall = new Terrain3dCollisions({ buildings: [solid(19)] }, relief, relief.exaggeration);
    expect(moveFreeEye(view, 'walk', 1, 0, 0, 1, false, relief, wall).cx).toBeCloseTo(100 - WALK_RADIUS, 4);
    const out: [number, number] = [0, 0];
    expect(wall.move(95, 105, 12, 0, undefined, 1, out)).toBe(out);
  });

  it('stops a walker at a yard fence but not in its gate, and a flyer at a wall he does not clear', () => {
    const run = (y0: number, y1: number) => ({
      kind: 'boards',
      points: [
        { x: 100, y: y0, g: 0 },
        { x: 100, y: y1, g: 0 },
      ],
      height: 1,
      half: 0.05,
      side: '',
      cap: '',
    });
    const yard = { ...house, id: 'yard:1', recipe_id: 'city3d-yard', ground_z_m: 0, yard: {}, boundary: { lines: [run(90, 100), run(102, 112)] } } as unknown as Building3dVisual;
    const fences = new Terrain3dCollisions({ buildings: [yard] });
    const walker = { cx: 95, cy: 95, scale: 4, pitch: Math.PI / 2, yaw: Math.PI / 2, eye: WALK_EYE_HEIGHT };
    expect(moveFreeEye(walker, 'walk', 1, 0, 0, 1, false, undefined, fences).cx).toBeCloseTo(100 - 0.05 - WALK_RADIUS, 4);
    expect(moveFreeEye({ ...walker, cy: 101 }, 'walk', 1, 0, 0, 1, false, undefined, fences).cx).toBeCloseTo(107);
    const block = new Terrain3dCollisions({ buildings: [{ ...house, id: 'city3d-wall:block', recipe_id: 'city3d-wall', walkSolids: [{ footprint, z_min_m: 0, z_max_m: 6 }] }] });
    const flyer = { cx: 95, cy: 105, scale: 4, pitch: Math.PI / 2, yaw: Math.PI / 2 };
    expect(moveFreeEye({ ...flyer, eye: 3 }, 'fly', 1, 0, 0, 0.25, false, undefined, block).cx).toBeCloseTo(100 - WALK_RADIUS, 4);
    expect(moveFreeEye({ ...flyer, eye: 8 }, 'fly', 1, 0, 0, 0.25, false, undefined, block).cx).toBeGreaterThan(109);
  });
});
