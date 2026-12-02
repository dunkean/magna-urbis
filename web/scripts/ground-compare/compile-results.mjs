import { createHash } from 'node:crypto';
import { qualificationRenderer } from './inputs.mjs';

export function childFailure(child) {
  if (child.error) return child.error.message;
  if (child.signal) return `terminated by ${child.signal}`;
  if (child.status !== 0) return `exit status ${child.status ?? 'unavailable'}`;
}

/** Match collection output against an independent enumeration of the real assembler's pass graph. */
export function collectedPrograms(expected, dumps, only) {
  const errors = [],
    programs = [];
  const required = new Map();
  for (const program of expected) {
    if (required.has(program.file)) errors.push(`Duplicate assembled program ${program.file}`);
    required.set(program.file, program);
  }
  const selected = expected.filter(program => !only || program.file.includes(only));
  if (!selected.length) errors.push(only ? `No assembled program matches --only ${only}` : 'The assembler returned no ground programs');
  for (const file of dumps.keys()) if (!required.has(file)) errors.push(`Unexpected GLSL dump ${file}`);
  for (const program of selected) {
    if (!dumps.has(program.file)) errors.push(`Missing GLSL dump ${program.file} (${program.family}/${program.pass})`);
    else if (createHash('sha256').update(dumps.get(program.file)).digest('hex') !== program.sha256) errors.push(`Incomplete or mismatched GLSL dump ${program.file}`);
    else programs.push(program);
  }
  return { programs, errors };
}

export function driverResults(child, backends) {
  const errors = [],
    results = {};
  const failure = childFailure(child);
  if (failure) errors.push(`driver process: ${failure}`);
  for (const line of (child.stdout ?? '').split(/\r?\n/)) {
    const hit = /^(d3d11|vulkan): (OK|FAILED) (\S+) ms cold, (\d+) bytes stripped, (\d+) active uniforms, (.+)$/.exec(line);
    if (!hit) continue;
    const [, backend, verdict, ms, bytes, uniforms, renderer] = hit;
    if (!backends.includes(backend)) errors.push(`unexpected driver result for ${backend}`);
    if (results[backend]) errors.push(`duplicate driver result for ${backend}`);
    const coldMs = ms === '-' ? null : Number(ms);
    const ok = verdict === 'OK';
    results[backend] = { ok, coldMs, bytes: Number(bytes), uniforms: Number(uniforms), renderer };
    if (!ok) errors.push(`${backend}: compile/link failed`);
    if (!Number.isFinite(coldMs) || coldMs < 0 || !Number.isSafeInteger(Number(bytes)) || Number(bytes) <= 0) errors.push(`${backend}: invalid cold link or source-size result`);
    if (!qualificationRenderer(renderer, backend)) errors.push(`${backend}: unexpected renderer ${renderer}`);
  }
  for (const backend of backends) if (!results[backend]) errors.push(`missing driver result for ${backend}`);
  return { results, errors };
}

export function compileVerdict(collection, collectionErrors, rows) {
  const budgetFailure = childFailure(collection);
  const budget = { qualified: !budgetFailure, error: budgetFailure };
  const driver = { qualified: !collectionErrors.length && rows.length > 0 && rows.every(row => !row.errors.length), collectionErrors };
  return { qualified: budget.qualified && driver.qualified, budget, driver };
}
