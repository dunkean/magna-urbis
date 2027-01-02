import { describe, expect, it } from 'vitest';
import { applyBuildingEdits, buildingSignature, type BuildingEdit } from '../src/v2/edits';
import { changedSceneBuildings, copyBuildingId, editedNativeCities, transformPlacedBuilding, standInPlacedBuilding, withoutPieces } from '../src/v2/nativeSceneEdits';
import { localOccupationRegions } from '../src/v2/localEditRegion';
import { city3dScene } from '../src/render/city3d/scene';
import type { UrbanBuilding, World } from '../src/gen/types';
import type { PlacedBuilding, PlacementBatch } from '../../rust/bridge/urbanArchitecture';
import type { RustTownSnapshot } from '../src/v2/rustUrban';
import type { MassingPiece } from '../src/render/cityMassing';
import { patchedPiece, plainRoof } from '../src/v2/plainMassing';

const square = (x: number, y: number, s = 10) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];
/** A native building with a detailed roof mesh, one volume and a retained plan, all in world space. */
function placed(id: string, x: number): PlacedBuilding {
  const ring = square(x, 0);
  return {
    id,
    parcel_id: `p-${id}`,
    function: 'domestic',
    culture: { culture: 'west', pack: 'west', mode: 'historical', borrowing: null },
    recipe_id: 'row-house',
    variant_id: 'v1',
    transform: { origin: { x: x + 5, y: 5 }, orientation_deg: 0 },
    ground_z_m: 3,
    footprint: [{ outer: ring, holes: [] }],
    roof_footprint: [{ outer: ring, holes: [] }],
    courtyards: [],
    circulation: [],
    entrance: { x: x + 5, y: 0 },
    access_id: 'a',
    volumes: [{ id: `${id}-v`, footprint: [{ outer: ring, holes: [] }], levels: [], z_m: 3, wall_height_m: 6, roof_height_m: 3, roof_mesh: { vertices: ring.map(p => ({ ...p, z: 9 })), faces: [{ vertices: [0, 1, 2], normal: [1, 0, 0], material: 'tile', kind: 'pitch' }] } }],
    useful_area_m2: 80,
    domestic_units: 1,
    structural_features: [],
    simplification: 'architectural_plan',
    diagnostics: [],
    resolved: { opaque: { x: x, y: 0 } },
  } as unknown as PlacedBuilding;
}
const project = (b: PlacedBuilding): UrbanBuilding => ({ poly: b.footprint[0].outer, kind: 'house', storeys: 2, roof: 'gable', nativeId: b.id }) as UrbanBuilding;

function nativeTown(buildings: PlacedBuilding[]): { world: World; scene: PlacementBatch } {
  const scene: PlacementBatch = { schema_version: '1', generator_version: 'architectural-plans-2', buildings, refusals: [], open_spaces: [] };
  const snapshot = { stage: 'buildings', layouts: [{}], scene } as unknown as RustTownSnapshot;
  const world = { urban: { buildings: buildings.map(project), parcels: [] }, settlements: [{ key: 'main', main: true }], debug: { v2RustCities: { main: snapshot } } } as unknown as World;
  return { world, scene };
}
const edit = (b: UrbanBuilding, index: number, extra: Partial<BuildingEdit>): BuildingEdit => ({ type: 'building', settlement: 'main', index, nativeId: (b as UrbanBuilding & { nativeId?: string }).nativeId, signature: buildingSignature(b), patch: {}, ...extra });
const shownScene = (world: World): PlacementBatch => {
  const records = world.debug!.v2RustCities as Record<string, RustTownSnapshot>;
  return editedNativeCities(world, Object.values(records), records)[0].scene!;
};

describe('native 3D scene follows building edits', () => {
  it('carries the street wall and the own plan of a home along with it', () => {
    const house = placed('h', 0),
      ring = square(0, 0);
    Object.assign(house, {
      programme: {
        massing: [
          {
            floors: 2,
            eave_m: 6,
            rise_m: 3,
            roof: 'gable',
            front: { edge: [0, 0, 10, 0], type: 'diele', who: 'merchant', floors: 2, ground: 3.2, storey: 2.8, oriel: [5, 1, 1], stacks: [[5, 5]] },
            volumes: [{ ring: ring.map(p => [p.x, p.y]), eave_m: 6, rise_m: 3, roof: 'gable', plan: { kind: 'round', matter: 'earth', place: [5, 5, 0] } }],
          },
        ],
      },
    });
    const shown = (stretch?: { along: number; across: number; axis: number }) =>
      (transformPlacedBuilding(house, { dx: 20, dy: 0, angle: 90, ...(stretch && { stretch }) }, { x: 5, y: 5 }) as unknown as { programme: { massing: { front: { edge: number[]; oriel: number[]; type: string }; volumes: { plan: { place: number[]; size?: number[] } }[] }[] } })
        .programme.massing[0];
    const turned = shown(),
      near = (got: number[], want: number[]) => want.forEach((value, i) => expect(got[i]).toBeCloseTo(value, 6));
    expect(turned.front.type).toBe('diele');
    near(turned.front.edge, [30, 0, 30, 10]);
    near(turned.volumes[0].plan.place, [25, 5, Math.PI / 2]);
    const wider = shown({ along: 1.5, across: 1, axis: 0 });
    near(wider.front.oriel, [7.5, 1.5, 1]);
    near(wider.volumes[0].plan.size!, [1.5, 1, 1]);
  });

  it('makes the ground again where a house stood and where it stands, and nowhere for a new roof', () => {
    const a = placed('a', 0),
      b = placed('b', 400),
      { world } = nativeTown([a, b]);
    Object.assign(world, { mapSize: 1000, stats: {} });
    const moved = applyBuildingEdits(world, [edit(project(a), 0, { op: 'transform', transform: { dx: 60, dy: 0, angle: 0 } })]).world,
      rects = localOccupationRegions(world, moved)!,
      made = (x: number): boolean => rects.some(r => r.x0 <= x && x <= r.x1);
    expect([made(5), made(65), made(405)]).toEqual([true, true, false]);
    // Moved again: the same edits elsewhere are no change of their own.
    const again = applyBuildingEdits(world, [edit(project(a), 0, { op: 'transform', transform: { dx: 60, dy: 0, angle: 0 } })]).world;
    expect(localOccupationRegions(moved, again)).toEqual([]);
    const roofed = applyBuildingEdits(world, [edit(project(a), 0, { op: 'patch', patch: { roof: 'flat' } })]).world;
    expect(localOccupationRegions(world, roofed)).toEqual([]);
  });
  it('moves and rotates the whole native model with its 2D footprint, keeps the retained plan and the others', () => {
    const a = placed('a', 0),
      b = placed('b', 40);
    const { world } = nativeTown([a, b]);
    const result = applyBuildingEdits(world, [edit(project(a), 0, { op: 'transform', transform: { dx: 5, dy: 2, angle: 90 } })]);
    const scene = shownScene(result.world);
    const moved = scene.buildings.find(x => x.id === 'a')!;
    const shown = result.world.urban!.buildings[0];
    // Same footprint as the 2D house, the volume and roof mesh moved with it, heights and plan untouched.
    moved.footprint[0].outer.forEach((p, i) => {
      expect(p.x).toBeCloseTo(shown.poly[i].x, 9);
      expect(p.y).toBeCloseTo(shown.poly[i].y, 9);
    });
    expect(moved.volumes[0].roof_mesh.vertices[0].x).toBeCloseTo(shown.poly[0].x, 9);
    expect(moved.volumes[0].roof_mesh.vertices[0].z).toBe(9);
    expect(moved.volumes[0].roof_mesh.faces[0].normal[0]).toBeCloseTo(0, 9);
    expect(moved.volumes[0].roof_mesh.faces[0].normal[1]).toBeCloseTo(1, 9);
    expect(moved.transform.orientation_deg).toBe(90);
    expect(moved.resolved).toBe(a.resolved);
    expect(scene.buildings.find(x => x.id === 'b')).toBe(b);
    // The pristine retained scene is never modified.
    expect(a.footprint[0].outer[0]).toEqual({ x: 0, y: 0 });
  });

  it('draws the walls and the roof of a resized, moved and turned house inside its new footprint, and the other wing where it was', () => {
    const wing = (x: number) => ({
      floors: 2,
      eave_m: 6,
      rise_m: 3,
      roof: 'gable',
      ridges: [[x, 5, x + 10, 5]],
      cover: 'tile',
      wall: 'timber',
      volumes: [
        {
          ring: square(x, 0).map(p => [p.x, p.y]),
          eave_m: 6,
          rise_m: 3,
          roof: 'gable',
          ridges: [[x, 5, x + 10, 5]],
          pans: [
            [x, 0, 6, x + 10, 0, 6, x + 10, 5, 9, x, 5, 9],
            [x + 10, 10, 6, x, 10, 6, x, 5, 9, x + 10, 5, 9],
          ],
          gables: [[x, 0, 6, x, 5, 9, x, 10, 6]],
        },
      ],
    });
    const shapes = [0, 10].map(x => ({ outer: square(x, 0), holes: [] }));
    const house = { ...placed('a', 0), recipe_id: 'silhouette', volumes: [], footprint: shapes, roof_footprint: shapes, programme: { role: 'dwelling', massing: [wing(0), wing(10)] } } as unknown as PlacedBuilding;
    const { world } = nativeTown([house]);
    world.urban!.buildings = shapes.map(s => ({ ...project(house), poly: s.outer }));
    const first = world.urban!.buildings[0];
    const result = applyBuildingEdits(world, [edit(first, 0, { op: 'transform', transform: { dx: -30, dy: 4, angle: 90, stretch: { along: 0.5, across: 0.8, axis: 0 } } })]);
    const bounds = (points: { x: number; y: number }[]) => [Math.min(...points.map(p => p.x)), Math.min(...points.map(p => p.y)), Math.max(...points.map(p => p.x)), Math.max(...points.map(p => p.y))];
    const drawn = city3dScene(shownScene(result.world)).buildings[0].volumes.flatMap(v => [...v.footprint.flatMap(s => s.outer), ...(v.roof_mesh?.vertices ?? [])]);
    const near = (points: { x: number; y: number }[], ring: { x: number; y: number }[]) => bounds(points).forEach((v, i) => expect(Math.abs(v - bounds(ring)[i])).toBeLessThan(0.8));
    near(
      drawn.filter(p => p.x < -5),
      result.world.urban!.buildings[0].poly,
    );
    near(
      drawn.filter(p => p.x >= -5),
      shapes[1].outer,
    );
  });

  it('removes deleted houses, adds copies with their own id, and returns stable objects for the same edits', () => {
    const a = placed('a', 0),
      b = placed('b', 40);
    const { world } = nativeTown([a, b]);
    const mods = [edit(project(b), 1, { op: 'delete' }), edit(project(a), 0, { op: 'copy', copyId: 'c1', transform: { dx: 0, dy: 30, angle: 0 } })];
    const result = applyBuildingEdits(world, mods);
    const scene = shownScene(result.world);
    expect(scene.buildings.map(x => x.id)).toEqual(['a', copyBuildingId('a', 'c1')]);
    expect(scene.buildings[0]).toBe(a);
    expect(scene.buildings[1].footprint[0].outer[0]).toEqual({ x: 0, y: 30 });
    expect(shownScene(result.world)).toBe(scene);
    // Restore: dropping the edits shows the generated scene again.
    const restored = applyBuildingEdits(world, []);
    expect(shownScene(restored.world).buildings).toEqual([a, b]);
    expect(changedSceneBuildings([{ scene: { buildings: [a, b] } } as unknown as RustTownSnapshot], [{ scene } as unknown as RustTownSnapshot]).map(x => x.id)).toEqual(['b', copyBuildingId('a', 'c1')]);
  });

  it('reinstates a protected house in 3D after a regeneration lost it, with its remembered native model', () => {
    const a = placed('a', 0);
    const before = nativeTown([a]);
    const protect = edit(project(a), 0, { op: 'protect', keep: project(a) });
    // Seen once while still generated: its native model is remembered.
    shownScene(applyBuildingEdits(before.world, [protect]).world);
    const after = nativeTown([placed('n1', 5)]);
    const scene = shownScene(applyBuildingEdits(after.world, [protect]).world);
    // The new house across its footprint is displaced, the protected one stands in 3D where it is in 2D.
    expect(scene.buildings.map(x => x.id)).toEqual(['a']);
    expect(scene.buildings[0]).toBe(a);
  });

  it('removes a concave U even when its centre lies outside, leaving an inner pavilion alone', () => {
    const outer = [
      [0, 0],
      [12, 0],
      [12, 14],
      [10, 14],
      [10, 2],
      [2, 2],
      [2, 14],
      [0, 14],
    ].map(([x, y]) => ({ x, y }));
    const wing = { outer, holes: [] },
      small = { outer: square(5, 5, 2), holes: [] };
    const source = { ...placed('u', 0), footprint: [wing, small], roof_footprint: [wing, small] };
    const ring = [...outer.slice(2), ...outer.slice(0, 2)].reverse().map(p => ({ ...p }));
    expect(withoutPieces(source, [ring])?.footprint).toEqual([small]);
    const court = { outer: square(0, 0, 12), holes: [square(2, 2, 8)] };
    expect(withoutPieces({ ...source, footprint: [court, small] }, [court.outer])?.footprint).toEqual([small]);
  });

  it('projects a redrawn courtyard with a roof spanning the wings only', () => {
    const shown = { ...project(placed('u', 0)), poly: square(0, 0, 40), courtyards: [square(4, 4, 32)], height: 9 };
    expect(standInPlacedBuilding(shown, 'u')).toMatchObject({ programme: { massing: [{ roof: 'ring', rise_m: 1.4, eave_m: 7.6 }] } });
  });

  it('drops only the deleted piece of a multi-piece native building and transforms points generically', () => {
    const a = placed('a', 0);
    const two = { ...a, footprint: [...a.footprint, { outer: square(20, 0), holes: [] }] } as PlacedBuilding;
    expect(withoutPieces(two, [square(20, 0)])!.footprint).toHaveLength(1);
    expect(withoutPieces(a, [square(0, 0)])).toBeUndefined();
    const t = transformPlacedBuilding(a, { dx: 1, dy: 1, angle: 0 }, { x: 0, y: 0 }, 'copy');
    expect(t.id).toBe('copy');
    expect(t.entrance).toEqual({ x: 6, y: 1 });
    expect(t.transform.origin).toEqual({ x: 6, y: 6 });
  });
});

describe('storeys, height and roof changed by hand', () => {
  const house = {
    poly: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 6 },
      { x: 0, y: 6 },
    ],
    orientation: 0,
    storeys: 3,
    height: 11,
    roof: 'hip',
  } as unknown as UrbanBuilding;
  const piece = { floors: 3, ...plainRoof(house.poly, 0, 11, 'hip', 35), cover: 'tile', wall: 'stone' } as MassingPiece;
  it('lowers the volume with its storeys and keeps its roof', () => {
    const low = patchedPiece(piece, house.poly, house, { ...house, storeys: 1, height: 3.7 });
    expect(low).toMatchObject({ floors: 1, roof: 'hip' });
    expect(low.eave_m + low.rise_m).toBeCloseTo(3.7, 1);
  });
  it('makes a flat roof at the same height', () => {
    expect(patchedPiece(piece, house.poly, house, { ...house, roof: 'flat' })).toMatchObject({ roof: 'flat', rise_m: 0, eave_m: 11, ridges: [] });
  });

  it('turns the rooms drawn in the workshop with their building, and drops them from a stretched one', () => {
    const home = { id: 'a', footprint: [], volumes: [], roof_footprint: [], programme: { workshop: { name: 'a', source: '{}' }, workshopFrame: { center: { x: 10, y: 0 }, angle: 30 } } } as unknown as Parameters<typeof transformPlacedBuilding>[0];
    const programme = (t: Parameters<typeof transformPlacedBuilding>[1]) => (transformPlacedBuilding(home, t, { x: 0, y: 0 }) as unknown as { programme: { workshop?: object; workshopFrame?: { center: { x: number; y: number }; angle: number } } }).programme;
    const { workshop, workshopFrame } = programme({ dx: 1, dy: 0, angle: 90 });
    expect(workshop).toEqual({ name: 'a', source: '{}' });
    expect(workshopFrame!.angle).toBe(120);
    expect(workshopFrame!.center.x).toBeCloseTo(1);
    expect(workshopFrame!.center.y).toBeCloseTo(10);
    expect(programme({ dx: 0, dy: 0, angle: 0, stretch: { along: 1.5, across: 1, axis: 0 } })).toEqual({});
  });
});
