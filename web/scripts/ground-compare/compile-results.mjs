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
  const fragments = new Set(),
    vertices = new Map();
  for (const program of expected) {
    if (fragments.has(program.file)) errors.push(`Duplicate assembled program ${program.file}`);
    fragments.add(program.file);
    if (program.vertexFile) {
      if (vertices.has(program.vertexFile) && vertices.get(program.vertexFile) !== program.vertexSha256) errors.push(`Conflicting vertex sources for ${program.vertexFile}`);
      vertices.set(program.vertexFile, program.vertexSha256);
    }
  }
  for (const file of vertices.keys()) if (fragments.has(file)) errors.push(`File appears as both a vertex and fragment source: ${file}`);
  const selected = expected.filter(program => !only || program.file.includes(only));
  if (!selected.length) errors.push(only ? `No assembled program matches --only ${only}` : 'The assembler returned no ground programs');
  for (const file of dumps.keys()) if (!fragments.has(file) && !vertices.has(file)) errors.push(`Unexpected GLSL dump ${file}`);
  for (const program of selected) {
    const sources = [[program.file, program.sha256]];
    if (program.vertexFile) sources.push([program.vertexFile, program.vertexSha256]);
    const before = errors.length;
    for (const [file, hash] of sources) {
      if (!dumps.has(file)) errors.push(`Missing GLSL dump ${file} (${program.family}/${program.pass})`);
      else if (createHash('sha256').update(dumps.get(file)).digest('hex') !== hash) errors.push(`Incomplete or mismatched GLSL dump ${file}`);
    }
    if (errors.length === before) programs.push(program);
  }
  return { programs, errors };
}

export function driverResults(programs, backends, batches) {
  const rows = new Map(programs.map(program => [program.file, { ...program, results: {}, errors: [] }]));
  const errors = [];
  for (const backend of backends) {
    const batch = batches[backend];
    if (batch?.error) errors.push(`${backend} batch: ${batch.error}`);
    else if (!qualificationRenderer(batch?.renderer, backend)) errors.push(`${backend}: unexpected renderer ${batch?.renderer ?? 'unavailable'}`);
    for (const { file, ...result } of batch?.rows ?? []) {
      const row = rows.get(file);
      if (!row) errors.push(`${backend}: unexpected driver result for ${file}`);
      else if (row.results[backend]) errors.push(`${backend}: duplicate driver result for ${file}`);
      else {
        row.results[backend] = { ...result, renderer: batch.renderer, bytes: row.strippedBytes };
        if (result.ok !== true) row.errors.push(`${backend}: compile/link failed`);
        if (!Number.isFinite(result.coldMs) || result.coldMs < 0 || !Number.isSafeInteger(result.uniforms) || result.uniforms < 0) row.errors.push(`${backend}: invalid cold link or uniform count`);
      }
    }
    for (const row of rows.values()) if (!row.results[backend]) row.errors.push(`missing driver result for ${backend}`);
  }
  return { rows: [...rows.values()], errors };
}

export function compileVerdict(collection, collectionErrors, rows, batchErrors = []) {
  const budgetFailure = childFailure(collection);
  const budget = { qualified: !budgetFailure, error: budgetFailure };
  const driver = { qualified: !collectionErrors.length && !batchErrors.length && rows.length > 0 && rows.every(row => !row.errors.length), collectionErrors, batchErrors };
  return { qualified: budget.qualified && driver.qualified, budget, driver };
}
