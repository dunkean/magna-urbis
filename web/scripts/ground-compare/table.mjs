// Summarise a paired compare run from its manifests and raw records.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { usableRun } from './compare-results.mjs';
import { defaultCadence } from './cadence.mjs';
import { runsDir } from './inputs.mjs';
import { compile, displayStats, median, navigationStats, readiness } from './metrics.mjs';

const [base, candidate, cadence = process.env.COMPARE_CADENCE ?? defaultCadence] = process.argv.slice(2);
if (![base, candidate].every(label => /^[\w-]+$/.test(label ?? '')) || !['default', 'uncapped'].includes(cadence)) throw Error('Usage: node table.mjs <base-label> <candidate-label> [default|uncapped]');
const reportDir = dirname(runsDir);
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const link = (label, file) => `[${label}](${relative(reportDir, file).replaceAll('\\', '/')})`;

async function latest(label, backend) {
  const dir = join(runsDir, label);
  const files = await readdir(dir).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  for (const name of files
    .filter(file => file.startsWith(backend + '-') && file.endsWith('-manifest.json'))
    .sort()
    .reverse()) {
    const file = join(dir, name);
    const manifest = await json(file);
    if (!manifest.trial && manifest.cadence === cadence) {
      const raw = await Promise.all(manifest.records.map(({ filename }) => json(join(dir, basename(filename)))));
      return { file, manifest, raw };
    }
  }
}

const fmt = value => (value === null ? '—' : value.toFixed(2));
function summary(values) {
  const samples = values.filter(Number.isFinite);
  return { median: median(samples), range: samples.length ? ` (${fmt(Math.min(...samples))}–${fmt(Math.max(...samples))}, n=${samples.length})` : '' };
}
const metrics = {
  'ground cold link wall': record => (record.pass === 'cold' ? compile(record, 'style', 'ground')?.wall : null),
  'ground cold link main-thread blocking': record => (record.pass === 'cold' ? compile(record, 'style', 'ground')?.block : null),
  'programs ready': record => readiness(record)?.programs,
  'first useful frame': record => readiness(record)?.first,
  'visible complete': record => readiness(record)?.visible,
  'first exact frame': record => readiness(record)?.exact,
  'first gesture after idle': record => navigationStats(record)?.firstGesture,
  'pan settle': record => navigationStats(record)?.pan,
  'gestures frame median': record => navigationStats(record)?.p50,
  'gestures frame p90': record => navigationStats(record)?.p90,
};
for (const mode of ['top', 'tilt', 'orbit']) {
  for (const [label, key] of [
    ['GPU frame', 'gpu'],
    ['CPU frame', 'cpu'],
    ['presented interval', 'interval'],
  ]) {
    metrics[`${mode} ${label} median`] = record => displayStats(record, mode)?.[key];
    metrics[`${mode} ${label} p90`] = record => displayStats(record, mode)?.[key + '90'];
  }
}

let qualified = true;
const lines = [
  '# V2 ground comparison',
  '',
  `${base} → ${candidate}. Chrome cadence \`${cadence}\`. Times in ms, with min–max and sample count per cell.`,
  'Raw runs preserve link observations, actual exact-frame checks, navigation frames, context events and excluded loaded generations.',
];
for (const backend of ['d3d11', 'vulkan']) {
  const [a, b] = await Promise.all([latest(base, backend), latest(candidate, backend)]);
  const platform = run => [...new Set(run.raw.filter(usableRun).map(record => JSON.stringify([record.renderer, record.chrome, record.viewport])))].sort();
  const comparable = !!(
    a?.manifest.qualified &&
    b?.manifest.qualified &&
    a.manifest.fixtureHash === b.manifest.fixtureHash &&
    JSON.stringify([...a.manifest.expected].sort()) === JSON.stringify([...b.manifest.expected].sort()) &&
    JSON.stringify(platform(a)) === JSON.stringify(platform(b))
  );
  qualified &&= comparable;
  lines.push('', `## ${backend}`, '', comparable ? 'Complete paired coverage.' : 'Unqualified coverage or mismatched fixture, requested runs or browser configuration.', '');
  for (const [label, run] of [
    [base, a],
    [candidate, b],
  ]) {
    if (!run) lines.push(`- ${label} missing a run manifest.`);
    else {
      const loaded = run.raw.filter(record => record.load?.loaded).length;
      lines.push(`- ${label} excluded ${loaded} loaded run(s). ${link('Run manifest', run.file)}`);
      for (const error of run.manifest.errors) lines.push(`    - ${error}`);
    }
  }
  if (!a || !b) continue;
  const styles = new Set([...a.manifest.expected, ...b.manifest.expected].map(key => key.split('/')[0]));
  lines.push('', `| Style | Pass | Metric | ${base} | ${candidate} | Delta |`, '|---|---|---|---|---|---|');
  for (const style of styles)
    for (const pass of ['cold', 'warm']) {
      const select = run => run.raw.filter(record => record.style === style && record.pass === pass && usableRun(record));
      const baseRuns = select(a),
        candidateRuns = select(b);
      for (const [name, measure] of Object.entries(metrics)) {
        const before = summary(baseRuns.map(measure)),
          after = summary(candidateRuns.map(measure));
        if (before.median === null && after.median === null) continue;
        const delta = comparable && before.median !== null && after.median !== null ? after.median - before.median : null;
        lines.push(`| ${style} | ${pass} | ${name} | ${fmt(before.median)}${before.range} | ${fmt(after.median)}${after.range} | ${fmt(delta)} |`);
      }
    }
}
const file = join(reportDir, `${base}-${candidate}-${cadence}.md`);
await mkdir(reportDir, { recursive: true });
await writeFile(file, lines.join('\n') + '\n');
console.log(`${qualified ? 'Comparable runs' : 'Unqualified coverage'}: ${file}`);
process.exitCode = qualified ? 0 : 1;
