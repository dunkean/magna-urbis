import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { directPaperContext, directPaperProgram } from '../src/render/live/directGround';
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
