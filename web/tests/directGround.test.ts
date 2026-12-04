import { writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createDirectGroundLayer, directPaperContext, directPaperProgram } from '../src/render/live/directGround';
import { exposedRects, toroidalPieces } from '../src/render/live/directCache';
import type { LiveFrame } from '../src/render/live/contract';
import type { AnyGroundBakeContext } from '../src/render/ground/module';

const grid = (n: number) => ({ x: 0, y: 0, width: 1000, n, data: new Uint8Array(n * n * 4) });
const paperContext = (symbols?: object): AnyGroundBakeContext =>
  ({
    recipe: { kind: 'paper', paper: { seed: 1, color: [1, 1, 1], ramp: [], shade: 0.5, grain: 0, elevation: false, ...(symbols && { symbols }) } },
    source: { height: { x: 0, y: 0, width: 1000, n: 4, data: new Float32Array(16) }, occupation: grid(4) },
  }) as unknown as AnyGroundBakeContext;

describe('direct paper ground', () => {
  it('draws paper recipes without symbols, and leaves the occupation grid out', () => {
    const context = paperContext();
    const direct = directPaperContext(context)!;
    expect(direct.source.occupation).toBeUndefined();
    expect(direct.source.height).toBe(context.source.height);
    // One derived context per bake context: the inputs upload once per revision.
    expect(directPaperContext(context)).toBe(direct);
  });

  it('draws plain wood marks, and leaves scalloped marks and other families to the baker', () => {
    const plain = paperContext({ density: 0.5 });
    expect(directPaperContext(plain)).toBe(plain);
    expect(directPaperContext(paperContext({ drawing: 'scalloped' }))).toBeUndefined();
    expect(directPaperContext({ ...paperContext(), recipe: { kind: 'physical' } } as unknown as AnyGroundBakeContext)).toBeUndefined();
  });

  it('assembles one program from the paper modules', () => {
    const program = directPaperProgram();
    expect([...program.required].sort()).toEqual(['cave', 'coast', 'height', 'occupation']);
    expect(program.samplers).toEqual(expect.arrayContaining(['uHeight', 'uCoast', 'uCave', 'uOccupation']));
    expect(program.source).toMatch(/out vec4 oDirect;/);
    expect(program.source).not.toMatch(/oPlane0/);
    // glsl_check.mjs input: MU_DIRECT_GLSL=<file> npx vitest run tests/directGround.test.ts
    if (process.env.MU_DIRECT_GLSL) writeFileSync(process.env.MU_DIRECT_GLSL, program.source);
  });
});

/** A context that accepts every call: the flat looks only clear and scissor. */
const glMock = () => new Proxy({ isContextLost: () => false } as Record<string, unknown>, { get: (target, name) => target[name as string] ?? (typeof name === 'string' && /^[A-Z_0-9]+$/.test(name) ? 1 : () => null) }) as unknown as WebGL2RenderingContext;

function handover() {
  const look = { revision: 1, recipe: { kind: 'flat', albedo: [1, 1, 1], height: 0 } as object };
  const renderer = { contentRevision: () => look.revision, groundBake: () => ({ context: { recipe: look.recipe }, family: {} }), lighting: () => ({ night: false }), milestone: vi.fn(), rootBaked: vi.fn(), bakeFailed: vi.fn() };
  const bakedStats = { drawCalls: 0, triangles: 0, ms: 0, materialPending: 1 };
  const baked = { name: 'ground', ready: vi.fn(() => true), draw: vi.fn(), work: vi.fn((_budget: number, _frame?: LiveFrame) => false), stats: () => bakedStats, covers: () => true, crownFree: () => false, eraseTownCanopy: () => {}, yieldTopView: vi.fn(), dispose: () => {} };
  const layer = createDirectGroundLayer(glMock(), { renderer: () => renderer as never, mapSize: () => 100, paper: () => '#ffffff', terrain: () => undefined, invalidate: () => {} }, baked as never);
  const frame = { camera: { tilted: false }, worldToPixel: [1, 1, 0, 0], width: 100, height: 100, moving: false } as unknown as LiveFrame;
  return { look, baked, bakedStats, layer, frame };
}

describe('direct to baked hand-over', () => {
  it('keeps the direct picture until the baker holds the new look’s own root', () => {
    const { look, baked, bakedStats, layer, frame } = handover();
    layer.draw(frame);
    expect(baked.draw).not.toHaveBeenCalled();
    // Satellite: the baker still holds an older root (ready, and pending 0 from its last slice on the old revision).
    look.revision = 2;
    look.recipe = { kind: 'physical' };
    bakedStats.materialPending = 0;
    expect(layer.ready(frame)).toBe(true);
    layer.draw(frame);
    expect(baked.draw).not.toHaveBeenCalled();
    // Its slice on revision 2 found that revision's root.
    layer.work!(8, frame);
    layer.draw(frame);
    expect(baked.draw).toHaveBeenCalledTimes(1);
  });

  it('gives the baker frameless idle slices under a direct look at rest only', () => {
    const { baked, layer, frame } = handover();
    layer.work!(8, frame);
    layer.draw(frame);
    layer.work!(8, { ...frame, moving: true } as LiveFrame);
    expect(baked.work).not.toHaveBeenCalled();
    layer.work!(8, frame);
    expect(baked.work).toHaveBeenCalledTimes(1);
    expect(baked.work).toHaveBeenCalledWith(expect.any(Number), undefined, true);
  });
});

describe('direct paper cache cells', () => {
  it('renders only the cells a pan exposes', () => {
    expect(exposedRects(undefined, [0, 0, 10, 10])).toEqual([[0, 0, 10, 10]]);
    expect(exposedRects([0, 0, 10, 10], [0, 0, 10, 10])).toEqual([]);
    // East by 3, south by 2: a band below and a strip on the east side.
    expect(exposedRects([0, 0, 10, 10], [3, 2, 13, 12])).toEqual([
      [3, 10, 13, 12],
      [10, 2, 13, 10],
    ]);
    // Disjoint: everything.
    expect(exposedRects([0, 0, 10, 10], [20, 0, 30, 10])).toEqual([[20, 0, 30, 10]]);
    const area = (rects: readonly (readonly number[])[]) => rects.reduce((sum, [x0, y0, x1, y1]) => sum + (x1 - x0) * (y1 - y0), 0);
    expect(area(exposedRects([2, 2, 8, 8], [0, 0, 10, 10]))).toBe(100 - 36);
  });

  it('splits a cell rectangle at the texture wrap', () => {
    expect(toroidalPieces([3, 4, 7, 6], 10, 10)).toEqual([[3, 4, 3, 4, 4, 2]]);
    expect(toroidalPieces([8, -1, 12, 2], 10, 10)).toEqual([
      [8, -1, 8, 9, 2, 1],
      [8, 0, 8, 0, 2, 2],
      [10, -1, 0, 9, 2, 1],
      [10, 0, 0, 0, 2, 2],
    ]);
  });
});
