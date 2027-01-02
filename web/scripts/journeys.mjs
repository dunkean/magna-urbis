/** The new interface used end to end in a real browser, one journey at a time (docs/TESTING.md, "journeys").
 *   node scripts/journeys.mjs [--url https://magna-urbis.org] [--only first,card:House,tool:road,tool3d:water,chain:4] [--angle=d3d11]
 * Without --only: every journey. Pictures of the failures and summary.json go to out/journeys. Exit 1 when a step failed. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { runJourney } from './journeys/session.mjs';
import { CARDS, TOOLS, card, chain, culture, first, landscape, large, redrawWall, square, tool, zoom } from './journeys/journeys.mjs';
import { workshop } from './journeys/workshop.mjs';
import { ownHouses } from './journeys/ownHouses.mjs';

const option = (name, fallback) => {
  const at = process.argv.indexOf('--' + name);
  return at < 0 ? fallback : process.argv[at + 1];
};
const url = option('url', 'http://127.0.0.1:5180'),
  out = option('out', 'out/journeys'),
  journeys = {
    first: { body: first, town: false },
    landscape: { body: landscape, town: false, phone: true },
    zoom: { body: zoom, town: false, limit: 300000 },
    large: { body: large, town: false, limit: 480000 },
    redrawWall: { body: redrawWall, town: false, limit: 240000 },
    culture: { body: culture, town: false },
    square: { body: square },
    workshop: { body: workshop, limit: 240000 },
    ...Object.fromEntries(['european-organic', 'hanseatic', 'kraal', 'halfling', 'japanese-jokamachi', 'khmer', 'elven'].map(id => [`own:${id}`, { body: ownHouses(id), town: false, limit: 300000 }])),
    ...Object.fromEntries(CARDS.map(level => [`card:${level}`, { body: card(level) }])),
    ...Object.fromEntries(TOOLS.map(id => [`tool:${id}`, { body: tool(id) }])),
    ...Object.fromEntries(['water', 'ground', 'land'].map(id => [`tool3d:${id}`, { body: tool(id, 0.8) }])),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(seed => [`chain:${seed}`, { body: chain(seed), town: false }])),
  },
  wanted = option('only')?.split(',') ?? Object.keys(journeys),
  unknown = wanted.filter(name => !journeys[name]);
if (unknown.length) throw new Error(`Unknown journeys: ${unknown.join(', ')}. Known: ${Object.keys(journeys).join(', ')}`);

mkdirSync(out, { recursive: true });
const results = [];
for (const name of wanted) {
  const { body, ...options } = journeys[name];
  // A long inspector can need more than one 150 s visit. Close Chrome
  // between visits, then resume on the same deterministic town.
  const steps = [];
  let start = 0;
  for (;;) {
    let next;
    const visit = await runJourney(name, { url, out, ...options }, j =>
      body({
        ...j,
        start,
        resumeAt: i => {
          next = i;
        },
      }),
    );
    steps.push(...visit.steps);
    if (next === undefined || visit.failures) break;
    if (next <= start) {
      steps.push({ label: 'inspector', detail: '', notes: ['NO PROGRESS'], ms: 0 });
      break;
    }
    start = next;
  }
  results.push({ name, steps, failures: steps.filter(step => step.notes.length).length });
  writeFileSync(`${out}/summary.json`, JSON.stringify(results, null, 1));
}
const failed = results.flatMap(({ name, steps }) => steps.filter(step => step.notes.length).map(step => `${name} · ${step.label} ${step.detail} ${step.notes.join(' | ')}`));
console.log(`\n${results.length} journeys, ${results.reduce((sum, { steps }) => sum + steps.length, 0)} steps, ${failed.length} failed`);
failed.forEach(line => console.log('  ' + line.slice(0, 400)));
process.exit(failed.length ? 1 : 0);
