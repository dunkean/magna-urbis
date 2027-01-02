/** Looks for the defects of every building of the gallery, outside the browser: npx vite-node scripts/building_checks/run.ts <out.jsonl> <part>/<parts> [how many seeds, or a list such as 1-2,1-3] [details] [culture,...] [roles, a pattern] */
import { appendFileSync, writeFileSync } from 'node:fs';
import { roofModeOf, type Detail } from '../../src/gallery/address';
import { buildingTypes, CULTURE_ROWS, roleIn } from '../../src/gallery/rows';
import { FIRST_SEEDS, seedsOf } from '../../src/gallery/seeds';
import { defects } from './defects';
import { facesOf, startEngine } from './faces';
import { solidOf } from './solidity';

const [out, part = '0/1', seeds = '3', details = 'ultra,high', cultures = '', wanted = ''] = process.argv.slice(2),
  [mine, parts] = part.split('/').map(Number),
  jobs = CULTURE_ROWS.filter(row => !cultures || cultures.split(',').includes(row.culture)).flatMap(({ culture }) =>
    buildingTypes()
      .flatMap(({ type, roles }) => (roles.length ? roles : [type]))
      .filter(role => new RegExp(wanted).test(role) && roleIn(culture, role))
      .flatMap(role => (seeds.includes('-') ? seeds.split(',') : seedsOf(FIRST_SEEDS).slice(0, Number(seeds))).flatMap(seed => details.split(',').map(detail => ({ culture, role, seed, detail: detail as Detail })))),
  );
/** Peoples who live in ruins: an open roof is theirs. */
const RUINED = new Set(['necropolis', 'post-apocalyptic-ruins']);
writeFileSync(out, '');
startEngine();
const from = performance.now();
let done = 0;
for (const [i, job] of jobs.entries()) {
  if (i % parts !== mine) continue;
  const line = await facesOf({ ...job, detail: roofModeOf(job.detail) })
    .then(faces => ({ ...job, faces: faces.length, defects: defects(solidOf(faces)).filter(d => d.kind !== 'open' || !RUINED.has(job.culture)) }))
    .catch((error: unknown) => ({ ...job, failed: String(error).slice(0, 200) }));
  appendFileSync(out, JSON.stringify(line) + '\n');
  if (++done % 200 === 0) console.log(part, done, Math.ceil(jobs.length / parts), Math.round((performance.now() - from) / done) + ' ms each');
}
console.log(part, 'done', done, Math.round((performance.now() - from) / 1000) + ' s');
