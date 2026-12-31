// Run from web with node scripts/atelier_pilot_catalogue.mjs --lodging.
// The frozen envelopes deliberately bypass the volume generator. A new
// exterior must never mask a regression in the old access failures.
import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

export async function auditLodging(load, urban, solver, dir) {
  const { pilotDesign, walkEdited } = await load('pilot');
  const { accessGraph } = await load('accessGraph');
  const { validateDesign } = await load('geometry');
  const { townDesign } = await load('massing');
  const { example } = await load('document');
  const { sheetSeeds } = await load('sheetReview');
  const witnesses = JSON.parse(readFileSync('tests/atelier/inn-witnesses.json', 'utf8'));
  assert.equal(witnesses.length, 15);
  const rows = [];
  const one = async (input, source) => {
    const { role, culture, seed } = input;
    const row = { source, role, culture, seed };
    rows.push(row);
    try {
      const d = await pilotDesign('catalogue', seed, 'pilot', input, seed, async () => solver);
      const storeys = d.levels.map(l => l.fixed ?? l.layout);
      const graph = accessGraph(storeys);
      assert(graph.every(nodes => nodes.every(n => n.reachable)));
      const blocked = walkEdited({ storeys }, solver, d.levels);
      assert.deepEqual(blocked, []);
      row.rooms = storeys.map(s => s.rooms.map(r => r.purpose || r.kind));
      const uses = row.rooms.flat();
      assert(uses.includes('privy'), 'Missing sanitation');
      if (role === 'commerce.inn') assert(!d.generationNote, d.generationNote);
      if (role === 'commerce.caravanserai' && !uses.includes('stable')) {
        assert(d.generationNote?.includes('écurie'), 'Missing stable was not reported');
      }
      row.stairs = storeys.map(s => s.stairs.length);
      row.reduced = d.generationNote;
    } catch (e) {
      row.error = String(e);
    }
  };
  for (const w of witnesses) await one(validateDesign(w), 'v15');
  for (const [role, width, depth] of [
    ['commerce.inn', 26, 30],
    ['commerce.caravanserai', 44, 65],
  ]) {
    for (const culture of ['european-organic', 'medina', 'giant-hold', 'myconid-colony', 'elven'])
      for (const seed of sheetSeeds) {
        const input = await townDesign({ ...example(true, true), culture, role, seed: seed - 1 }, width, depth, 'mu.city', 0.55, { catalogue: true, varyOpenSite: true });
        await one(validateDesign(input), 'native');
      }
  }
  writeFileSync(dir + 'lodging-review.json', JSON.stringify(rows, null, 2));
  for (const [family, list] of Object.entries(Object.groupBy(rows, r => r.source + ' ' + r.role))) {
    const errors = list.filter(x => x.error);
    console.log(family, list.length, 'draws', errors.length, 'refused', list.filter(x => x.reduced).length, 'reduced');
    for (const r of errors.slice(0, 8)) console.log(r.culture, r.seed, r.error.slice(0, 170));
  }
  assert(!rows.some(x => x.error), 'Invalid lodging plan, see lodging-review.json');
}
