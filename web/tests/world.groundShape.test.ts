import { describe, expect, it, vi } from 'vitest';
import { gpuContext } from '../src/render/gpu/context';
import { GroundShape, groundShapeRegionSteps, groundShapeSteps, SHAPE_BLOCK, SHAPE_SIDE, SHAPE_STEP, SQUEEZE_SIDE, SQUEEZE_STEP } from '../src/render/world/groundShape';
import { GroundShapeTexture } from '../src/render/world/groundShapeTexture';
import { TerrainHeights } from '../src/render/world/heights';
import { patchLevels, shapedPatchLevels } from '../src/render/world/patches';
import { UrbanGroundCuts } from '../src/ui/urbanGroundCuts';
import { changedRoadBoxes, ROAD_SQUEEZE, RoadSqueeze, squeezePush } from '../src/render/steepRoads';
import { UrbanGroundShape, type GroundShapeLot } from '../src/ui/urbanGroundShape';
import { STREET_LEVEL } from '../src/ui/urbanStreetLevel';
import type { MoatSpec } from '../../rust/bridge/urban';

const rect = (x: number, y: number, w: number, d: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
// A 20 % slope rising to the east.
const slope = (x: number): number => 50 + 0.2 * x;
const shapeOf = (lots: GroundShapeLot[], cuts = new UrbanGroundCuts()): GroundShape | undefined => {
  const steps = groundShapeSteps(1024, [{ lots }], cuts, slope);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
};
// A dry ditch 20 m wide and 3 m deep (y 300..320, x 300..500), stations every 20 m.
const xs = Array.from({ length: 11 }, (_, i) => 300 + 20 * i);
const moat: { moat: MoatSpec } = { moat: { form: 'earth', depth_m: 3, runs: [{ inner: xs.map(x => ({ x, y: 300 })), outer: xs.map(x => ({ x, y: 320 })), rim: xs.map(() => 0), bed: xs.map(() => -3), ends: ['work', 'work'], reaches: [{ from: 0, to: 10, supply: 'dry' }] }] } };
const lot = (x: number, y: number): GroundShapeLot => ({ ring: rect(x, y, 24, 24), pads: [{ ring: rect(x + 6, y + 6, 12, 10), seat: slope(x + 6) + 0.6, low: slope(x + 6), high: slope(x + 18), shaped: true }] });

describe('shaped ground of the tilted map', () => {
  it('levels a hillside lot, leaves the rest alone, and has no step across a block edge', () => {
    const shape = shapeOf([lot(SHAPE_BLOCK - 12, 100)])!;
    const ground = (x: number, y: number): number => slope(x) + shape.groundAt(x, y);
    expect(ground(SHAPE_BLOCK + 4, 112)).toBeCloseTo(ground(SHAPE_BLOCK - 4, 112), 0.5);
    expect(shape.groundAt(600, 600)).toBe(0);
    expect(shape.groundAt(SHAPE_BLOCK - 1e-6, 108)).toBeCloseTo(shape.groundAt(SHAPE_BLOCK, 108), 4);
    expect(shapeOf([])).toBeUndefined();
  });

  it('levels a street across its width, keeps its long profile continuous through a bend, and fades to the hill', () => {
    // A hill rising 20 % to the east and 5 % to the north; a street of 6 m going north, then north-east.
    const hill = (x: number, y: number): number => 50 + 0.2 * x + 0.05 * y,
      street = {
        path: [
          { x: 500, y: 100 },
          { x: 500, y: 250 },
          { x: 600, y: 350 },
        ],
        widths: [6, 6, 6],
        rank: 2,
        role: 'street',
      },
      platforms = new UrbanGroundShape([], hill, [street]),
      ground = (x: number, y: number): number => platforms.shape(x, y, hill(x, y));
    // Flat across the width, at the ground of its axis; the hill beyond the margin.
    for (const x of [497, 498.5, 501.5, 503]) expect(ground(x, 180)).toBeCloseTo(ground(500, 180), 6);
    // (within a tenth of a millimetre: the far piece beyond the bend still weighs a few micrometres here)
    expect(ground(500, 180)).toBeCloseTo(hill(500, 180), 4);
    expect(ground(500 + 3 + STREET_LEVEL.margin + 0.5, 180)).toBe(hill(500 + 3 + STREET_LEVEL.margin + 0.5, 180));
    // No step along the axis and the two edges, through the bend.
    for (const dx of [-2.5, 0, 2.5]) for (let y = 200; y < 300; y += 0.02) expect(Math.abs(ground(500 + dx, y + 0.02) - ground(500 + dx, y))).toBeLessThan(0.02);
    // The tilted map holds it on its nodes.
    const steps = groundShapeSteps(1024, [{ lots: [], streets: [street] }], new UrbanGroundCuts(), hill);
    let step = steps.next();
    while (!step.done) step = steps.next();
    const shape = step.value!;
    for (const x of [498, 502]) expect(hill(x, 180) + shape.groundAt(x, 180)).toBeCloseTo(hill(500, 180), 1);
  });

  it('digs a moat in the drawn ground only', () => {
    const shape = shapeOf([], new UrbanGroundCuts([moat]))!;
    expect(shape.drawnAt(400, 310)).toBeLessThan(-2.5);
    expect(shape.groundAt(400, 310)).toBe(0);
    expect(shape.drawnAt(400, 340)).toBe(0);
    expect(shape.low).toBeLessThan(-2.5);
  });

  it('squeezes the picture across a road on a steep slope, not along it, and moves no ground', () => {
    // An 80 % slope rising to the east: a road along the contour and one straight up the slope.
    const cliff = (x: number): number => 50 + 0.8 * x,
      road = (path: { x: number; y: number }[]) => ({ path, widths: path.map(() => 6) }),
      roads = [
        road([
          { x: 500, y: 100 },
          { x: 500, y: 250 },
          { x: 500, y: 400 },
        ]),
        road([
          { x: 100, y: 700 },
          { x: 250, y: 700 },
          { x: 400, y: 700 },
        ]),
      ],
      squeeze = new RoadSqueeze(roads, cliff),
      field = new Float32Array(4),
      k = Math.hypot(1, 0.8),
      // Plan distance from the centreline of the picture shown at the plan distance d east of the road.
      shown = (d: number): number => (squeeze.at(500 + d, 250, field) ? d + squeezePush(field[0], field[1], field[2], field[3], 1) : d);
    // The road's edge (3 m of picture) lies at 3 / k in plan, 3 m on the surface; the squeeze is linear across the road.
    expect(shown(3 / k)).toBeCloseTo(3, 6);
    expect(shown(1)).toBeCloseTo(k, 6);
    // Beyond the bank the picture is in its place, and never folds on the way.
    const reach = 3 + ROAD_SQUEEZE.margin + ROAD_SQUEEZE.bank;
    expect(shown(reach - 0.01)).toBeCloseTo(reach - 0.01, 1);
    expect(squeeze.at(500 + reach + 1, 250, field)).toBe(false);
    for (let d = 0; d < reach; d += 0.5) expect(shown(d + 0.5)).toBeGreaterThan(shown(d));
    // Flat in the top view (no rise), and none for the road that climbs the slope.
    squeeze.at(502, 250, field);
    expect(squeezePush(field[0], field[1], field[2], field[3], 0)).toBe(0);
    expect(squeeze.at(250, 702, field)).toBe(false);
    // The tilted map holds the field on its blocks; the ground stays natural.
    const steps = groundShapeSteps(1024, [{ lots: [] }], new UrbanGroundCuts(), cliff, roads);
    let step = steps.next();
    while (!step.done) step = steps.next();
    const shape = step.value!,
      nodes = shape.squeeze[shape.index[1]]!,
      node = ((248 / SQUEEZE_STEP) * SQUEEZE_SIDE + (504 - SHAPE_BLOCK) / SQUEEZE_STEP) * 4;
    expect(shape.squeezed).toBe(true);
    expect([...nodes.subarray(node, node + 4)]).toEqual([4, 0, expect.closeTo(0.8, 5), 3 + ROAD_SQUEEZE.margin]);
    expect(shape.groundAt(500, 250)).toBe(0);
    expect(shape.low).toBe(0);
  });

  it('shapes the ground again only along a moved road, as if it were made whole', () => {
    const cliff = (x: number): number => 50 + 0.8 * x,
      road = (x: number) => ({ path: Array.from({ length: 20 }, (_, i) => ({ x: x + 10 * Math.sin(i), y: 40 + 45 * i })), widths: Array(20).fill(6) }),
      kept = road(200),
      before = [kept, road(500)],
      after = [structuredClone(kept), road(620)],
      cuts = new UrbanGroundCuts(),
      run = (steps: Generator<void, GroundShape | undefined>): GroundShape => {
        let step = steps.next();
        while (!step.done) step = steps.next();
        return step.value!;
      },
      whole = (roads: typeof before): GroundShape => run(groundShapeSteps(1024, [{ lots: [lot(700, 100)] }], cuts, cliff, roads)),
      boxes = changedRoadBoxes(before, after),
      moved = run(groundShapeRegionSteps(whole(before), boxes, 1024, [{ lots: [lot(700, 100)] }], cuts, cliff, after)),
      expected = whole(after);
    // The kept road is a copy with the same points: nothing is done along it.
    expect(boxes.every(b => b.x0 > 400)).toBe(true);
    for (let block = 0; block < expected.index.length; block++) {
      const a = expected.squeeze[expected.index[block]],
        b = moved.squeeze[moved.index[block]];
      expect(b?.some(v => v !== 0) ? [...b] : undefined).toEqual(a && [...a]);
    }
    for (let x = 690; x < 740; x += 3) expect(moved.groundAt(x, 112)).toBeCloseTo(expected.groundAt(x, 112), 6);
    // Without any road left, nothing stays squeezed.
    const none = run(groundShapeRegionSteps(whole(before), changedRoadBoxes(before, []), 1024, [{ lots: [lot(700, 100)] }], cuts, cliff, []));
    expect(none.squeeze.every(b => !b?.some(v => v !== 0))).toBe(true);
  });

  it('is read by the relief, exaggerated with it', () => {
    const heights = new TerrainHeights(new Float32Array(16).fill(20), 4, 1024, 0, 2),
      natural = heights.heightAt(400, 310);
    heights.shape = shapeOf([], new UrbanGroundCuts([moat]));
    expect(heights.heightAt(400, 310)).toBeCloseTo(natural + 2 * heights.shape!.drawnAt(400, 310), 6);
    expect(heights.groundAt(400, 310)).toBe(natural);
    expect(heights.naturalAt(400, 310)).toBe(natural);
    // Cells of a few metres near the eye, whatever the height grid.
    const levels = shapedPatchLevels(patchLevels(2048), 40000);
    expect(40000 / 2 ** levels / 32).toBeLessThanOrEqual(3.5);
  });
});

function shapeGl() {
  const loss: (() => void)[] = [];
  const mock = {
    NO_ERROR: 0,
    MAX_TEXTURE_SIZE: 0x0d33,
    MAX_ARRAY_TEXTURE_LAYERS: 0x88ff,
    TEXTURE_2D_ARRAY: 0x8c1a,
    TEXTURE_2D: 0x0de1,
    R16F: 0x822d,
    RGBA16F: 0x881a,
    R32UI: 0x8236,
    RED: 0x1903,
    RGBA: 0x1908,
    FLOAT: 0x1406,
    canvas: { addEventListener: (_type: string, listener: () => void) => loss.push(listener) },
    getParameter: (key: number) => (key === 0x88ff ? 256 : 2048),
    getError: vi.fn(() => 0),
    isContextLost: () => false,
    createTexture: vi.fn(() => ({}) as WebGLTexture),
    deleteTexture: vi.fn(),
    texStorage2D: vi.fn(),
    texStorage3D: vi.fn(),
    texSubImage2D: vi.fn(),
    texSubImage3D: vi.fn(),
    texParameteri: vi.fn(),
    activeTexture: vi.fn(),
    bindBuffer: vi.fn(),
    bindTexture: vi.fn(),
    pixelStorei: vi.fn(),
  };
  return { gl: mock as unknown as WebGL2RenderingContext, mock, lose: () => loss.forEach(listener => listener()) };
}

describe('shaped ground texture', () => {
  it.each([257, 1024])('retains the drawn height and squeeze of block %i on a 256-layer context', count => {
    const width = 32 * SHAPE_BLOCK;
    const shape = new GroundShape(width);
    for (let block = 0; block < count; block++) {
      const x = (block % 32) * SHAPE_BLOCK + 8;
      const y = Math.floor(block / 32) * SHAPE_BLOCK + 8;
      shape.level(x / SHAPE_STEP, y / SHAPE_STEP, 6);
    }
    const x = ((count - 1) % 32) * SHAPE_BLOCK + 8;
    const y = Math.floor((count - 1) / 32) * SHAPE_BLOCK + 8;
    shape.dig(x / SHAPE_STEP, y / SHAPE_STEP, 2);
    const squeeze = new Float32Array([1, 0, 0.75, 4]);
    shape.squeezeNode(x / SQUEEZE_STEP, y / SQUEEZE_STEP, squeeze);

    const { gl, mock, lose } = shapeGl();
    const texture = new GroundShapeTexture(gl);
    const heights = new TerrainHeights(new Float32Array([10]), 1, width, 0, 2);
    const verify = (current: GroundShape): void => {
      const index = mock.texSubImage2D.mock.lastCall![8] as Uint32Array;
      const packed = index[Math.floor(y / SHAPE_BLOCK) * 32 + Math.floor(x / SHAPE_BLOCK)];
      const drawnSlot = (packed & 2047) - 1;
      const squeezeSlot = (packed >>> 11) - 1;
      expect(drawnSlot).toBe(count - 1);
      expect(squeezeSlot).toBe(0);
      const blockUpload = (slot: number, size: number, format: number): Float32Array =>
        [...mock.texSubImage3D.mock.calls].reverse().find(args => args[2] === (slot % 2) * size && args[3] === (Math.floor(slot / 2) % 2) * size && args[4] === Math.floor(slot / 4) && args[8] === format)![10];
      const drawn = blockUpload(drawnSlot, SHAPE_SIDE, mock.RED);
      const drawnNode = (8 / SHAPE_STEP) * (SHAPE_SIDE + 1);
      const road = blockUpload(squeezeSlot, SQUEEZE_SIDE, mock.RGBA);
      const roadNode = (8 / SQUEEZE_STEP) * (SQUEEZE_SIDE + 1) * 4;
      expect([...road.subarray(roadNode, roadNode + 4)]).toEqual([...squeeze]);
      heights.shape = current;
      expect(heights.heightAt(x + 1, y + 1)).toBeCloseTo(20 + (drawn[drawnNode] / 4) * 2);
      expect(texture.current).toBe(current);
    };

    texture.prepare(shape);
    for (const [, , , , , layers] of mock.texStorage3D.mock.calls) expect(layers).toBeLessThanOrEqual(256);
    expect(mock.texSubImage3D).toHaveBeenCalledTimes(count + 1);
    verify(shape);
    expect(heights.groundAt(x, y)).toBeCloseTo(32);
    const edited = GroundShape.from(shape);
    edited.level(x / SHAPE_STEP, y / SHAPE_STEP, 12);
    texture.prepare(edited);
    expect(mock.texSubImage3D).toHaveBeenCalledTimes(count + 2);
    expect(mock.texSubImage2D).toHaveBeenCalledTimes(1);
    verify(edited);
    expect(heights.groundAt(x, y)).toBeCloseTo(44);

    const ledger = gpuContext(gl).ledger;
    expect(ledger.stats().owners['world:shape'].count).toBe(3);
    lose();
    texture.contextLost();
    expect(ledger.used()).toBe(0);
    expect(mock.deleteTexture).not.toHaveBeenCalled();
    texture.prepare(edited);
    verify(edited);
    texture.dispose();
    texture.dispose();
    expect(ledger.used()).toBe(0);
    expect(mock.deleteTexture).toHaveBeenCalledTimes(3);
  });

  it('keeps the previous shape when a replacement returns an OOM flag', () => {
    const { gl, mock } = shapeGl();
    const texture = new GroundShapeTexture(gl);
    const original = new GroundShape(SHAPE_BLOCK);
    original.level(1, 1, 5);
    texture.prepare(original);
    const ledger = gpuContext(gl).ledger;
    const bytes = ledger.used();
    mock.texStorage2D.mockImplementationOnce(() => {
      mock.getError.mockReturnValueOnce(0x505);
    });
    expect(() => texture.prepare(new GroundShape(SHAPE_BLOCK))).toThrow('allocation: storage');
    expect(texture.current).toBe(original);
    expect(ledger.used()).toBe(bytes);
    expect(mock.deleteTexture).toHaveBeenCalledTimes(2);
    texture.dispose();
  });

  it('keeps the parent road field when a derived edit changes its squeeze', () => {
    const shape = new GroundShape(SHAPE_BLOCK);
    shape.squeezeNode(2, 2, new Float32Array([1, 0, 0.75, 4]));
    const edited = GroundShape.from(shape);
    GroundShape.from(edited);
    edited.squeezeNode(2, 2, new Float32Array([2, 0, 0.75, 4]));
    const offset = (2 * SQUEEZE_SIDE + 2) * 4;
    expect(shape.squeeze[0]![offset]).toBe(1);
    expect(edited.squeeze[0]![offset]).toBe(2);
  });
});
