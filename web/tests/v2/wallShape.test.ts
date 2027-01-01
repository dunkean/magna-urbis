import { describe, expect, it, vi } from 'vitest';
import {
  addGate,
  curtainRing,
  gatesChanged,
  insertVertex,
  landGates,
  moveGate,
  moveVertex,
  removeGate,
  removeVertex,
  settingsWithWallOverride,
  toggleGateKind,
  towerVertex,
  wallShapeOverride,
  wallShapePreview,
  wallShapeRefusal,
  withoutWallShape,
  type WallShape,
} from '../../src/v2/wallShape';
import { gateApproaches, gateDitchCrossing, wallResultIssues } from '../../src/v2/wallPassages';
import { codeBaseline } from '../../src/v2/cityCode';
import type { Enclosure, Street } from '../../../rust/bridge/urban';
import type { World } from '../../src/gen/types';
import { entitiesAt } from '../../src/v2/entityPick';
import { entityEditor, entityEditors } from '../../src/v2/page/entitySheet';
import type { PageActions, PageState } from '../../src/v2/page/contract';

const square = (): WallShape => ({
  ring: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ],
  gates: [
    { id: 50, at: { x: 50, y: 0 }, kind: 'gate' },
    { id: 250, at: { x: 50, y: 100 }, kind: 'postern' },
  ],
});

describe('wall shape tool model', () => {
  it('reads the closed curtain and the open land gates of a circuit', () => {
    const wall = {
      path: [...square().ring, { x: 0, y: 0 }],
      kind: 'town',
      gates: [],
      gate_records: [
        { id: 50, at: { x: 50, y: 0 }, kind: 'land', origin: 'budget', state: 'open' },
        { id: 150, at: { x: 100, y: 50 }, kind: 'water', origin: 'water', state: 'open' },
        { id: 250, at: { x: 50, y: 100 }, kind: 'postern', origin: 'reach', state: 'open' },
        { id: 300, at: { x: 0, y: 50 }, kind: 'land', origin: 'budget', state: 'closed' },
      ],
    } as Enclosure;
    expect(curtainRing(wall.path)).toEqual(square().ring);
    expect(landGates(wall)).toEqual(square().gates);
  });
  it('edits vertices and gates on the curtain', () => {
    const shape = square();
    // A gate keeps its place along its segment when a vertex moves.
    const moved = moveVertex(shape, 1, { x: 120, y: 0 });
    expect(moved.gates[0].at).toEqual({ x: 60, y: 0 });
    const inserted = insertVertex(shape, { x: 100, y: 40 });
    expect(inserted.index).toBe(2);
    expect(inserted.shape.ring[2]).toEqual({ x: 100, y: 40 });
    expect(removeVertex(inserted.shape, 2)!.ring).toEqual(shape.ring);
    expect(removeVertex({ ...shape, ring: shape.ring.slice(0, 3) }, 0)).toBeUndefined();
    // Gates snap to the curtain.
    expect(moveGate(shape, 0, { x: 30, y: -8 }).gates[0]).toEqual({ id: 50, at: { x: 30, y: 0 }, kind: 'gate', chosen: true });
    const added = addGate(shape, { x: 104, y: 70 });
    expect(added.shape.gates[added.index]).toEqual({ at: { x: 100, y: 70 }, kind: 'gate', chosen: true });
    expect(removeGate(shape, 0).gates).toEqual([shape.gates[1]]);
    expect(toggleGateKind(shape, 1).gates[1].kind).toBe('gate');
    expect(gatesChanged(shape.gates, [...shape.gates].reverse())).toBe(false);
  });
  it('writes only what changed, on the half-metre grid', () => {
    const source = square(),
      current = { style: 'curtain' as const, gateCount: 3 };
    expect(wallShapeOverride(current, source, square())).toBeUndefined();
    const gateOnly = wallShapeOverride(current, source, moveGate(source, 0, { x: 30.3, y: 2 }))!;
    expect(gateOnly).toEqual({ style: 'curtain', gateCount: 3, gates: [{ at: [30.5, 0] }, { at: [50, 100], kind: 'postern' }] });
    const pathOnly = wallShapeOverride(current, source, insertVertex(source, { x: 100, y: 40.2 }).shape)!;
    expect(pathOnly.path).toEqual([
      [0, 0],
      [100, 0],
      [100, 40],
      [100, 100],
      [0, 100],
    ]);
    expect(pathOnly.gates).toBeUndefined();
    expect(withoutWallShape({ ...pathOnly, gates: [] })).toEqual(current);
  });
  it('stores the override in the town scope and drops an empty one', () => {
    const settings = settingsWithWallOverride(codeBaseline(), 'main', 'outer-0', { gates: [{ at: [1, 2] }] });
    expect(settings.urban?.local?.main.layout?.overrides?.walls).toEqual({ 'outer-0': { gates: [{ at: [1, 2] }] } });
    expect(settingsWithWallOverride(settings, 'main', 'outer-0', {}).urban?.local?.main.layout?.overrides?.walls).toEqual({});
  });
  it('previews the saved half-metre geometry and refuses an invalid or conflicting curtain', () => {
    const source = square();
    expect(wallShapePreview(source, moveGate(source, 0, { x: 34.26, y: 1 })).gates[0].at).toEqual({ x: 34.5, y: 0 });
    expect(wallShapeRefusal(source, moveVertex(source, 1, { x: 0.1, y: 0 }), 'outer-0', [])).toBe('invalid-ring');
    expect(wallShapeRefusal(source, moveVertex(source, 1, { x: -40, y: 40 }), 'outer-0', [])).toBe('invalid-ring');
    expect(wallShapeRefusal(source, moveVertex(source, 1, { x: 120, y: 0 }), 'urban-garrison-a', [])).toBe('unsupported');
    const inner = source.ring.map(p => ({ x: 40 + p.x / 5, y: 40 + p.y / 5 }));
    expect(wallShapeRefusal(source, moveVertex(source, 1, { x: 120, y: 0 }), 'outer-0', [inner])).toBeUndefined();
    expect(wallShapeRefusal(source, moveVertex(source, 1, { x: 20, y: 30 }), 'outer-0', [inner])).toBe('neighbouring-circuit');
    expect(wallShapeRefusal(source, addGate(source, { x: 50.1, y: 2 }).shape, 'outer-0', [])).toBe('coincident-gates');
    expect(wallShapeRefusal(source, moveGate(source, 0, { x: 25, y: 0 }), 'urban-garrison-a', [])).toBeUndefined();
  });
  it('resolves a gate crossing by its physical gate index and checks both street approaches', () => {
    const source = square(),
      at = { x: 30, y: 0 };
    const draft = moveGate(source, 0, at);
    const bridge = { run: 0, path: [at, { x: 30, y: -15 }], half_width_m: 2, kind: 'bridge', gate: 1 };
    const wall: Enclosure = {
      edit_key: 'outer-0',
      path: [...source.ring, source.ring[0]],
      kind: 'wall',
      gates: [draft.gates[1].at, at],
      gate_records: [
        { id: 250, at: draft.gates[1].at, kind: 'postern', origin: 'user', state: 'open' },
        { id: 30, at, kind: 'land', origin: 'user', state: 'open' },
      ],
      moat: { form: 'ditch', runs: [{ inner: [{ x: 30, y: -5 }], outer: [], rim: [], bed: [], ends: ['slope', 'slope'], reaches: [] }], crossings: [bridge] },
    };
    const street = (path: Street['path'], role = 'street'): Street => ({ role, path, rank: 1, widths: path.map(() => 4) });
    const streets = [street([{ x: 30, y: 10 }, at]), street([at, { x: 30, y: -10 }])];
    expect(gateApproaches(streets, source.ring, at)).toEqual({ inside: true, outside: true });
    expect(gateApproaches([streets[0], street(streets[1].path, 'wall-lane')], source.ring, at)).toEqual({ inside: true, outside: false });
    expect(gateDitchCrossing(wall, at)).toBe(bridge);
    expect(wallResultIssues(source, draft, wall, streets)).toEqual({ adaptedPath: false, adaptedGates: 0, approaches: 0, crossings: 0 });
    expect(wallResultIssues(source, draft, { ...wall, moat: { ...wall.moat!, crossings: [] } }, [streets[0]])).toMatchObject({ approaches: 1, crossings: 1 });
  });
  it('links an actual corner tower to its curtain vertex', () => {
    const source = square();
    const anchor = source.ring[1];
    const tower = { anchor, center: anchor, kind: 'corner', shape: 'round', radius_m: 4, angle: 0, height_m: 8, footprint: { outer: source.ring, holes: [] } };
    const wall: Enclosure = { kind: 'wall', path: source.ring, gates: [], towers_detail: [tower, { ...tower, kind: 'flank' }] };
    expect(towerVertex(wall, 0)).toBe(1);
    expect(towerVertex(wall, 1)).toBeUndefined();
  });
  it('opens the gate selected in the sheet on its exact circuit from a tilted view', () => {
    const source = square(),
      at = { x: 50, y: 0 };
    const ring = [...source.ring, source.ring[0]];
    const wall = { path: ring, gates: [at], thickness: 2, closed: true };
    const world = {
      mapSize: 120,
      settlements: [{ key: 'main', main: true, index: 0, center: { x: 50, y: 50 }, radius: 90 }],
      terrain: { rivers: [], lakes: [], water: new Uint8Array(36), height: { w: 6, h: 6, cell: 20 } },
      urban: { buildings: [], streets: [], parcels: [], blocks: [], blockInfo: [], quarters: [], walls: [{ ...wall, gates: [{ x: 56, y: 0 }] }, wall], footprint: [ring] },
      debug: {
        v2RustCities: {
          main: {
            layouts: [
              {
                blocks: [],
                quarters: [],
                enclosures: [
                  { path: ring, gates: [{ x: 56, y: 0 }], edit_key: 'inner-0', gate_records: [{ id: 56, at: { x: 56, y: 0 }, kind: 'land', origin: 'budget', state: 'open' }] },
                  { path: ring, gates: [at], edit_key: 'outer-0', gate_records: [{ id: 50, at, kind: 'land', origin: 'budget', state: 'open' }] },
                ],
              },
            ],
          },
        },
      },
    } as unknown as World;
    const [entity] = entitiesAt(world, at, 2);
    const start = vi.fn(() => true),
      view = { cx: 0, cy: 0, scale: 2, pitch: 0.6, yaw: 0 },
      setView = vi.fn((next: typeof view) => Object.assign(view, next)),
      toast = vi.fn(),
      reportAppearanceError = vi.fn();
    const state = { world, settings: codeBaseline(), chain: { family: () => 'map' }, wallShapeEditor: { start }, client: { viewer: { getView: () => view, setView } } } as unknown as PageState;
    const editors = entityEditors(state, { toast, reportAppearanceError } as unknown as PageActions);
    expect(entity).toMatchObject({ kind: 'gate', fortification: { key: 'outer-0', gateId: 50 } });
    expect(entityEditor(entity.kind)).toBe('walls');
    expect(editors.walls(entity)).toBe(true);
    expect(start).toHaveBeenCalledWith('main', 'outer-0', { kind: 'gate', id: 50 });
    expect(setView).toHaveBeenCalledWith({ cx: 50, cy: 0, scale: 2, pitch: 0, yaw: 0 });
    expect(toast).not.toHaveBeenCalled();
    start.mockReturnValueOnce(false);
    expect(editors.walls(entity)).toBe(false);
    expect(toast).toHaveBeenCalledWith('This circuit is unavailable for editing in the current view.', true);
    expect(reportAppearanceError).not.toHaveBeenCalled();
  });
});
