// Compiles every GPU ground bake program on the RTX 4090 (ANGLE D3D11 and Vulkan) and fails on any compile or link error.
// node web/scripts/ground_compile_all.mjs [--backend both|d3d11|vulkan] [--only <substring>]
//
// The programs come from the real assembler: GROUND_DUMP=1 makes tests/groundProgramBudget.test.ts write every pass of every
// family in GROUND_FAMILIES (out/gpu-bake/assembled/<family>-<pass>.glsl). A program depends only on its family and pass:
// recipes pick a family through `matches` and differ by uniforms, never by source, so one compile per (family, pass) covers
// every recipe the style specs produce (painted, paper presets, cavern, physical, physical-looks and each look).
//
// Each program goes through glsl_check.mjs (which takes the shared GPU lock, pins Chrome to cores 9-23 and closes Chrome in
// finally). Never wrap this script in a shell timeout. Run node itself on cores 0-8, e.g. `cmd /c start /b /wait /affinity 1FF node ...`.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = fileURLToPath(new URL('..', import.meta.url));
const dump = join(web, 'out', 'gpu-bake', 'assembled');
const args = process.argv.slice(2);
const option = name => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const backend = option('--backend') ?? 'both';
const only = option('--only');

// 1. The real assembler's dump, fresh.
rmSync(dump, { recursive: true, force: true });
// The dump is written while the suite is collected, before its assertions: a budget failure there does not stop this script.
spawnSync('npx vitest run --project fast tests/groundProgramBudget.test.ts', { cwd: web, env: { ...process.env, GROUND_DUMP: '1' }, stdio: 'ignore', shell: true });
if (!existsSync(dump)) throw new Error('GROUND_DUMP wrote nothing: tests/groundProgramBudget.test.ts did not assemble the families');
const files = readdirSync(dump)
  .filter(file => file.endsWith('.glsl') && (!only || file.includes(only)))
  .sort();
if (!files.length) throw new Error(`No assembled pass in ${dump}`);

// 2. One glsl_check per program; it prints one line per backend ("d3d11: OK 123 ms cold, ...").
const rows = [];
let failed = 0;
for (const file of files) {
  const run = spawnSync(process.execPath, [join(web, 'scripts', 'glsl_check.mjs'), '--gpu', '4090', '--backend', backend, join(dump, file)], { cwd: web, encoding: 'utf8' });
  const out = `${run.stdout}\n${run.stderr}`;
  const result = {};
  for (const line of out.split('\n')) {
    const hit = /^(d3d11|vulkan): (OK|FAILED) (\S+) ms cold, (\d+) bytes stripped/.exec(line);
    if (hit) result[hit[1]] = { ok: hit[2] === 'OK', ms: hit[3], bytes: Number(hit[4]) };
  }
  const backends = backend === 'both' ? ['d3d11', 'vulkan'] : [backend];
  const ok = run.status === 0 && backends.every(b => result[b]?.ok);
  if (!ok) {
    failed++;
    console.error(`FAILED ${file}\n${out.trim()}\n`);
  }
  const cell = b => (result[b] ? `${result[b].ok ? '' : 'FAILED '}${result[b].ms} ms` : 'no result');
  rows.push([file.replace(/\.glsl$/, ''), result[backends[0]]?.bytes ?? '-', ...backends.map(cell)]);
  console.log(`${file}: ${backends.map(b => `${b} ${cell(b)}`).join(', ')}`);
}

// 3. The table, then the verdict.
console.log(`\n| Program | Stripped | ${(backend === 'both' ? ['D3D11', 'Vulkan'] : [backend]).join(' | ')} |`);
console.log(`|---|---|${backend === 'both' ? '---|---|' : '---|'}`);
for (const row of rows) console.log(`| ${row.join(' | ')} |`);
console.log(`\n${files.length} programs, ${failed} failed.`);
process.exitCode = failed ? 1 : 0;
