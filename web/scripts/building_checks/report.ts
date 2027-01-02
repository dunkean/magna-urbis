/** The table of an audit, worst cases first: npx vite-node scripts/building_checks/report.ts <folder of .jsonl> <out.tsv> */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_STATE, writeAddress, type Detail } from '../../src/gallery/address';
import { KINDS, type Defect } from './defects';

const [folder, out] = process.argv.slice(2);
interface Line {
  culture: string;
  role: string;
  seed: string;
  detail: Detail;
  defects?: Defect[];
  failed?: string;
}
const lines: Line[] = readdirSync(folder)
    .filter(f => f.endsWith('.jsonl'))
    .flatMap(f =>
      readFileSync(`${folder}/${f}`, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(l => JSON.parse(l)),
    ),
  // How bad one metre, one share or one square metre of each is to the eye.
  weight: Record<Defect['kind'], number> = { overhang: 3, floating: 2, door: 3, hidden: 2, open: 1 },
  cases = new Map<string, { line: Line; kind: Defect['kind']; score: number; worst: Defect; seeds: Set<string>; roles: Set<string>; count: number }>();
for (const line of lines)
  for (const d of line.defects ?? []) {
    // The homes of a culture are often one house on many lots: one line for one cause.
    const cause = line.role.startsWith('dwelling') ? d.note.replace(/[\d.]+/g, '').slice(0, 24) : line.role,
      key = `${line.culture}|${cause}|${d.kind}`,
      score = Math.min(d.size, 12) * weight[d.kind],
      known = cases.get(key);
    if (!known) cases.set(key, { line, kind: d.kind, score, worst: d, seeds: new Set([line.seed]), roles: new Set([line.role]), count: 1 });
    else {
      known.count++;
      known.seeds.add(line.seed);
      known.roles.add(line.role);
      if (score > known.score) Object.assign(known, { line, score, worst: d });
    }
  }
const sorted = [...cases.values()].sort((a, b) => b.score - a.score),
  address = (l: Line): string => `http://127.0.0.1:5210/buildings.html${writeAddress({ ...DEFAULT_STATE, type: l.role, detail: l.detail, open: { culture: l.culture, seed: l.seed } })}`;
writeFileSync(
  out,
  [
    'culture\ttype\tdefect\tsize\tseed\tdetail\tseeds with it\ttypes with it\tcount\twhat\taddress',
    ...sorted.map(c => [c.line.culture, c.line.role, c.kind, c.worst.size, c.line.seed, c.line.detail, c.seeds.size, c.roles.size, c.count, c.worst.note, address(c.line)].join('\t')),
  ].join('\n') + '\n',
);
const sound = lines.filter(l => l.defects && !l.defects.length).length;
console.log(`${lines.length} buildings, ${sound} without a defect, ${lines.filter(l => l.failed).length} not built; ${sorted.length} cases`);
console.log(KINDS.map(k => `${k}: ${sorted.filter(c => c.kind === k).length}`).join(', '));
