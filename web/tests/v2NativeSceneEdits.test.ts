import { describe, expect, it } from 'vitest';
import { applyBuildingEdits, buildingSignature, type BuildingEdit } from '../src/v2/edits';
import { changedSceneBuildings, copyBuildingId, editedNativeCities, transformPlacedBuilding, withoutPieces } from '../src/v2/nativeSceneEdits';
import type { UrbanBuilding, World } from '../src/gen/types';
import type { PlacedBuilding, PlacementBatch } from '../../rust/bridge/urbanArchitecture';
import type { RustTownSnapshot } from '../src/v2/rustUrban';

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
