import { describe, expect, it } from 'vitest';
import { applyBuildingEdits, buildingOrigin, buildingSignature, generatedTownUrban, layerHasBakedEdits, retainProtectedBuildingEdits, sourceBuildingOf, type BuildingEdit } from '../src/v2/edits';
import type { UrbanBuilding, World } from '../src/gen/types';

const square = (x: number, y: number, s = 10) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];
const house = (x: number, id: string): UrbanBuilding => ({ poly: square(x, 0), kind: 'house', storeys: 1, roof: 'gable', nativeId: id }) as UrbanBuilding;
function town(buildings: UrbanBuilding[]): World {
  return { urban: { buildings, parcels: [] }, settlements: [{ key: 'main', main: true }, { key: 'b' }] } as unknown as World;
}
const edit = (b: UrbanBuilding, index: number, extra: Partial<BuildingEdit>, settlement = 'main'): BuildingEdit => ({ type: 'building', settlement, index, nativeId: (b as UrbanBuilding & { nativeId?: string }).nativeId, signature: buildingSignature(b), patch: {}, ...extra });

describe('protected building edits across parent regeneration', () => {
  it('keeps the protection and every edit of a protected house, drops the others, and counts them', () => {
    const a = house(0, 'a'),
      b = house(20, 'b');
    const mods: unknown[] = [
      edit(a, 0, { op: 'protect', keep: a }),
      edit(a, 0, { op: 'transform', transform: { dx: 1, dy: 0, angle: 0 } }),
      edit(a, 0, { op: 'copy', copyId: 'c1', transform: { dx: 0, dy: 30, angle: 0 } }),
      edit(b, 1, { op: 'delete' }),
      edit(b, 1, { op: 'patch', patch: { storeys: 3 } }, 'b'),
      { type: 'other', settlement: 'main' },
    ];
    const kept = retainProtectedBuildingEdits(mods, m => !!m && typeof m === 'object' && (m as BuildingEdit).settlement === 'main');
    expect(kept.retained).toBe(3);
    expect(kept.dropped).toBe(1);
    // Another town's edit stays; a non-building modification of the town goes, as before, without counting as a lost house edit.
    expect(kept.mods).toEqual([mods[0], mods[1], mods[2], mods[4]]);
  });

  it('reinstates a protected house over a regenerated town and reports the displaced buildings', () => {
    const a = house(0, 'a');
    const mods = [edit(a, 0, { op: 'protect', keep: a }), edit(a, 0, { op: 'patch', patch: { storeys: 4 } })];
    // The regenerated town no longer has `a`; a new house stands across its footprint.
    const regenerated = town([house(5, 'n1'), house(40, 'n2')]);
    const result = applyBuildingEdits(regenerated, mods);
    const buildings = result.world.urban!.buildings;
    expect(buildings).toHaveLength(2);
    expect(buildings.some(x => (x as UrbanBuilding & { nativeId?: string }).nativeId === 'n1')).toBe(false);
    const reinstated = buildings.find(x => buildingOrigin(x)?.reinstated)!;
    expect(reinstated.storeys).toBe(4);
    expect(result.conflicts).toEqual([{ settlement: 'main', signature: buildingSignature(a), displaced: 1, reinstated: true }]);
  });
});

describe('building edits never apply twice', () => {
  const pristine = () => town([house(0, 'a'), house(20, 'b'), house(40, 'c')]);
  const editsOf = (w: World) => {
    const [a, b, c] = w.urban!.buildings;
    return [edit(a, 0, { op: 'transform', transform: { dx: 0, dy: 15, angle: 0 } }), edit(b, 1, { op: 'copy', copyId: 'k', transform: { dx: 0, dy: -15, angle: 0 } }), edit(c, 2, { op: 'delete' })];
  };

  it('starts again from the generated layer when a direct map edit keeps the edited town as its pristine map', () => {
    const generated = pristine(),
      mods = editsOf(generated);
    const shown = applyBuildingEdits(generated, mods).world;
    // A direct map edit (a road, a label) stores the displayed world, town layer kept, as the new pristine map.
    const direct = { ...shown, stats: {} } as World;
    expect(generatedTownUrban(direct, 'main')).toBe(generated.urban);
    const again = applyBuildingEdits(direct, mods);
    expect(again.skipped).toBe(0);
    const ys = again.world.urban!.buildings.map(b => b.poly[0].y).sort((p, q) => p - q);
    expect(ys).toEqual([-15, 0, 15]);
    // The inspector still finds the source house of the moved one in the generated layer.
    const moved = again.world.urban!.buildings.findIndex(b => b.poly[0].y === 15);
    expect(sourceBuildingOf(direct, again.world, 'main', moved)?.index).toBe(0);
    // Undoing the move from that pristine map puts the house back.
    const undone = applyBuildingEdits(direct, mods.slice(1)).world.urban!.buildings;
    expect(undone.map(b => b.poly[0].y).sort((p, q) => p - q)).toEqual([-15, 0, 0]);
  });

  it('keeps a rebuilt layer that already shows its edits as it is', () => {
    const generated = pristine(),
      mods = editsOf(generated);
    const shown = applyBuildingEdits(generated, mods).world;
    const rebuilt = { ...shown, urban: { ...shown.urban!, buildings: shown.urban!.buildings.slice() } } as World;
    expect(layerHasBakedEdits(rebuilt.urban)).toBe(true);
    const again = applyBuildingEdits(rebuilt, mods);
    expect(again.skipped).toBe(0);
    expect(again.world.urban!.buildings).toHaveLength(3);
    expect(again.world.urban!.buildings.filter(b => b.poly[0].y === 15)).toHaveLength(1);
    // A freshly generated town is not baked.
    expect(layerHasBakedEdits(pristine().urban)).toBe(false);
  });
});
