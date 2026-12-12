import { describe, expect, it } from 'vitest';
import { addGate, curtainRing, gatesChanged, insertVertex, landGates, moveGate, moveVertex, removeGate, removeVertex, settingsWithWallOverride, toggleGateKind, wallShapeOverride, withoutWallShape, type WallShape } from '../../src/v2/wallShape';
import { codeBaseline } from '../../src/v2/cityCode';
import type { Enclosure } from '../../../rust/bridge/urban';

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
    expect(moveGate(shape, 0, { x: 30, y: -8 }).gates[0]).toEqual({ id: 50, at: { x: 30, y: 0 }, kind: 'gate' });
    const added = addGate(shape, { x: 104, y: 70 });
    expect(added.shape.gates[added.index]).toEqual({ at: { x: 100, y: 70 }, kind: 'gate' });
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
});
