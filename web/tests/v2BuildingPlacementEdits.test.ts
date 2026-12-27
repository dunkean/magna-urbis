import { describe, expect, it } from 'vitest';
import { applyBuildingEdits, followRebuiltHouses, houseBodies, buildingOrigin, buildingSignature, sourceBuildingOf, previewBuildingPlacement, type BuildingEdit } from '../src/v2/edits';
import { bodyTransform, buildingsInRing, checkPlacement, composeTransforms, footprintsOverlap, rectangleRing, ringCentroid, suggestPlacement, summarizeGroup, transformBuilding } from '../src/v2/buildingPlacement';
import { houseFrame, pulledHouse } from '../src/v2/houseShape';
import type { UrbanBuilding, World } from '../src/gen/types';

const square = (x: number, y: number, s = 10) => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];
const house = (x: number, roof: UrbanBuilding['roof'] = 'gable'): UrbanBuilding => ({ poly: square(x, 0), kind: 'house', storeys: 1, roof, parcel: 0 });
/** One lot (0..40 x -5..15) with three terraced houses wall to wall. */
function lotOfThree(): World {
  return { urban: { buildings: [house(0), house(10), house(20)], parcels: [{ poly: square(0, -5, 40).map(p => ({ x: p.x, y: Math.min(p.y, 15) })), use: 'plot', block: 0 }] }, settlements: [{ key: 'main', main: true }] } as unknown as World;
}
const edit = (w: World, index: number, extra: Partial<BuildingEdit>): BuildingEdit => ({ type: 'building', settlement: 'main', index, signature: buildingSignature(w.urban!.buildings[index]), patch: {}, ...extra });

describe('building placement geometry', () => {
  it('treats party walls as contact, not collision', () => {
    expect(footprintsOverlap(square(0, 0), square(10, 0))).toBe(false);
    expect(footprintsOverlap(square(0, 0), square(5, 0))).toBe(true);
    expect(footprintsOverlap(square(0, 0, 20), square(5, 5, 2))).toBe(true);
  });
  it('sees terraced houses slid into each other along their shared street line', () => {
    // Collinear fronts and backs, no proper crossing, and neither centroid inside the other footprint.
    expect(footprintsOverlap(square(0, 0), square(5.5, 0))).toBe(true);
    expect(footprintsOverlap(square(5.5, 0), square(0, 0))).toBe(true);
    expect(footprintsOverlap(square(1000.5, 2000), square(1010.5, 2000))).toBe(false);
    expect(footprintsOverlap(square(0, 0), square(0, 0))).toBe(true);
  });
  it('rotates about the centroid and composes moves exactly', () => {
    const b = house(0);
    const once = transformBuilding(transformBuilding(b, { dx: 3, dy: 0, angle: 30 }), { dx: 1, dy: 2, angle: 15 });
    const composed = transformBuilding(b, { dx: 4, dy: 2, angle: 45 });
    once.poly.forEach((p, i) => {
      expect(p.x).toBeCloseTo(composed.poly[i].x, 9);
      expect(p.y).toBeCloseTo(composed.poly[i].y, 9);
    });
    const c = ringCentroid(composed.poly);
    expect(c.x).toBeCloseTo(9);
    expect(c.y).toBeCloseTo(7);
  });
  it('reports collisions and lot exits, and suggests the nearest free placement', () => {
    const w = lotOfThree(),
      layer = w.urban!;
    const report = checkPlacement(layer, transformBuilding(layer.buildings[0], { dx: 5, dy: 0, angle: 0 }), [0], 0);
    expect(report.collisions).toEqual([1]);
    expect(report.ok).toBe(false);
    expect(checkPlacement(layer, transformBuilding(layer.buildings[2], { dx: 15, dy: 0, angle: 0 }), [2], 0).insideLot).toBe(false);
    // Pushed 5 m into its neighbour, the nearest free placement is back against the party wall.
    const suggestion = suggestPlacement(layer, layer.buildings[2], { dx: -5, dy: 0, angle: 0 }, [2], 0)!;
    expect(suggestion.dx).toBeCloseTo(0);
    expect(suggestion.dy).toBeCloseTo(0);
    expect(checkPlacement(layer, transformBuilding(layer.buildings[2], suggestion), [2], 0).ok).toBe(true);
  });
  it('selects whole footprints in a rectangle and shows mixed values with explained exclusions', () => {
    const w = lotOfThree();
    w.urban!.buildings[1].roof = 'hip';
    w.urban!.buildings[2].kind = 'barn';
    const picked = buildingsInRing(w.urban!.buildings, rectangleRing({ x: -1, y: -1 }, { x: 31, y: 11 }));
    expect(picked).toEqual([0, 1, 2]);
    const group = summarizeGroup(w.urban!.buildings, picked, { kinds: ['house'] });
    expect(group.eligible).toEqual([0, 1]);
    expect(group.excluded).toEqual([{ index: 2, reason: 'kind barn is filtered out' }]);
    expect(group.values.roof).toEqual({ mixed: true, values: ['gable', 'hip'] });
    expect(group.values.storeys).toEqual({ mixed: false, value: 1 });
  });
});

describe('isolated building edits', () => {
  it('changes one roof of a lot of three without touching the others', () => {
    const w = lotOfThree();
    const out = applyBuildingEdits(w, [edit(w, 1, { patch: { roof: 'flat' } })]).world.urban!.buildings;
    expect(out.map(b => b.roof)).toEqual(['gable', 'flat', 'gable']);
  });
  it('chains a move after a metadata edit and keeps masses in step', () => {
    const w = lotOfThree();
    const r = applyBuildingEdits(w, [edit(w, 2, { patch: { storeys: 3 } }), edit(w, 2, { op: 'transform', transform: { dx: 0, dy: 2, angle: 0 } }), edit(w, 2, { patch: { roof: 'hip' } })]);
    const moved = r.world.urban!.buildings[2];
    expect(r.applied).toBe(3);
    expect(moved.poly[0]).toEqual({ x: 20, y: 2 });
    expect(moved.roof).toBe('hip');
    expect(r.world.urban!.masses[2].outer).toBe(moved.poly);
    expect(w.urban!.buildings[2].poly[0]).toEqual({ x: 20, y: 0 });
  });
  it('deletes and restores without shifting the source index of later edits', () => {
    const w = lotOfThree();
    const del = edit(w, 0, { op: 'delete' }),
      roof = edit(w, 2, { patch: { roof: 'dome' } });
    const r = applyBuildingEdits(w, [del, roof]).world;
    expect(r.urban!.buildings).toHaveLength(2);
    expect(r.urban!.buildings[1].roof).toBe('dome');
    // The displayed index 1 maps back to source index 2.
    expect(sourceBuildingOf(w, r, 'main', 1)?.index).toBe(2);
    expect(applyBuildingEdits(w, [roof]).world.urban!.buildings).toHaveLength(3);
  });
  it('duplicates from the generated placement so a later move of the original leaves the copy in place', () => {
    const w = lotOfThree();
    const copy = edit(w, 0, { op: 'copy', copyId: 'c1', transform: { dx: 0, dy: 20, angle: 0 } });
    const r = applyBuildingEdits(w, [copy, edit(w, 0, { op: 'transform', transform: { dx: 1, dy: 0, angle: 0 } })]).world;
    const buildings = r.urban!.buildings;
    expect(buildings).toHaveLength(4);
    expect(buildings[3].poly[0]).toEqual({ x: 0, y: 20 });
    expect(buildings[0].poly[0]).toEqual({ x: 1, y: 0 });
    expect(buildingOrigin(buildings[3])?.copyId).toBe('c1');
    expect(sourceBuildingOf(w, r, 'main', 3)).toMatchObject({ index: 0, copyId: 'c1' });
  });
  it('a copy keeps its place and its own roof once its original is drawn otherwise', () => {
    const w = lotOfThree(),
      copy = edit(w, 0, { op: 'copy', copyId: 'c1', transform: { dx: 0, dy: 20, angle: 0 }, patch: { roof: 'hip' }, keep: { ...w.urban!.buildings[0] } });
    const redrawn = lotOfThree();
    redrawn.urban!.buildings[0].poly = square(0, 0, 8);
    const r = applyBuildingEdits(redrawn, [copy]);
    expect(r.skipped).toBe(0);
    const shown = r.world.urban!.buildings[3];
    expect(shown.poly).toEqual(square(0, 20));
    expect(shown.roof).toBe('hip');
    expect(sourceBuildingOf(redrawn, r.world, 'main', 3)).toMatchObject({ copyId: 'c1', signature: copy.signature });
  });
  it('a copy never carries the native identity of its source', () => {
    const w = lotOfThree();
    Object.assign(w.urban!.buildings[0], { nativeId: 'n0', nativeRequestId: 'r0' });
    const r = applyBuildingEdits(w, [{ ...edit(w, 0, { op: 'copy', copyId: 'c', transform: { dx: 0, dy: 30, angle: 0 } }), nativeId: 'n0' }]).world;
    const copy = r.urban!.buildings[3] as UrbanBuilding & { nativeId?: string; nativeRequestId?: string };
    expect(copy.nativeId).toBeUndefined();
    expect(copy.nativeRequestId).toBeUndefined();
  });
  it('previews a refused move without changing the retained map', () => {
    const w = lotOfThree();
    const report = previewBuildingPlacement(w, 'main', 0, transformBuilding(w.urban!.buildings[0], { dx: 4, dy: 0, angle: 0 }));
    expect(report?.ok).toBe(false);
    expect(w.urban!.buildings[0].poly[0]).toEqual({ x: 0, y: 0 });
  });
  it('a protected house survives a regeneration of its block and displaces what overlaps it, visibly', () => {
    const w = lotOfThree();
    const keep = structuredClone(w.urban!.buildings[1]);
    const mods: BuildingEdit[] = [edit(w, 1, { op: 'protect', keep }), edit(w, 1, { patch: { roof: 'pagoda' } })];
    // The block is re-subdivided: two wide houses replace the three.
    const regenerated = {
      ...w,
      urban: {
        ...w.urban!,
        buildings: [
          { ...house(0), poly: square(0, 0, 15) },
          { ...house(15), poly: square(15, 0, 15) },
        ],
      },
    } as World;
    const r = applyBuildingEdits(regenerated, mods);
    const buildings = r.world.urban!.buildings;
    expect(buildings).toHaveLength(1);
    expect(buildings[0].roof).toBe('pagoda');
    expect(buildings[0].poly).toEqual(keep.poly);
    expect(r.conflicts).toEqual([{ settlement: 'main', signature: buildingSignature(keep), displaced: 2, reinstated: true }]);
    expect(sourceBuildingOf(regenerated, r.world, 'main', 0)?.signature).toBe(buildingSignature(keep));
    // Unprotected, the edit is reported as skipped instead.
    expect(applyBuildingEdits(regenerated, [mods[1]]).skipped).toBe(1);
  });
  it('round-trips through JSON (project mods are serialized as plain data)', () => {
    const w = lotOfThree();
    const mods = JSON.parse(JSON.stringify([edit(w, 0, { op: 'transform', transform: { dx: 0, dy: 1, angle: 90 } }), edit(w, 1, { op: 'copy', copyId: 'x', transform: { dx: 0, dy: 20, angle: 0 } }), edit(w, 2, { op: 'delete' })]));
    const a = applyBuildingEdits(w, mods).world.urban!.buildings,
      b = applyBuildingEdits(w, mods).world.urban!.buildings;
    expect(a.map(x => x.poly)).toEqual(b.map(x => x.poly));
    expect(a).toHaveLength(3);
  });
});

describe('a house of several bodies and a rebuilt house', () => {
  const named = (b: UrbanBuilding, nativeId: string) => Object.assign(b, { nativeId });
  it('pulls every body with the frame of the house, turned and resized earlier or not', () => {
    const bodies = [house(0), { ...house(10), poly: square(10, 0, 4) }],
      rotate = (points: { x: number; y: number }[], degrees: number, by: number) => {
        const c = ringCentroid(points),
          a = (degrees * Math.PI) / 180;
        return points.map(p => ({ x: c.x + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a) + by, y: c.y + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a) }));
      },
      frame = houseFrame(bodies, 0),
      turn = pulledHouse(frame, rotate(frame, 90, 5), 'turn', 0, 0),
      turned = bodies.map(body => transformBuilding(body, bodyTransform(turn, undefined, frame, body.poly)));
    expect(turn.angle).toBeCloseTo(90);
    // The frame 14 by 10 turned about its centre (7, 5) and moved 5 m east: both bodies still fill it.
    const xs = turned.flatMap(body => body.poly.map(p => p.x)),
      ys = turned.flatMap(body => body.poly.map(p => p.y));
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)].map(v => Math.round(v * 1000) / 1000 + 0)).toEqual([7, 17, -2, 12]);
    // The same resize after the turn, along the walls of the generated house.
    const frame2 = houseFrame(turned, 90),
      stretch = { dx: 0, dy: 0, angle: 0, stretch: { along: 2, across: 1, axis: 0 } },
      // Moves fold into one transform of the generated body, as the retained edit does.
      wide = bodies.map((body, i) => transformBuilding(body, composeTransforms(bodyTransform(turn, undefined, frame, body.poly), bodyTransform(stretch, turn, frame2, turned[i].poly)))),
      wys = wide.flatMap(body => body.poly.map(p => p.y));
    expect(Math.max(...wys) - Math.min(...wys)).toBeCloseTo(28);
  });
  it('lists the bodies of one house, and keeps a move when its lot is built again', () => {
    const w = lotOfThree(),
      [a, b, c] = w.urban!.buildings;
    named(a, 'n1');
    named(b, 'n1');
    named(c, 'n2');
    expect(houseBodies(w, 'main', 1)).toEqual([1, 0]);
    expect(houseBodies(w, 'main', 2)).toEqual([2]);
    const again = lotOfThree();
    again.urban!.buildings = [named(house(0), 'n1'), named({ ...house(10), poly: square(11, 0, 8) }, 'n1'), named(house(20), 'n2')];
    const move = edit(w, 1, { nativeId: 'n1', op: 'transform', transform: { dx: 0, dy: 30, angle: 0 } }),
      gone = edit(w, 1, { nativeId: 'n1', op: 'delete' }),
      kept = followRebuiltHouses([move, gone], w, again);
    expect(kept[1]).toBe(gone);
    // One body of two was moved: the same one follows.
    const result = applyBuildingEdits(again, kept.slice(0, 1));
    expect(result.skipped).toBe(0);
    expect(result.world.urban!.buildings.map(body => body.poly[0].y)).toEqual([0, 30, 0]);
    // The whole house was moved: so are all the bodies of the new one.
    const whole = followRebuiltHouses([move, edit(w, 0, { nativeId: 'n1', op: 'transform', transform: { dx: 0, dy: 30, angle: 0 } })], w, again);
    again.urban!.buildings.push(named({ ...house(40), poly: square(3, 12, 4) }, 'n1'));
    const three = followRebuiltHouses([move, edit(w, 0, { nativeId: 'n1', op: 'transform', transform: { dx: 0, dy: 30, angle: 0 } })], w, again);
    expect(applyBuildingEdits(again, whole).skipped).toBe(0);
    expect(applyBuildingEdits(again, three).world.urban!.buildings.map(body => body.poly[0].y)).toEqual([30, 30, 0, 42]);
    expect(followRebuiltHouses([move], w, w)[0]).toBe(move);
  });
});
