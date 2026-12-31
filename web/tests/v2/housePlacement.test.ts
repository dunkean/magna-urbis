import { afterEach, expect, it, vi } from 'vitest';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import type { UrbanBuilding, World } from '../../src/gen/types';
import { ringCentroid, suggestNearby } from '../../src/v2/buildingPlacement';
import { applyBuildingEdits, houseBodies } from '../../src/v2/edits';
import { applyNativeSceneEdits, nativeSceneEditsOf } from '../../src/v2/nativeSceneEdits';
import type { PageActions, PageState } from '../../src/v2/page/contract';
import { duplicateHouse, housePlacement, mountHouseEditTools } from '../../src/v2/page/houseEditTools';
import { buildingRings, buildingVolumeId } from '../../src/v2/page/worldPicking';

vi.mock('../../src/v2/page/editHistory', () => ({ editHistoryOf: () => undefined }));
afterEach(() => {
  vi.unstubAllGlobals();
});

function fixture() {
  const body = (x: number, y: number, nativeId: string): UrbanBuilding =>
    ({
      kind: 'house',
      poly: [
        { x, y },
        { x: x + 10, y },
        { x: x + 10, y: y + 10 },
        { x, y: y + 10 },
      ],
      nativeId,
    }) as UrbanBuilding;
  const buildings = [body(0, 0, 'hall'), body(10, 0, 'hall'), body(10, 40, 'neighbour')];
  const pristine = { urban: { buildings, parcels: [] }, settlements: [{ key: 'main', main: true }] } as unknown as World;
  const state = { pristine, world: pristine, mods: [], client: { show: vi.fn() }, selectionOutline: { set: vi.fn() } } as unknown as PageState;
  const actions = { touchRecipe: vi.fn(), showBuilding: vi.fn(), showInspector: vi.fn(), toast: vi.fn() } as unknown as PageActions;
  const hit = (index: number) => ({ index, building: state.world!.urban!.buildings[index], settlement: 'main' });
  const centres = () => state.world!.urban!.buildings.map(b => ringCentroid(b.poly)).map(p => [Math.round(p.x), Math.round(p.y)]);
  return { state, actions, hit, centres };
}

it('blocks a duplicate when only the far wing collides, and checks suggestions against both wings', async () => {
  const { state, actions, hit } = fixture();
  const placement = housePlacement(state, hit(0))!;
  const blocked = { dx: 0, dy: 40, angle: 0 };
  expect(placement.preview(blocked, true).collisions).toEqual([2]);
  await duplicateHouse(state, actions, hit(0), blocked);
  expect(state.mods).toEqual([]);
  const suggestion = suggestNearby(blocked, by => placement.preview(by, true).ok);
  expect(suggestion).toBeDefined();
  await duplicateHouse(state, actions, hit(0), suggestion!);
  expect(state.client.show).toHaveBeenCalledOnce();
  expect(houseBodies(state.world!, 'main', 4)).toEqual([4, 3]);
  expect(buildingRings(state.world, hit(4))).toHaveLength(2);
});

it('moves and turns the whole duplicate from either numeric inspector, including after reload, without adding a second 3D model', async () => {
  const { state, actions, hit, centres } = fixture();
  const controls = new Map<string, HTMLInputElement>();
  const control = (key: string) => {
    if (!controls.has(key)) controls.set(key, { value: '0', classList: { toggle: vi.fn() }, dataset: {} } as unknown as HTMLInputElement);
    return controls.get(key)!;
  };
  vi.stubGlobal('document', { createElement: (tag: string) => (tag === 'template' ? { content: {} } : { removeAttribute: vi.fn(), querySelector: control, querySelectorAll: () => [] }) });
  const run = async (index: number, action: string, dx: number, angle: number) => {
    controls.clear();
    mountHouseEditTools({ append: vi.fn() } as unknown as HTMLElement, state, actions, hit(index));
    control('[data-house-move="dx"]').value = String(dx);
    control('[data-house-move="angle"]').value = String(angle);
    control(`[data-house-op="${action}"]`).onclick!({} as PointerEvent);
    await Promise.resolve();
    await Promise.resolve();
  };
  await run(0, 'copy', 40, 0);
  expect(centres()).toEqual([
    [5, 5],
    [15, 5],
    [15, 45],
    [45, 5],
    [55, 5],
  ]);
  state.mods = JSON.parse(JSON.stringify(state.mods));
  state.world = applyBuildingEdits(state.pristine!, state.mods).world;
  await run(4, 'move', 10, 90);
  expect(centres()).toEqual([
    [5, 5],
    [15, 5],
    [15, 45],
    [60, 0],
    [60, 10],
  ]);
  expect(state.mods).toHaveLength(2);
  const footprint = [hit(0), hit(1)].map(({ building }) => ({ outer: building.poly, holes: [] }));
  const scene = { buildings: [{ id: 'hall', footprint, roof_footprint: footprint, volumes: [] }] } as unknown as PlacementBatch;
  const edited = applyNativeSceneEdits(scene, nativeSceneEditsOf(state.world!.urban)!, 'main');
  expect(edited.buildings.map(b => b.id)).toEqual(['hall', buildingVolumeId(hit(4).building)]);
  expect(edited.buildings[1].footprint.map(piece => Math.round(ringCentroid(piece.outer).y))).toEqual([0, 10]);
  await run(3, 'delete', 0, 0);
  expect(state.mods).toEqual([]);
  await run(1, 'move', 10, 0);
  expect(centres()).toEqual([
    [15, 5],
    [25, 5],
    [15, 45],
  ]);
  expect(actions.touchRecipe).toHaveBeenCalledTimes(4);
});
