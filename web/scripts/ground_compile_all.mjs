// Check the bake passes and exact live shader pairs on the capture card (capture_gpu.mjs).
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { inGroundWindow } from './ground-compare/chrome.mjs';
import { childFailure, collectedPrograms, compileVerdict, driverResults } from './ground-compare/compile-results.mjs';
import { registerPath, selectedBackends, web } from './ground-compare/inputs.mjs';
import { compileShaderBatch } from './ground-compare/shader-compile.mjs';

const started = performance.now();
const { values } = parseArgs({ options: { backend: { type: 'string', default: 'both' }, only: { type: 'string' }, out: { type: 'string' }, register: { type: 'string' } } });
const backends = selectedBackends(values.backend);
if (values.only === '') throw Error('--only needs a nonempty family or pass substring');
const register = await registerPath(values.register);
const dump = join(web, 'out/gpu-bake/assembled');
const inventory = join(dump, 'inventory.json');
const output = resolve(values.out ?? join(web, 'out/gpu-bake', `compile-${new Date().toISOString().replaceAll(/[:.]/g, '-')}.json`));
const collectionErrors = [];

await mkdir(dump, { recursive: true });
const dumpFiles = async () => (await readdir(dump)).filter(file => file.endsWith('.glsl')).sort();
for (const file of await readdir(dump)) if (file === 'inventory.json' || file.endsWith('.glsl')) await unlink(join(dump, file));

// Assertions run after collection writes the GLSL. Keep the budget process status and inspect the fresh GLSL even if an assertion fails.
const collection = spawnSync(process.execPath, [join(web, 'node_modules/vitest/vitest.mjs'), 'run', '--project', 'fast', 'tests/groundProgramBudget.test.ts', 'tests/groundCompileInventory.test.ts'], {
  cwd: web,
  env: { ...process.env, GROUND_DUMP: '1', GROUND_INVENTORY: inventory },
  stdio: 'inherit',
});
const dumps = new Map();
for (const file of await dumpFiles()) {
  try {
    dumps.set(file, await readFile(join(dump, file), 'utf8'));
  } catch (error) {
    collectionErrors.push(`Could not read ${file}: ${error.message}`);
  }
}
let programs = [];
try {
  const collected = collectedPrograms(JSON.parse(await readFile(inventory, 'utf8')), dumps, values.only);
  programs = collected.programs;
  collectionErrors.push(...collected.errors);
} catch (error) {
  collectionErrors.push(`Could not enumerate ground and live programs: ${error.message}`);
}
for (const error of collectionErrors) console.error(error);

const batches = {};
let windowError;
if (programs.length) {
  const sources = programs.map(program => ({ file: program.file, vertex: dumps.get(program.vertexFile), fragment: dumps.get(program.file) }));
  try {
    await inGroundWindow({ register, purpose: 'ground compile', run: backends.join('+') }, async withPage => {
      for (const backend of backends) {
        try {
          batches[backend] = await withPage({ backend, cold: true }, async (page, { renderer }) => ({ renderer, ...(await compileShaderBatch(page, sources)) }));
          const batch = batches[backend];
          console.log(`${backend}: ${batch.rows.length} cold pairs, ${Math.round(batch.linkWallMs)} ms batch link wall (${batch.parallel ? 'parallel polling' : 'synchronous link status'})`);
        } catch (error) {
          batches[backend] = { error: error.message };
        }
      }
    });
  } catch (error) {
    windowError = error.message;
  }
}
const { rows, errors: batchErrors } = driverResults(programs, backends, batches);
if (windowError) batchErrors.push(`GPU window: ${windowError}`);
for (const error of batchErrors) console.error(error);
for (const row of rows) {
  for (const error of row.errors) console.error(`${row.file}: ${error}`);
  for (const [backend, result] of Object.entries(row.results)) if (!result.ok && result.log) console.error(`${row.file} ${backend}: ${result.log}`);
}

console.log(`\n| Program | Stripped bytes | Samplers | ${backends.join(' | ')} |`);
console.log(`|---|---|---|${backends.map(() => '---|').join('')}`);
for (const row of rows) {
  const cells = backends.map(backend => {
    const result = row.results[backend];
    return result ? `${result.ok ? '' : 'FAILED '}${Number.isFinite(result.coldMs) ? Math.round(result.coldMs) + ' ms' : 'unavailable'}` : 'missing';
  });
  console.log(`| ${row.family}/${row.pass} | ${row.strippedBytes} | ${row.samplers} | ${cells.join(' | ')} |`);
}

const verdict = compileVerdict(collection, collectionErrors, rows, batchErrors);
const elapsedMs = Math.round(performance.now() - started);
const batchSummary = Object.fromEntries(Object.entries(batches).map(([backend, { rows: linked, ...batch }]) => [backend, { ...batch, checked: linked?.length ?? 0 }]));
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ ...verdict, elapsedMs, requestedBackends: backends, only: values.only, collection: { status: collection.status, signal: collection.signal, error: childFailure(collection) }, batches: batchSummary, rows }, null, 2));
console.log(
  `\nSource budget: ${verdict.budget.qualified ? 'passed' : `FAILED (${verdict.budget.error})`}. Driver qualification: ${verdict.driver.qualified ? 'passed' : 'FAILED'} (${rows.filter(row => !row.errors.length).length}/${rows.length} checked programs, ${(elapsedMs / 1000).toFixed(1)} s total).\nDetails: ${output}`,
);
process.exitCode = verdict.qualified ? 0 : 1;
