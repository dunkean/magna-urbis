/** Inside against outside, for the buildings of the gallery: npx vite-node scripts/inside_outside.ts cards|plans|count <folder> [seeds] [culture,...] [role,...|all]
 * `cards` writes cards.jsonl (what the page gives the planner) and blind.jsonl (the same without the walls seen); `plans` answers with the
 * planner of the page (natively: `cargo run -p magna-urbis-interiors --example replay -- cards.jsonl plans.jsonl`); `count` compares the plans with the walls. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { shownBuilding } from '../src/gallery/produce';
import { CULTURE_ROWS } from '../src/gallery/rows';
import { FIRST_SEEDS, seedsOf } from '../src/gallery/seeds';
import { hasRoof, houseOf, placedHouse, roleOf, type House } from '../src/v2/interiors/card';
import type { InteriorCard, InteriorPlan, PlanDoor, PlanStorey, Point, SeenOpening } from '../src/v2/interiors/contract';
import { fitFront } from '../src/v2/interiors/fitFront';
import { isTent } from '../src/v2/interiors/plans';
import { streetFront } from '../src/v2/interiors/streetDoor';
import { cultureRoles } from '../src/v2/urbanEditOptions';
import { initSync, interior_plan_json } from '../../rust/pkg/interiors/magna_urbis_interiors_wasm.js';
import { engineOf } from './inside_outside_engine';

/** The first of them that the culture builds. */
const OF: Record<string, string[]> = {
  inn: ['commerce.inn', 'commerce.caravanserai', 'commerce.tavern', 'commerce.hotel'],
  palace: ['elite.palace', 'civic.palace', 'elite.kancha-palace', 'civic.yamen'],
  prison: ['civic.prison'],
  hospital: ['civic.hospital', 'civic.maristan', 'civic.infirmary'],
  market: ['commerce.market.hall', 'commerce.warehouse.market', 'commerce.market.gate'],
  townhall: ['civic.townhall', 'civic.hall', 'civic.council-house'],
  castle: ['defence.castle', 'defence.keep', 'defence.fort', 'defence.fortress', 'defence.kasbah'],
  hotel: ['commerce.hotel'],
  boatshed: ['craft.boatshed'],
  clocktower: ['civic.clocktower', 'civic.drum-tower', 'civic.clockwork'],
  firestation: ['civic.fire-station'],
  pyramid: ['worship.temple.major', 'worship.pyramid-precinct', 'worship.ziggurat', 'worship.huaca'],
  cathedral: ['worship.cathedral', 'worship.mosque.friday', 'worship.pagoda', 'worship.stupa'],
  monastery: ['worship.monastery', 'civic.madrasa', 'civic.calmecac'],
  tomb: ['funerary.mausoleum'],
  theatre: ['civic.theatre', 'civic.stadium', 'civic.arena', 'civic.amphitheatre'],
  school: ['civic.school', 'civic.academy', 'civic.university', 'civic.library'],
  bath: ['civic.bathhouse', 'civic.hammam', 'civic.thermae'],
  guildhall: ['civic.guildhall', 'commerce.exchange', 'civic.customs'],
  barracks: ['defence.barracks', 'defence.arsenal'],
  tower: ['defence.tower', 'housing.tower', 'commerce.skyscraper'],
  offices: ['commerce.office-block', 'commerce.bank', 'commerce.mall', 'commerce.department-store'],
  store: ['storage.granary', 'commerce.warehouse', 'storage.horreum', 'storage.qollqa'],
  workshop: ['craft.smithy', 'craft.workshop', 'craft.factory'],
  manor: ['elite.manor', 'elite.villa'],
  worship: ['worship.parish', 'worship.temple', 'worship.masjid', 'worship.shrine', 'worship.chapel', 'worship.church'],
};

const [what, folder, seeds = '3', cultures = '', roles = ''] = process.argv.slice(2),
  ROLES = roles ? roles.split(',') : ['dwelling.house', 'dwelling.townhouse', 'dwelling.courtyard', 'dwelling.mansion', 'dwelling.farm', 'dwelling.shop', ...Object.keys(OF)];
const lines = <T>(name: string): T[] =>
  readFileSync(`${folder}/${name}`, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line) as T);

async function cards(): Promise<void> {
  const engine = engineOf();
  const out: string[] = [],
    blind: string[] = [];
  let failed = 0,
    longest = 0,
    spent = 0;
  for (const { culture } of CULTURE_ROWS.filter(row => !cultures || cultures.split(',').includes(row.culture)))
    for (const [type, role] of roles === 'all'
      ? cultureRoles(culture).map(role => [role, role])
      : ROLES.flatMap(type =>
          (OF[type] ?? [type])
            .filter(role => role.startsWith('dwelling') || cultureRoles(culture).includes(role))
            .slice(0, 1)
            .map(role => [type, role]),
        ))
      for (const seed of seedsOf(FIRST_SEEDS).slice(0, Number(seeds))) {
        try {
          const { shown, facts } = await shownBuilding(engine, { culture, role, seed });
          const from = performance.now(),
            house: House | undefined = hasRoof(shown) ? placedHouse(shown, [], facts.floors, facts.height) : undefined;
          longest = Math.max(longest, performance.now() - from);
          spent += performance.now() - from;
          if (!house || house.atelier || !house.card.outside) {
            if (house && !house.atelier) console.log('no walls read', culture, role, seed);
            continue;
          }
          // What the planner was given before it saw the walls.
          const { outside, ...rest } = house.card,
            card = { ...rest, bodies: houseOf(shown, roleOf(shown), [], facts.floors, facts.height)!.card.bodies, ...(!rest.front && { facadeWidth: streetFront(shown, [])?.width }) },
            tag = { case: `${culture}~${type}~${seed}~${role}` };
          out.push(JSON.stringify({ ...house.card, solids: house.solids, ...tag }));
          blind.push(JSON.stringify({ ...card, ...tag }));
        } catch (error) {
          failed++;
          console.log('failed', culture, role, seed, String((error as Error)?.stack ?? error).slice(0, 400));
        }
      }
  writeFileSync(`${folder}/cards.jsonl`, out.join('\n') + '\n');
  writeFileSync(`${folder}/blind.jsonl`, blind.join('\n') + '\n');
  console.log(out.length, 'cards,', failed, 'failed, card', (spent / out.length).toFixed(1), 'ms, longest', Math.round(longest));
}

function plans(): void {
  const module = readFileSync('../rust/pkg/interiors/magna_urbis_interiors_wasm_bg.wasm');
  initSync({ module });
  let longest = 0,
    spent = 0;
  const all = lines<InteriorCard & { case: string }>('cards.jsonl'),
    out = all.map(card => {
      const from = performance.now();
      try {
        return interior_plan_json(JSON.stringify(card), '0');
      } catch (error) {
        console.log('no plan', card.case, String(error).slice(0, 200));
        return 'null';
      } finally {
        spent += performance.now() - from;
        longest = Math.max(longest, performance.now() - from);
      }
    });
  writeFileSync(`${folder}/plans.jsonl`, out.join('\n') + '\n');
  console.log(out.length, 'plans, mean', (spent / out.length).toFixed(1), 'ms, longest', Math.round(longest));
}

const mid = (o: SeenOpening): Point => ({ x: (o.a.x + o.b.x) / 2, y: (o.a.y + o.b.y) / 2 });
const FAULTS = ['openings', 'high lights', 'missing', 'extra', 'off', 'doors missing', 'cut', 'storeys', 'outline', 'no plan'] as const;
type Faults = Record<(typeof FAULTS)[number], number>;
const area = (ring: readonly Point[]): number => Math.abs(ring.reduce((s, p, i) => s + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0)) / 2;

/** The door of a house under a public walk. */
const walk = (storey: PlanStorey, d: PlanDoor): boolean => d.rooms.some(r => r !== null && storey.rooms[r]?.kind === 'porch');
function faults(card: InteriorCard, plan: InteriorPlan): Faults {
  // The upper windows of a nave light the one room they stand over.
  const hall = card.role.startsWith('worship');
  const f = Object.fromEntries(FAULTS.map(k => [k, 0])) as Faults,
    seen = card.outside!.openings,
    floors = Math.max(...card.bodies.map(b => b.floors)),
    storeys = plan?.storeys.slice(0, plan.storeys.length - (plan.attic || 0)) ?? [];
  f.openings = seen.length;
  if (!plan || plan.fallback === 2 || !plan.storeys.length) return { ...f, missing: seen.length, 'no plan': 1 };
  f.storeys = Number(hall ? storeys.length > floors : storeys.length !== floors);
  for (let s = 0; s < Math.max(floors, storeys.length); s++) {
    const storey = storeys[s],
      own = seen.filter(o => o.floor === s),
      held = storey ? [...storey.windows.map(w => ({ ...w, enters: false })), ...storey.doors.filter(d => d.rooms[1] === null || walk(storey, d)).map(d => ({ ...d, enters: true }))] : [];
    for (const o of own) {
      const m = mid(o),
        l = Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y) || 1,
        u = { x: (o.b.x - o.a.x) / l, y: (o.b.y - o.a.y) / l },
        along = (p: Point): number => Math.abs((p.x - m.x) * u.x + (p.y - m.y) * u.y),
        across = (p: Point): number => Math.abs((p.x - m.x) * u.y - (p.y - m.y) * u.x);
      let best = -1;
      held.forEach((h, i) => {
        if (across(h.at) < 1 && along(h.at) < 1 && Math.abs(h.along.x * u.x + h.along.y * u.y) > 0.7 && h.enters === (o.kind !== 'window') && (best < 0 || along(h.at) < along(held[best].at))) best = i;
      });
      if (best < 0 && hall && s) f['high lights']++;
      else if (best < 0) {
        f.missing++;
        if (o.kind !== 'window') f['doors missing']++;
      } else {
        if (along(held[best].at) > 0.15 || across(held[best].at) > 0.75) f.off++;
        held.splice(best, 1);
      }
      if (
        storey?.rooms.some(r => r.outline.some(p => across(p) < 0.7 && along(p) < l / 2 + 0.07 && along(p) < l / 2 && new Set(storey.rooms.flatMap((q, k) => (q.outline.some(v => Math.hypot(v.x - p.x, v.y - p.y) < 0.03) ? [q.zone === undefined ? -1 - k : q.zone] : []))).size > 1))
      )
        f.cut++;
    }
    f.extra += held.filter(h => !h.enters || !walk(storey!, h as unknown as PlanDoor) || (h as unknown as PlanDoor).rooms[1] === null).length;
    if (!storey) continue;
    // The ground the rooms cover against what the walls enclose there.
    const walls = card.bodies.filter(b => b.floors > s).reduce((sum, b) => sum + area(s && b.upper?.[s - 1]?.length ? b.upper[s - 1] : b.outline), 0),
      inside = storey.rooms.reduce((sum, r) => sum + area(r.outline), 0);
    if (walls && Math.abs(inside / walls - 1) > 0.03) f.outline++;
  }
  return f;
}

/** What the page did with a plan drawn without the walls. */
function before(plan: InteriorPlan, card: InteriorCard): InteriorPlan {
  const fitted = fitFront(plan, card);
  return isTent(card) ? { ...fitted, storeys: fitted.storeys.map(storey => ({ ...storey, windows: [] })) } : fitted;
}
function count(): void {
  const all = lines<InteriorCard & { case: string }>('cards.jsonl'),
    table = (name: string): void => {
      if (!existsSync(`${folder}/${name}`)) return;
      const blind = name === 'plans_blind.jsonl' ? lines<InteriorCard>('blind.jsonl') : undefined,
        plans = lines<InteriorPlan>(name).map((plan, i) => (blind ? before(plan, blind[i]) : plan)),
        sum = new Map<string, Faults & { n: number; right: number }>(),
        worst: [number, string][] = [];
      all.forEach((card, i) => {
        const f = faults(card, plans[i]),
          bad = FAULTS.slice(2).reduce((s, k) => s + f[k], 0);
        if (bad)
          worst.push([
            bad,
            `${card.case} ${FAULTS.filter(k => k !== 'openings' && k !== 'high lights' && f[k])
              .map(k => `${k} ${f[k]}`)
              .join(', ')} /${f.openings}`,
          ]);
        for (const key of ['ALL', card.case.split('~')[1]]) {
          const held = sum.get(key) ?? { ...(Object.fromEntries(FAULTS.map(k => [k, 0])) as Faults), n: 0, right: 0 };
          held.n++;
          if (!bad) held.right++;
          for (const k of FAULTS) held[k] += f[k];
          sum.set(key, held);
        }
      });
      console.log('\n' + name + '\n' + ['type'.padEnd(18), 'houses', 'agree', ...FAULTS].join(' | '));
      for (const [key, h] of sum) console.log([key.padEnd(18), h.n, h.right, ...FAULTS.map(k => h[k])].join(' | '));
      writeFileSync(
        `${folder}/${name.replace('.jsonl', '.txt')}`,
        worst
          .sort((a, b) => b[0] - a[0])
          .map(w => w[1])
          .join('\n'),
      );
    };
  table('plans_blind.jsonl');
  table('plans.jsonl');
}
await (what === 'cards' ? cards() : what === 'plans' ? plans() : count());
