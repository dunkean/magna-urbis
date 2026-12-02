// Compile the real ground pass graph on the RTX 4090, and retain the separate source-budget and driver verdicts.
import { spawnSync } from 'node:child_process';
import { appendFile, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { childFailure, collectedPrograms, compileVerdict, driverResults } from './ground-compare/compile-results.mjs';
import { registerPath, selectedBackends, web } from './ground-compare/inputs.mjs';

const { values } = parseArgs({ options: { backend: { type: 'string', default: 'both' }, only: { type: 'string' }, out: { type: 'string' }, register: { type: 'string' } } });
const backends = selectedBackends(values.backend);
if (values.only === '') throw Error('--only needs a nonempty family or pass substring');
const register = await registerPath(values.register);
const dump = join(web, 'out/gpu-bake/assembled');
const inventory = join(dump, 'inventory.json');
const output = resolve(values.out ?? join(web, 'out/gpu-bake', `compile-${new Date().toISOString().replaceAll(/[:.]/g, '-')}.json`));
const collectionErrors = [];
const rows = [];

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
  collectionErrors.push(`Could not enumerate the assembler pass graph: ${error.message}`);
}
for (const error of collectionErrors) console.error(error);

const session = `ground compile PID ${process.pid}`;
const logWindow = (state, note) => {
  const now = new Date();
  const stamp = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' ');
  return appendFile(register, `${stamp} — ${state} GPU ${session}, RTX 4090 0x2684, ${note}.\r\n`);
};
if (programs.length) {
  await logWindow('IN PROGRESS', 'hold builds and GPU runs until RELEASED');
  try {
    for (const program of programs) {
      // glsl_check owns the existing machine-wide GPU lock and the Chrome affinity.
      const child = spawnSync(process.execPath, [join(web, 'scripts/glsl_check.mjs'), '--gpu', '4090', '--backend', values.backend, join(dump, program.file)], { cwd: web, encoding: 'utf8' });
      const { results, errors } = driverResults(child, backends);
      rows.push({ ...program, results, errors, ...(errors.length && { stdout: child.stdout, stderr: child.stderr }) });
      for (const error of errors) console.error(`${program.file}: ${error}`);
      if (errors.length) console.error([child.stdout, child.stderr].filter(Boolean).join('\n').trim());
      const cell = backend => (results[backend] ? `${results[backend].ok ? '' : 'FAILED '}${results[backend].coldMs ?? 'unavailable'} ms` : 'missing');
      console.log(`${program.file}: ${backends.map(backend => `${backend} ${cell(backend)}`).join(', ')}`);
    }
  } finally {
    await logWindow('RELEASED', 'driver checks ended');
  }
}

console.log(`\n| Program | Stripped bytes | Samplers | ${backends.join(' | ')} |`);
console.log(`|---|---|---|${backends.map(() => '---|').join('')}`);
for (const row of rows) {
  const cells = backends.map(backend => {
    const result = row.results[backend];
    return result ? `${result.ok ? '' : 'FAILED '}${result.coldMs ?? 'unavailable'} ms` : 'missing';
  });
  console.log(`| ${row.family}/${row.pass} | ${row.strippedBytes} | ${row.samplers} | ${cells.join(' | ')} |`);
}

const verdict = compileVerdict(collection, collectionErrors, rows);
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ ...verdict, requestedBackends: backends, only: values.only, collection: { status: collection.status, signal: collection.signal, error: childFailure(collection) }, rows }, null, 2));
console.log(
  `\nSource budget: ${verdict.budget.qualified ? 'passed' : `FAILED (${verdict.budget.error})`}. Driver qualification: ${verdict.driver.qualified ? 'passed' : 'FAILED'} (${rows.filter(row => !row.errors.length).length}/${rows.length} checked programs).\nDetails: ${output}`,
);
process.exitCode = verdict.qualified ? 0 : 1;
