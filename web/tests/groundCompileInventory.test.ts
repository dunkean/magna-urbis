import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { assembleFamily } from '../src/render/ground/assemble';
import { GROUND_FAMILIES } from '../src/render/ground/registry';

const programs = GROUND_FAMILIES.flatMap(assembleFamily).map(({ family, pass, source, strippedBytes, samplers }) => ({ file: `${family}-${pass}.glsl`, family, pass, sha256: createHash('sha256').update(source).digest('hex'), strippedBytes, samplers: samplers.length }));

// Collected in the same Vitest invocation as the budget dumps. Keeping the expected graph
// independent of the directory makes an interrupted or truncated dump visible.
if (process.env.GROUND_INVENTORY) writeFileSync(process.env.GROUND_INVENTORY, JSON.stringify(programs));

it('gives every assembled ground pass a unique driver-check filename', () => {
  expect(programs.length).toBeGreaterThan(0);
  expect(new Set(programs.map(program => program.file)).size).toBe(programs.length);
});
