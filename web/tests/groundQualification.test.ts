import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import fixture from '../scripts/ground-compare/fixtures/bench.json';
import { presetComposition, withoutHiddenStyle, type PresetId } from '../src/render/composition';
import { gpuFamilyFor } from '../src/render/ground/registry';
import { resolveStyle } from '../src/render/style/resolve';
import type { MaterialWorldInputs } from '../src/render/style/spec';
import type { TerrainStyle } from '../src/render/terrainStyle';
import { prepareWorldMaterial } from '../src/v2/display/materialInputs';
// @ts-expect-error The Node tools are native ESM with no TypeScript declarations.
import { benchVerdict, summarise } from '../scripts/ground-compare/bench-results.mjs';
// @ts-expect-error The Node tools are native ESM with no TypeScript declarations.
import { compareVerdict } from '../scripts/ground-compare/compare-results.mjs';
// @ts-expect-error The Node tools are native ESM with no TypeScript declarations.
import { collectedPrograms, compileVerdict, driverResults } from '../scripts/ground-compare/compile-results.mjs';
// @ts-expect-error The Node tools are native ESM with no TypeScript declarations.
import { comparePlanes, encodePng, planeManifest } from '../scripts/ground-compare/planes.mjs';
// @ts-expect-error The Node tools are native ESM with no TypeScript declarations.
import { coldSource } from '../scripts/ground-compare/shader-compile.mjs';

const renderer = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4090 (0x00002684) Direct3D11)';
const style = fixture.scenarios.surface.styles.illustration;
const expected = { ...style, side: 2, backend: 'd3d11', style: 'illustration' };
const options = { tiles: fixture.tiles, repeats: 3, warmup: 1, compileRuns: 1, worldRuns: 1, dump: 1 };
const tileAndPassSamples = Array.from({ length: options.repeats }, (_, repeat) => options.tiles.map(tile => ({ ...tile, repeat, ms: [1, 200, 3][repeat] }))).flat();
const valid = {
  ...style,
  renderer,
  timer: true,
  side: 2,
  worldWidth: 6000,
  compile: [{ pass: 'illustration-wash', kind: 'tile', bytes: 42, samplers: 1, linkMs: [15], drawMs: [24] }],
  tiles: tileAndPassSamples,
  passes: tileAndPassSamples.map(sample => ({ ...sample, pass: 'illustration-wash' })),
  world: {},
  dumps: [{ ...options.tiles[0], stable: true, planes: ['AAAA', 'AAAA', 'AAAA'] }],
};

describe('ground bake qualification', () => {
  it('counts explicit repeats and all six expected tiles', () => {
    const report = summarise(valid, expected, options);
    expect(report.errors).toEqual([]);
    expect(report.tilePerTileMs).toMatchObject({ n: 3, median: 3 });
    expect(Object.keys(report.tiles)).toHaveLength(6);
  });

  it('terminates on zero timing with an explicit unavailable sample', () => {
    const report = summarise({ ...valid, timer: false, tiles: [], passes: [] }, expected, options);
    expect(report.errors).toEqual(expect.arrayContaining([expect.stringContaining('GPU timer unavailable'), expect.stringContaining('zero tile timings')]));
    expect(report.tilePerTileMs).toMatchObject({ n: 0, median: null });
  });

  it('reports the missing middle sample and does not regroup later repeats', () => {
    const report = summarise({ ...valid, tiles: valid.tiles.filter((_, index) => index !== 8) }, expected, options);
    expect(report.errors).toEqual([expect.stringContaining('missing tile timing: repeat 1, 4/8/7')]);
    expect(report.tilePerTileMs).toMatchObject({ n: 2, median: 2, max: 3 });
    expect(report.tiles['0/0/0']).toMatchObject({ n: 2, median: 2 });
  });

  it('rejects disjoint pass loss, duplicate tiles, unstable planes and a different resolved recipe', () => {
    const report = summarise({ ...valid, recipe: { kind: 'paper' }, passes: valid.passes.slice(1), tiles: [...valid.tiles, valid.tiles[0]], dumps: valid.dumps.map(dump => ({ ...dump, stable: false })) }, expected, options);
    expect(report.errors).toEqual(expect.arrayContaining([expect.stringContaining('recipe'), expect.stringContaining('duplicate tile timing'), expect.stringContaining('incomplete pass timings'), expect.stringContaining('unstable plane dump')]));
  });

  it('propagates requested style and setup failure even when another style finished', () => {
    const run = { status: 'ok', load: { loaded: false }, styles: { satellite: { status: 'ok' }, illustration: { status: 'failed', error: 'selected Paper' } } };
    expect(benchVerdict(['d3d11', 'vulkan'], ['satellite', 'illustration'], { d3d11: run })).toEqual(['d3d11/illustration: selected Paper', 'vulkan: missing backend result']);
    expect(benchVerdict(['d3d11'], ['satellite'], { d3d11: { status: 'failed', error: 'wrong GPU' } })).toEqual(['d3d11: wrong GPU']);
    expect(benchVerdict(['d3d11'], ['satellite'], { d3d11: { ...run, load: { loaded: true } } })).toEqual([expect.stringContaining('load gauge')]);
  });
});

describe('plane manifest comparison', () => {
  let root: string | undefined;
  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
    root = undefined;
  });

  async function createPair(withPlanes = true) {
    root = await mkdtemp(join(tmpdir(), 'ground-qualification-test-'));
    const a = join(root, 'a'),
      b = join(root, 'b');
    const manifest = planeManifest('d3d11', 'surface', '0'.repeat(64), ['illustration'], { side: 2, styles: { illustration: style } }, options, { status: 'ok', load: { loaded: false }, styles: { illustration: { status: 'ok', worldWidth: 6000 } } });
    const bytes = encodePng(Buffer.from([12, 21, 33, 54, 68, 20, 0, 0, 100, 19, 255, 0, 11, 12, 13, 14]), 2);
    await Promise.all(
      [a, b].map(async path => {
        await mkdir(join(path, 'illustration'), { recursive: true });
        await writeFile(join(path, 'manifest.json'), JSON.stringify(manifest));
        if (withPlanes) await Promise.all([0, 1, 2].map(plane => writeFile(join(path, 'illustration', `0-0-0-p${plane}.png`), bytes)));
      }),
    );
    return { a, b, manifest, bytes };
  }

  it('qualifies an identical pair with all three planes and an exact zero diff', async () => {
    const { a, b } = await createPair();
    const comparison = await comparePlanes(a, b);
    expect(comparison).toMatchObject({ qualified: true, worst: 0, errors: [] });
    expect(comparison.rows).toHaveLength(3);
    for (const row of comparison.rows) expect(row).toMatchObject({ max: 0, mean: 0, differing: 0 });
  });

  it('fails with zero files even if both manifests agree', async () => {
    const { a, b } = await createPair(false);
    expect(await comparePlanes(a, b)).toMatchObject({ qualified: false, worst: null, errors: expect.arrayContaining(['zero comparison files']) });
  });

  it('reports extra reference files, missing candidate files, dimensions and corrupt input', async () => {
    const { a, b, bytes } = await createPair();
    await writeFile(join(a, 'illustration', '0-0-0-p5.png'), bytes);
    await rm(join(b, 'illustration', '0-0-0-p0.png'));
    await writeFile(join(b, 'illustration', '0-0-0-p1.png'), encodePng(Buffer.alloc(4), 1));
    await writeFile(join(b, 'illustration', '0-0-0-p2.png'), Buffer.from('not a PNG'));
    expect(await comparePlanes(a, b)).toMatchObject({
      qualified: false,
      errors: expect.arrayContaining([expect.stringContaining('extra plane illustration/0-0-0-p5.png'), expect.stringContaining('missing plane illustration/0-0-0-p0.png'), expect.stringContaining('expected 2×2, got 1×1'), expect.stringContaining('invalid PNG signature')]),
    });
  });

  it('rejects an unqualified reference and a duplicate expected tile', async () => {
    const { a, b, manifest } = await createPair();
    await writeFile(join(a, 'manifest.json'), JSON.stringify({ ...manifest, status: 'unqualified', tiles: [...manifest.tiles, ...manifest.tiles] }));
    expect(await comparePlanes(a, b)).toMatchObject({ qualified: false, errors: expect.arrayContaining([expect.stringContaining('run status unqualified'), expect.stringContaining('duplicate expected plane')]) });
  });
});

describe('shader compile qualification', () => {
  const programs = [
    { file: 'physical-world.glsl', family: 'physical', pass: 'world', source: '#version 300 es\nvoid main() {}\n' },
    { file: 'paper-finish.glsl', family: 'paper', pass: 'finish', source: '#version 300 es\nvoid main() {}\n' },
  ];
  const inventory = programs.map(({ source, ...program }) => ({ ...program, sha256: createHash('sha256').update(source).digest('hex') }));
  const linked = inventory.map(({ file }) => ({ file, ok: true, coldMs: 100, uniforms: 0 }));

  it('reports budget failure while recognizing a complete, successful driver run', () => {
    const { errors } = collectedPrograms(inventory, new Map(programs.map(program => [program.file, program.source])));
    const checked = driverResults(inventory, ['d3d11'], { d3d11: { renderer, rows: linked } });
    expect(compileVerdict({ status: 1 }, errors, checked.rows, checked.errors)).toMatchObject({ qualified: false, budget: { qualified: false, error: 'exit status 1' }, driver: { qualified: true } });
  });

  it('reports a terminated collector, truncated GLSL, missing family and missing backend', () => {
    const { programs: available, errors } = collectedPrograms(inventory, new Map([['physical-world.glsl', '#version 300 es']]));
    expect(available).toHaveLength(0);
    expect(errors).toEqual([expect.stringContaining('Incomplete'), expect.stringContaining('Missing GLSL dump paper-finish.glsl')]);
    const checked = driverResults(inventory, ['d3d11', 'vulkan'], { d3d11: { renderer, rows: [linked[0], linked[0]] }, vulkan: { error: 'page closed' } });
    expect(checked.errors).toEqual(['d3d11: duplicate driver result for physical-world.glsl', 'vulkan batch: page closed']);
    expect(checked.rows[1].errors).toEqual(['missing driver result for d3d11', 'missing driver result for vulkan']);
    expect(compileVerdict({ signal: 'SIGINT' }, errors, checked.rows, checked.errors)).toMatchObject({ qualified: false, budget: { error: 'terminated by SIGINT' }, driver: { qualified: false } });
    expect(collectedPrograms(inventory, new Map(), 'cavern').errors).toContain('No assembled program matches --only cavern');
  });

  it('requires both exact shader stages before checking a live program', () => {
    const vertex = '#version 300 es\nvoid main() { gl_Position = vec4(0.0); }\n';
    const source = programs[0].source;
    const live = { family: 'live-world', pass: 'terrain', file: 'live-world-terrain.frag.glsl', vertexFile: 'live-world-terrain.vert.glsl', sha256: createHash('sha256').update(source).digest('hex'), vertexSha256: createHash('sha256').update(vertex).digest('hex') };
    const dumps = new Map([[live.file, source]]);
    expect(collectedPrograms([live], dumps).errors).toEqual([expect.stringContaining(`Missing GLSL dump ${live.vertexFile}`)]);
    dumps.set(live.vertexFile, source);
    expect(collectedPrograms([live], dumps).errors).toEqual([`Incomplete or mismatched GLSL dump ${live.vertexFile}`]);
    dumps.set(live.vertexFile, vertex);
    expect(collectedPrograms([live], dumps)).toEqual({ programs: [live], errors: [] });
  });

  it('puts a distinct driver-visible literal in both stages of each cold pair', () => {
    const source = '#version 300 es\nprecision highp float;\nvoid main(void) {}';
    const vertex = coldSource(source, 'vertex', 901),
      fragment = coldSource(source, 'fragment', 901);
    expect(vertex).toMatch(/uAuditCold == 901.*gl_Position/);
    expect(fragment).toMatch(/uAuditCold == 901.*discard/);
    expect(coldSource(source, 'fragment', 902)).not.toBe(fragment);
    expect(fragment).toMatch(/^#version 300 es/);
  });
});

it('marks missing or loaded production comparison slots unqualified', () => {
  const config = { backend: 'd3d11', styles: ['satellite'], runs: 1, trial: false, steps: ['in1'] };
  const cold = { backend: 'd3d11', style: 'satellite', sample: 1, pass: 'cold', status: 'ok', load: { loaded: true }, renderer, ended: 'end' };
  expect(compareVerdict(config, [cold])).toMatchObject({ qualified: false, expected: ['satellite/1/cold', 'satellite/1/warm'], errors: expect.arrayContaining(['satellite/1/cold: loaded generation', 'missing run satellite/1/warm']) });
});

it('qualifies the complete production comparison and rejects unavailable compositor timing', () => {
  const config = { backend: 'd3d11', styles: ['satellite'], runs: 1, trial: false, steps: ['in1'] };
  const phases = ['top', 'tilt', 'orbit'];
  const cold = {
    backend: 'd3d11',
    style: 'satellite',
    sample: 1,
    pass: 'cold',
    status: 'ok',
    load: { loaded: false },
    renderer,
    ended: 'end',
    timerExtension: true,
    startup: { hookReady: 4 },
    worldReady: 8,
    loading: { requested: 10, milestones: { 'programs-ready': 12, 'first-useful-frame': 14, 'visible-complete': 16, exact: 18 } },
    navigation: { results: [{ name: 'in1', began: 20, settleMs: 2 }], frames: [{ time: 21, phase: 'in1', interval: 1, gesture: true, presented: 1, ready: true }] },
    display: Object.fromEntries(phases.map(mode => [mode, { frames: [{ cpu: [1], interval: 2 }] }])),
    gpu: Object.fromEntries(phases.map(mode => [mode, [1.5]])),
  };
  const warm = { ...cold, pass: 'warm' };
  expect(compareVerdict(config, [cold, warm])).toMatchObject({ qualified: true, errors: [] });
  expect(compareVerdict(config, [cold, { ...warm, timerExtension: false }])).toMatchObject({ qualified: false, errors: ['satellite/1/warm: compositor GPU timer unavailable'] });
});

it('routes every tracked selection to its asserted recipe and GPU family', () => {
  const world = {
    kind: 'physical',
    seed: 303,
    climate: { temperature: 12, rainfall: 850 },
    heightRange: [-20, 900],
    water: { coldOffset: 0, thaw: 0, seaIce: null, lakeDrawdown: 0, riverMouths: false, proceduralLakeShore: true, fresh: [0, 0, 0, 0], reach: [0.12, 0.38, 0.3], bed: [0.63, 0.46, 0.28] },
  } as const satisfies MaterialWorldInputs;
  for (const [scenario, { styles }] of Object.entries(fixture.scenarios)) {
    for (const [id, selection] of Object.entries(styles)) {
      const composition = presetComposition((id === 'illustration' ? 'parchment' : id.split('/')[0]) as PresetId);
      composition.ground.variant = selection.variant as TerrainStyle;
      if (id === 'illustration') {
        composition.preset = 'custom';
        composition.vegetation.look = 'painted';
        composition.effects.relief = true;
      }
      const style = resolveStyle({ style: 'parchment', composition: withoutHiddenStyle(composition) }, { mapStyle: 'parchment' }, { nativeCities: true }, 'view2d', scenario === 'underdark' ? { biome: 'underdark' } : undefined);
      const material = prepareWorldMaterial(style.stack.material, world);
      expect(material, `${scenario}/${id}`).toMatchObject(selection.recipe);
      expect(material && gpuFamilyFor(material)?.name, `${scenario}/${id}`).toBe(selection.family);
    }
  }
});
