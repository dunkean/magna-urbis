import { quantile } from './metrics.mjs';
import { matchesRecipe, qualificationRenderer } from './inputs.mjs';

const address = ({ level, x, y }) => `${level}/${x}/${y}`;
const timing = value => Number.isFinite(value) && value >= 0;
const stats = values => ({ n: values.length, median: quantile(values, 0.5), p90: quantile(values, 0.9), min: quantile(values, 0), max: quantile(values, 1) });
const byKey = map => Object.fromEntries([...map].map(([key, values]) => [key, stats(values)]));
const append = (map, key, value) => {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
};

/** Every counted sample belongs to an explicit repeat and one of the requested tile addresses. */
export function summarise(result, expected, options) {
  const errors = [];
  const { backend, style, side, variant, family, recipe } = expected;
  const fail = message => errors.push(`${backend}/${style}: ${message}`);
  if (!result || !['tiles', 'passes', 'compile', 'dumps'].every(key => Array.isArray(result[key])) || !result.world || typeof result.world !== 'object') {
    fail('malformed bench result (expected tiles, passes, compile, dumps and world)');
    return { errors };
  }
  if (result.family !== family || result.variant !== variant || !matchesRecipe(result.recipe, recipe)) fail(`expected ${variant}, ${family}, recipe ${JSON.stringify(recipe)}; got ${result.variant}, ${result.family}, recipe ${JSON.stringify(result.recipe)}`);
  if (!qualificationRenderer(result.renderer, backend)) fail(`wrong bake renderer: ${result.renderer}`);
  if (result.side !== side) fail(`expected plane dimensions ${side}×${side}, got ${result.side}×${result.side}`);
  if (!Number.isFinite(result.worldWidth) || result.worldWidth <= 0) fail(`invalid world width: ${result.worldWidth}`);
  if (result.timer !== true) fail('GPU timer unavailable (EXT_disjoint_timer_query_webgl2)');

  const compile = new Map();
  for (const row of result.compile) {
    if (!row?.pass || compile.has(row.pass) || !['world', 'tile'].includes(row.kind)) {
      fail(`invalid or duplicate compile pass: ${row?.pass}`);
      continue;
    }
    if (!Number.isInteger(row.bytes) || row.bytes <= 0 || !Number.isInteger(row.samplers) || row.samplers < 0) fail(`invalid source metadata for pass ${row.pass}`);
    const series = key => {
      const values = Array.isArray(row[key]) ? row[key].filter(timing) : [];
      if (row[key]?.length !== options.compileRuns || values.length !== options.compileRuns) fail(`pass ${row.pass}: expected ${options.compileRuns} finite ${key} samples, got ${values.length}`);
      return values;
    };
    compile.set(row.pass, { pass: row.pass, kind: row.kind, bytes: row.bytes, samplers: row.samplers, linkMs: stats(series('linkMs')), firstDrawMs: stats(series('drawMs')) });
  }
  if (![...compile.values()].some(row => row.kind === 'tile')) fail('no compiled tile passes');
  const world = {};
  for (const [pass, row] of compile) {
    if (row.kind !== 'world') continue;
    const values = new Map();
    for (const sample of Array.isArray(result.world[pass]) ? result.world[pass] : []) {
      if (!Number.isInteger(sample?.repeat) || sample.repeat < 0 || sample.repeat >= options.worldRuns || !timing(sample.ms)) fail(`world pass ${pass}: unexpected or invalid sample ${JSON.stringify(sample)}`);
      else if (values.has(sample.repeat)) fail(`world pass ${pass}: duplicate repeat ${sample.repeat}`);
      else values.set(sample.repeat, sample.ms);
    }
    if (values.size !== options.worldRuns) {
      const missing = Array.from({ length: options.worldRuns }, (_, repeat) => repeat).filter(repeat => !values.has(repeat));
      fail(`world pass ${pass}: missing repeats ${missing.join(', ')}`);
    }
    world[pass] = stats([...values.values()]);
  }
  for (const pass of Object.keys(result.world)) if (compile.get(pass)?.kind !== 'world') fail(`unexpected world pass ${pass}`);

  const repeats = Array.from({ length: options.repeats }, () => new Map(options.tiles.map(tile => [address(tile), { ms: undefined, passes: new Map() }])));
  const cell = sample => Number.isInteger(sample?.repeat) && repeats[sample.repeat]?.get(address(sample));
  for (const tile of result.tiles) {
    const entry = cell(tile);
    if (!entry || !timing(tile.ms) || tile.ms === 0) fail(`unexpected or invalid tile timing: ${JSON.stringify(tile)}`);
    else if (entry.ms !== undefined) fail(`duplicate tile timing: repeat ${tile.repeat}, ${address(tile)}`);
    else entry.ms = tile.ms;
  }
  for (const pass of result.passes) {
    const entry = cell(pass);
    if (!entry || !timing(pass.ms) || compile.get(pass.pass)?.kind !== 'tile') fail(`unexpected or invalid pass timing: ${JSON.stringify(pass)}`);
    else if (entry.passes.has(pass.pass)) fail(`duplicate pass timing: repeat ${pass.repeat}, ${address(pass)}, ${pass.pass}`);
    else entry.passes.set(pass.pass, pass.ms);
  }

  const perRepeat = [],
    byTile = new Map(),
    byPass = new Map();
  if (!result.tiles.length) fail('zero tile timings (timer unavailable, disjoint or no successful draw)');
  for (const [repeat, cells] of repeats.entries()) {
    let total = 0,
      complete = true;
    for (const [key, { ms, passes }] of cells) {
      if (ms === undefined) {
        complete = false;
        if (result.tiles.length) fail(`missing tile timing: repeat ${repeat}, ${key}`);
        continue;
      }
      const passTotal = [...passes.values()].reduce((sum, value) => sum + value, 0);
      if (!passes.size || Math.abs(passTotal - ms) > 1e-8 * Math.max(1, ms)) {
        complete = false;
        fail(`incomplete pass timings: repeat ${repeat}, ${key}, passes sum to ${passTotal} ms for a ${ms} ms tile`);
        continue;
      }
      total += ms;
    }
    if (!complete) continue;
    perRepeat.push(total / cells.size);
    for (const [key, { ms, passes }] of cells) {
      append(byTile, key, ms);
      for (const [pass, value] of passes) append(byPass, pass, value);
    }
  }

  const expectedDumps = new Set(options.tiles.slice(0, options.dump).map(address));
  const seen = new Set();
  for (const dump of result.dumps) {
    const key = dump && address(dump);
    if (!expectedDumps.has(key)) fail(`unexpected plane dump: ${key}`);
    else if (seen.has(key)) fail(`duplicate plane dump: ${key}`);
    else seen.add(key);
    if (dump?.stable !== true) fail(`unstable plane dump: ${key} changed between first and last counted repeats`);
    if (dump?.planes?.length !== 3 || !Array.isArray(dump.planes) || !dump.planes.every(plane => typeof plane === 'string' && plane.length > 0)) fail(`expected three RGBA8 planes for ${key}`);
  }
  for (const key of expectedDumps) if (!seen.has(key)) fail(`missing plane dump: ${key}`);

  const sumMedian = key => {
    const values = [...compile.values()].map(row => row[key].median);
    return values.length && values.every(Number.isFinite) ? values.reduce((sum, value) => sum + value, 0) : null;
  };
  return {
    errors,
    family: result.family,
    recipe: result.recipe,
    variant: result.variant,
    renderer: result.renderer,
    timer: result.timer,
    worldWidth: result.worldWidth,
    tilePerTileMs: stats(perRepeat),
    tiles: byKey(byTile),
    passes: byKey(byPass),
    world,
    compile: [...compile.values()],
    compileSum: { linkMedianMs: sumMedian('linkMs'), firstDrawMedianMs: sumMedian('firstDrawMs') },
    stable: result.dumps.length === expectedDumps.size && result.dumps.every(dump => dump?.stable === true),
  };
}

export function benchVerdict(backends, styles, records) {
  return backends.flatMap(backend => {
    const run = records[backend];
    if (run?.status !== 'ok') return [`${backend}: ${run?.error ?? run?.status ?? 'missing backend result'}`];
    const errors = run.load?.loaded === false ? [] : [`${backend}: generation load gauge exceeded 25 s or is missing`];
    for (const error of run.errors ?? []) errors.push(`${backend}: page error: ${error}`);
    for (const style of styles) {
      const result = run.styles[style];
      if (result?.status !== 'ok') errors.push(`${backend}/${style}: ${result?.error ?? result?.status ?? 'missing style result'}`);
    }
    return errors;
  });
}
