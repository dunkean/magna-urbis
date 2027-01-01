import { beforeEach, describe, expect, it, vi } from 'vitest';
import { example } from '../../src/v2/atelier/document';
import { tintRoom } from '../../src/v2/atelier/roomTint';
import { atelierModel, createScene } from '../../src/v2/atelier/scene';
import type { InteriorPlan } from '../../src/v2/atelier/types';
import type { HouseModel } from '../../src/v2/interiors/model';
import type { PlanStorey } from '../../src/v2/interiors/contract';

const views = vi.hoisted(() => [] as { orbit: { yaw: number }; shown: unknown[]; disposed: boolean; lose: (e: Event) => void }[]);
vi.mock('../../src/v2/interiors/view', () => ({
  HouseView: class {
    orbit = { yaw: 0, pitch: 1, zoom: 1 };
    shown: unknown[] = [];
    disposed = false;
    constructor(
      _canvas: unknown,
      _drawn: unknown,
      readonly lose: (e: Event) => void,
    ) {
      views.push(this);
    }
    show(model: HouseModel) {
      this.shown.push(model);
    }
    dispose() {
      this.disposed = true;
    }
  },
}));

const d = example(true);
const rooms = [
  [-8, 0],
  [0, 8],
].map(([a, b]) => ({
  kind: 'hall',
  body: 0,
  area: 80,
  outline: [
    { x: a, y: -5 },
    { x: b, y: -5 },
    { x: b, y: 5 },
    { x: a, y: 5 },
  ],
}));
const storey = { rooms, doors: [], windows: [], stairs: [], hearths: [] } as unknown as PlanStorey;
const plan: InteriorPlan = { recipe: 'house', storeys: [storey, storey], attic: false, fallback: 0, faults: [] };
const colours = (model: HouseModel) => Array.from(model.data);

describe('workshop 3D view', () => {
  beforeEach(() => void (views.length = 0));
  const open = (available?: (ready: boolean) => void) => {
    const canvas = Object.assign(new EventTarget(), { hasAttribute: () => true }) as unknown as HTMLCanvasElement;
    return { canvas, scene: createScene(canvas, undefined, available) };
  };

  it('tints the chosen room as the built cutaway does, and restores it', () => {
    const plain = atelierModel(d, plan, 1),
      before = colours(plain);
    const undo = tintRoom(plain, rooms[1].outline, 0.15 + d.levels[0].height);
    expect(colours(plain)).not.toEqual(before);
    expect(colours(plain)).toEqual(colours(atelierModel(d, plan, 1, 1)));
    undo();
    expect(colours(plain)).toEqual(before);
  });

  it('builds the mesh for a new design, plan or cut, never for a selection', () => {
    const { scene } = open();
    scene.update(d, plan, 0);
    scene.update(d, plan, 0);
    expect(views[0].shown).toHaveLength(1);
    scene.update(d, plan, 0, 1);
    scene.update(d, plan, 0);
    expect(new Set(views[0].shown).size).toBe(1);
    scene.update(d, plan, 1);
    scene.update(structuredClone(d), plan, 1);
    expect(new Set(views[0].shown).size).toBe(3);
  });

  it('shows the building again, from the same side, once a lost context is restored', () => {
    const ready: boolean[] = [];
    const { canvas, scene } = open(r => ready.push(r));
    scene.update(d, plan, 0);
    views[0].orbit.yaw = 2;
    const loss = new Event('webglcontextlost', { cancelable: true });
    views[0].lose(loss);
    expect(loss.defaultPrevented).toBe(true);
    expect(views[0].disposed).toBe(true);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(views[1].shown).toEqual(views[0].shown);
    expect(views[1].orbit.yaw).toBe(2);
    expect(ready).toEqual([false, true]);
  });
});
