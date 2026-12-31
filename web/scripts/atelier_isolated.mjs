import { readFileSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

export async function auditIsolated(server, load, urban, dir) {
  const { isolatedScene, isolatedNames, hasBank, isolatedSiteDesign } = await load('isolatedSites');
  const { sheetSeeds } = await load('sheetReview');
  const { isolated } = JSON.parse(readFileSync('../rust/crates/core/src/urban/services.json'));
  const { sites } = JSON.parse(readFileSync('../rust/crates/core/src/urban/activities.json'));
  const imports = process.argv.includes('--imports');
  const { validateDesign } = await load('geometry');
  const { keptIsolatedScene } = await load('citySource');
  const rows = [];
  const samples = Object.keys(isolated)
    .filter(id => id !== 'activity')
    .concat(sites.map(s => s.id));
  assert.deepEqual(Object.keys(isolatedNames(true)).sort(), [...samples].sort());
  for (const id of samples) {
    // Also round-trip the previously empty river sites. All four
    // cultures exercise the last seed on these working yards.
    const bankWitness = ['forest_sawmill', 'riverside_fulling', 'shipyard'].includes(id);
    for (const culture of ['european-organic', 'myconid-colony', 'elven', 'giant-hold'])
      for (const seed of sheetSeeds) {
        if (imports && !(culture === 'european-organic' && seed === sheetSeeds[0]) && !(bankWitness && seed === sheetSeeds.at(-1))) continue;
        const row = { id, culture, seed, river: hasBank(id) };
        rows.push(row);
        try {
          const { model, requests, siteKey } = isolatedScene(urban, id, culture, seed);
          row.siteKey = siteKey;
          if (!Object.hasOwn(isolated, id)) assert.equal(requests[0]?.programme?.activity?.template, id);
          if (imports) {
            const design = await isolatedSiteDesign(requests, isolatedNames(true)[id], id);
            const again = validateDesign(JSON.parse(JSON.stringify(design)));
            assert.deepEqual(again.isolated, design.isolated);
            assert(again.isolated?.bodies.length && again.city?.building.pieces.length);
            const preserved = keptIsolatedScene(again);
            assert.equal(preserved?.buildings.length, 1, 'native assembly lost on read');
            assert.equal(preserved.buildings[0].footprint.length, again.isolated.bodies.length);
            assert.equal(again.isolated.template, id, 'activity identity');
            assert(again.levels.every(l => l.parts.every(p => p.siteBody != null && !again.isolated.bodies[p.siteBody].installation)));
            row.imported = again.levels.flatMap(l => l.parts).length;
            assert(row.imported > 0);
          }
          row.roles = requests.map(r => r.programme?.role);
          row.parts = requests.reduce((n, r) => n + (r.preview?.length ?? 0), 0);
          row.massing = requests.reduce((n, r) => n + (r.programme?.massing?.length ?? 0), 0);
          row.faces = model.count / 3;
          if (!row.parts || !row.faces || !model.data.every(Number.isFinite)) row.issue = 'empty or invalid';
          else if (row.massing !== row.parts) row.issue = 'massing';
        } catch (e) {
          row.issue = String(e).slice(0, 200);
        }
      }
  }
  writeFileSync(dir + (imports ? 'isolated-imports.json' : 'isolated.json'), JSON.stringify(rows, null, 2));
  const issues = rows.filter(r => r.issue);
  console.log('cases', rows.length, 'issues', issues.length, issues.slice(0, 3));
  assert.equal(issues.length, 0);
}
