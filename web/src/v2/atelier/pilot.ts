/** Local benchmark only. No imports from the normal worker or deployment assets. */
import samples from '../../../../rust/crates/interiors/src/pilot/cases.json';
import { level, part } from './document';
import { validateDesign } from './geometry';
import { clip, footprint, fits, size, type Footprint } from './planFootprint';
import { coreCard, growSite } from './pilotMassing';
import { pilotEnvelope } from './pilotEnvelope';
import { proposeWithAccess, requests } from './propose';
import { habitat, upperSanitation, reuseUpperServices } from './habitat';
import { allocateProgramme } from './programmeEngine';
import { reviseWindows } from './planOpenings';
import { link, sameFlight } from './planStairs';
import { accessGraph, accessIssues } from './accessGraph';
import { addBasement } from './basement';
import { connectCellar } from './catalogueCellar';
import { familyOf, isSite } from '../interiors/families';
import { t } from './catalogue';
import type { Design, InteriorPlan, Level, PlanStorey } from './types';
import type { InteriorCard } from '../interiors/contract';
import type { PilotSelection } from './pilotPanel';
import { PARTITION } from '../interiors/contract';
import { ribbon } from '../../gen/geo/offset';

const cellarCases: Record<string, string> = { khanCellar: 'khan', houseCellar: 'storey' };
export const pilotCases: Record<string, string> = { ...Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, v.label])), khanCellar: t('Caravansérail · cave', 'Caravanserai · cellar'), houseCellar: t('Maison · cave et étage', 'House · cellar and upper floor') };

/** Untrusted optional hint in .mub.json. Older editors can ignore it,
 * and a file without a matching role keeps the ordinary import path. */
export function savedSelection(raw: unknown, design: Design): PilotSelection | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { id, engine, draw, core } = raw as Partial<PilotSelection>;
  if (typeof id !== 'string' || (id !== 'catalogue' && !Object.hasOwn(pilotCases, id))) return;
  if (engine !== 'pilot' && engine !== 'mu') return;
  if (id !== 'catalogue' && samples[(cellarCases[id] ?? id) as keyof typeof samples].card.role !== design.role) return;
  const seed = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 0xffffffff;
  if (!seed(draw) || draw !== design.seed || (core !== undefined && !seed(core))) return;
  return { id, engine, draw, ...(core !== undefined && { core }) };
}

interface Module {
  default(): Promise<unknown>;
  pilot_plan_json(card: string, draw: string): string;
  pilot_walk_json?(storeys: string, ground: number, partitions?: Float64Array): string;
  pilot_reroll_json(card: string, draw: string, core: string, fixed: string): string;
  pilot_extension_json(card: string, draw: string, core: string, floor: number, top: boolean): string;
}
let pending: Promise<Module> | undefined;
async function load(): Promise<Module> {
  const url = new URL('./pilot/magna_urbis_interiors_wasm.js', document.baseURI).href;
  const module: Module = await import(/* @vite-ignore */ url);
  await module.default();
  return module;
}
const getModule = () =>
  (pending ??= load().catch(error => {
    pending = undefined;
    throw error;
  }));

function example(id: string, draw: number, massingSeed?: number): Design {
  const { card: input, label } = samples[id as keyof typeof samples];
  const card = coreCard(input, massingSeed);
  const khan = id === 'khan';
  const levels = Array.from({ length: Math.max(...card.bodies.map(b => b.floors)) }, (_, i) =>
    level(
      card.bodies.filter(b => b.floors > i).map(b => part({ outer: structuredClone(b.outline), holes: [] })),
      khan ? 2.5 : 3.2,
    ),
  );
  return { version: 1, name: label + ' · ' + draw, role: card.role, culture: 'european-organic', seed: draw, levels, entrance: { ...card.entrance }, variant: 'auto', ...(khan ? { lot: { width: 25, depth: 33, wealth: 0.55 } } : {}) };
}

function profile(design: Design, maps: Footprint[], sample: InteriorCard) {
  const ground = design.basements ?? 0;
  const envelope = pilotEnvelope(coreCard(sample, design.massingSeed), maps, ground);
  const slots = envelope?.slots ?? [ground];
  const bases = envelope?.bases ?? maps;
  const depth = Math.max(...sample.bodies.map(b => b.floors));
  for (let k = slots.length; k < depth; k++) {
    const count = sample.bodies.filter(b => b.floors > k).length;
    const i = maps.findIndex((m, j) => j > slots[slots.length - 1] && m.bodies.length === count);
    if (i < 0) break;
    slots.push(i);
  }
  const native = slots.map(i => design.levels[i]);
  const jobs = requests(
    { ...design, levels: native },
    slots.map(i => bases[i]),
    false,
  );
  return { slots, native, jobs, card: { ...jobs[0].card, id: sample.id }, bases, additions: envelope?.additions };
}

function installExtensions(design: Design, { card, bases, additions }: ReturnType<typeof profile>, core: number, wasm: Module) {
  const ground = design.basements ?? 0;
  const khan = card.role === 'commerce.caravanserai';
  if (!khan && card.bodies[0]?.floors !== 2) return;
  const json = JSON.stringify(card);
  for (const [i, l] of design.levels.entries()) {
    if (i === ground || l.layout || l.fixed || !l.parts.length) continue;
    const map = bases[i];
    const top = khan && i > ground && map.bodies.length === 2;
    if (!top && map.bodies.length !== card.bodies.length) continue;
    const s: PlanStorey = JSON.parse(wasm.pilot_extension_json(json, String(design.seed), String(core), i - ground, top));
    if (!fits(s, map.land)) continue;
    s.pilotAccess = true;
    if (i > ground && !upperSanitation(design.culture)) reuseUpperServices(s);
    if (i < ground) {
      const stores = s.rooms.filter(r => r.kind === 'store');
      if (stores.length > 1) stores[(design.seed + ground - i) % stores.length].purpose = 'wineCellar';
      for (const r of s.rooms) if (r.kind === 'buttery') r.purpose = 'pantry';
    } else reviseWindows(s, { ...l, windows: 'auto', parts: l.parts.map(p => ({ ...p, windows: undefined })) }, l);
    l.layout = s;
    if (additions?.[i].length) l.extend = additions[i];
  }
}

// The public graph checks who may cross a room. Independently, MU tests
// a 60 cm walker against the bare plan. An open zone is not a partition
// and cannot be fed to the native single-ring checker as separate rooms.
export function walkEdited(plan: InteriorPlan, wasm: Pick<Module, 'pilot_walk_json'>, levels?: Level[]): [number, number][] | undefined {
  if (!wasm.pilot_walk_json || plan.storeys.some(s => s.wall === 0 || !s.rooms.length || s.rooms.some(r => r.zone !== undefined))) return;
  const partitions = Float64Array.from(plan.storeys, (s, i) => levels?.[i]?.partitionThickness ?? s.partition ?? PARTITION);
  const floors = plan.storeys.map((s, i) => {
    const level = levels?.[i];
    const walls = (level?.looseWalls ?? s.looseWalls ?? []).map(({ a, b }) => ({ outline: ribbon([a, b], partitions[i]) }));
    return { rooms: s.rooms, doors: s.doors, stairs: s.stairs, wall: level?.wallThickness ?? s.wall, hearths: [...s.hearths, ...walls] };
  });
  try {
    return JSON.parse(wasm.pilot_walk_json(JSON.stringify(floors), plan.ground ?? 0, partitions));
  } catch (e) {
    if (/grid budget|too many rooms|too many levels/.test(String(e))) return;
    throw e;
  }
}

export async function checkPilotWalk(plan: InteriorPlan, levels: Level[]) {
  return walkEdited(plan, await getModule(), levels);
}

async function inspected(d: Design, catalogue = false, maps?: Footprint[]) {
  const { proposal: result, graph } = await proposeWithAccess(d, true, catalogue, maps);
  if (result.plan.storeys.some(s => s.pilotAccess)) {
    result.walk = await checkPilotWalk(result.plan, d.levels);
    if (result.walk?.length) {
      if (result.walk.some(([i, j]) => graph[i][j].reachable)) result.warnings.push(t('Le test de marche MU signale un passage trop étroit.', 'MU walk check found a narrow or blocked passage.'));
    }
  }
  return result;
}

// An explicit addition preserves all the plans already in the journal. Only
// matching footprints borrow the existing shaft network.
export async function pilotAddition(source: Design, id: string, core: number) {
  const sample = samples[(cellarCases[id] ?? id) as keyof typeof samples]?.card;
  if (!sample || !source.levels.some(l => l.parts.length && !l.layout && !l.fixed)) return inspected(source, id === 'catalogue');
  const d = structuredClone(source);
  const maps = d.levels.map(footprint);
  const p = profile(d, maps, sample);
  const { jobs, native } = p;
  if (native.length === Math.max(...sample.bodies.map(b => b.floors)) && jobs.every(j => j.card === jobs[0].card)) {
    installExtensions(d, p, core, await getModule());
  }
  return inspected(d, false, maps);
}

// A rejected draw can be retried with a different seed. This is separate
// from a structural failure, e.g. no compatible envelope or all floors fixed.
export class UnsuitableDraw extends Error {
  override name = 'UnsuitableDraw';
}

// A separate action replaces the envelope. Validation is identical to
// a hand-drawn expansion, including the native walk and public routes.
export async function pilotBuilding(id: string, draw: number, moduleForDraw = getModule) {
  if (!Object.hasOwn(pilotCases, id)) throw Error('Unknown pilot');
  const key = cellarCases[id] ?? id;
  const site = example(key, draw, draw);
  if (cellarCases[id]) addBasement(site);
  growSite(site, draw);
  return pilotDesign(id, draw, 'pilot', site, draw, moduleForDraw);
}

// The pilot house kernel already checks coverage, the stair and the walk
// in Rust. Avoid polygon Boolean operations and a second walk on its exact
// domain. Any unsupported drawing goes through the full atelier solver.
export function streetPlan(d: Design, wasm: Pick<Module, 'pilot_plan_json'>): InteriorPlan | undefined {
  return streetDraw(d, wasm)?.plan;
}

function streetDraw(d: Design, wasm: Pick<Module, 'pilot_plan_json'>) {
  const { levels, role, entrance, culture, seed } = d;
  if (!entrance || d.basements || !levels.length || levels.length > 2 || !['dwelling', 'dwelling.house', 'dwelling.row', 'dwelling.townhouse', 'commerce.shop', 'dwelling.shop'].includes(role)) return;
  const outline = levels[0].parts[0]?.outer;
  if (
    outline?.length !== 4 ||
    levels.some(
      l =>
        l.fixed ||
        l.extend ||
        l.looseWalls?.length ||
        l.wallThickness !== undefined ||
        l.partitionThickness !== undefined ||
        l.parts.length !== 1 ||
        l.windows !== 'auto' ||
        l.parts[0].windows ||
        l.parts[0].holes.length ||
        l.parts[0].program ||
        l.parts[0].outer.length !== 4 ||
        l.parts[0].outer.some((p, i) => p.x !== outline[i].x || p.y !== outline[i].y),
    )
  )
    return;
  const card = {
    id: 'street/' + culture + '/' + role + '/' + Math.floor((d.lot?.wealth ?? 0.55) * 4),
    role: role.endsWith('shop') ? 'commerce.shop' : 'dwelling',
    entrance,
    neighbours: [],
    bodies: [{ outline, floors: levels.length, eave: levels.reduce((n, l) => n + l.height, 0) }],
  };
  let plan: InteriorPlan;
  try {
    plan = JSON.parse(wasm.pilot_plan_json(JSON.stringify(card), String(seed)));
  } catch {
    return;
  }
  if (plan.storeys.length !== levels.length || plan.storeys.some(s => !s.rooms.length)) return;
  plan.culture = culture;
  for (const l of plan.storeys) l.pilotAccess = true;
  const warnings = allocateProgramme(
    role === 'commerce.shop' ? 'dwelling.shop' : role,
    plan.storeys,
    seed,
    [],
    levels.map(l => l.seed),
    d.variant,
    d.setting,
    habitat(culture, d.lot?.wealth ?? 0.55),
  );
  for (const nodes of accessGraph(plan.storeys)) {
    const issues = accessIssues(nodes);
    if (issues.indirect.length || issues.disconnected.length || issues.privateStairs.length || nodes.some(n => n.incompatible || !n.reachable)) return;
  }
  return { plan, warnings };
}

const generationNote = (warnings: string[]) => warnings.filter(n => n.startsWith('Programme réduit')).join(' ') || undefined;

// Only a deliberate change of example replaces the envelope. Work on a
// detached copy so a rejected or superseded request cannot alter the journal.
export async function pilotDesign(id: string, draw: number, engine: 'mu' | 'pilot', current?: Design, core = draw, moduleForDraw = getModule): Promise<Design> {
  // A public seed identifies an ordered, bounded set of candidates. A
  // rejected candidate never alters the source drawing or a protected floor.
  const estate = current && ['fort', 'palace', 'tomb'].includes(familyOf(current.role)) && current.levels.every(l => !l.fixed && !l.extend);
  const retries = id === 'catalogue' && current && engine === 'pilot' && current.levels.length <= (estate ? 6 : 5) && current.levels.reduce((sum, l) => sum + l.parts.length, 0) <= (estate ? 80 : 16);
  try {
    return await drawPlan(id, draw, engine, current, core, moduleForDraw);
  } catch (error) {
    if (!retries || !(error instanceof UnsuitableDraw)) throw error;
    for (const offset of [0x9e3779b9, 0x3c6ef372]) {
      try {
        const d = await drawPlan(id, (draw + offset) >>> 0, engine, current, core, moduleForDraw);
        d.seed = draw;
        return d;
      } catch (other) {
        if (!(other instanceof UnsuitableDraw)) throw other;
      }
    }
    throw error;
  }
}

async function drawPlan(id: string, draw: number, engine: 'mu' | 'pilot', current: Design | undefined, core: number, moduleForDraw: typeof getModule): Promise<Design> {
  const catalogue = id === 'catalogue' && !!current;
  if ((!catalogue && !Object.hasOwn(pilotCases, id)) || !Number.isSafeInteger(draw) || draw < 0 || draw > 0xffffffff) throw Error('Tirage inconnu');
  // Regenerate the same above-ground typology as the original catalogue
  // draw. The house, service and farm solvers require ground at index zero.
  // Scoped and locked draws still use the ordinary anchored-flight path.
  if (catalogue && engine === 'pilot' && current.basements === 1 && current.levels[0].layout?.pilotAccess && current.massingSeed !== undefined && !current.authored?.levels && current.levels.every(l => !l.authored && !l.fixed && !l.extend)) {
    const above = { ...current, basements: undefined, levels: current.levels.slice(1) };
    const surface = await drawPlan(id, draw, engine, above, core, moduleForDraw);
    const result = await connectCellar(surface, current.levels[0], async (plan, levels) => walkEdited(plan, await moduleForDraw(), levels));
    if (!result) throw new UnsuitableDraw(t('Aucun accès compatible avec la cave.', 'No compatible route to the cellar.'));
    return result;
  }
  const key = cellarCases[id] ?? id;
  const sample = catalogue ? undefined : samples[key as keyof typeof samples].card;
  const label = catalogue ? current.name : samples[key as keyof typeof samples].label;
  const design = current ? structuredClone(current) : example(key, draw);
  if (!current && cellarCases[id]) addBasement(design);
  if (!catalogue && design.name === label + ' · ' + design.seed) design.name = label + ' · ' + draw;
  design.seed = draw;
  const { levels } = design;
  if (levels.every(l => l.fixed || !l.parts.length)) throw Error(t('Tous les plans sont protégés. Déverrouillez un niveau pour le relancer.', 'Unlock a floor to reroll its layout.'));
  for (const l of levels) {
    if (l.extend) throw Error(t('Attendez la fin du calcul de l’extension.', 'Wait for the extension to finish.'));
    if (!l.fixed) delete l.layout;
  }
  if (catalogue && engine === 'pilot') {
    const fast = streetDraw(design, await moduleForDraw());
    if (fast) {
      levels.forEach((l, i) => (l.layout = fast.plan.storeys[i]));
      design.generationNote = generationNote(fast.warnings);
      return validateDesign(design);
    }
  }
  const maps = levels.map(footprint);
  const ground = design.basements ?? 0;
  let enlarged = false;
  let checkDraw: Module | undefined;
  if (catalogue && engine === 'pilot') {
    checkDraw = await moduleForDraw();
    enlarged = levels.some(l => l.fixed);
  }
  if (engine === 'pilot' && sample) {
    // The Rust profile owns the original ranges. An inserted floor may repeat
    // all five wings before the two upper towers. Keep their real indices.
    const p = profile(design, maps, sample);
    const { slots, native, jobs, card, additions } = p;
    enlarged = !!additions;
    if (current && !additions && (jobs.some(j => j.card !== jobs[0].card) || card.bodies.length !== sample.bodies.length || card.bodies.some(b => b.outline.length !== 4))) return pilotDesign('catalogue', draw, engine, current, core, moduleForDraw);
    if (jobs.some(j => j.card !== jobs[0].card)) throw Error(t('Cette emprise nécessite le témoin MU. Le plan est conservé.', 'This shape needs the MU baseline. Your layout is unchanged.'));
    const wasm = await moduleForDraw();
    if (current && (enlarged || levels.some(l => l.wallThickness !== undefined || l.partitionThickness !== undefined || l.looseWalls?.length))) checkDraw = wasm;
    // A flight that only goes to a cellar or an extension is not an orphan
    // in the actual design. Omit it only from the native validation copy.
    const fixed = native.map((l, k) => {
      // Rust can only validate rooms inside the original wings. Keep a
      // protected enlarged floor whole and check its actual links below.
      if (!l.fixed || additions?.[slots[k]].length) return null;
      const stairs = l.fixed.stairs.filter(f =>
        [k - 1, k + 1].some(n => {
          const other = current?.levels[slots[n]];
          return (other?.fixed ?? other?.layout)?.stairs.some(t => sameFlight(f, t));
        }),
      );
      return { ...l.fixed, stairs };
    });
    const json = JSON.stringify(card);
    let plan: InteriorPlan;
    try {
      plan = JSON.parse(fixed.some(Boolean) || core !== draw ? wasm.pilot_reroll_json(json, String(draw), String(core), JSON.stringify(fixed)) : wasm.pilot_plan_json(json, String(draw)));
    } catch (error) {
      if (current && !additions && !fixed.some(Boolean) && /emprise|rectangle|dimensions|profil de maison/i.test(String(error))) return pilotDesign('catalogue', draw, engine, current, core, moduleForDraw);
      throw Error(t('Vérifiez l’emprise, l’entrée et les niveaux protégés.', 'Check the footprint, entrance and locked floors.') + ' ' + String(error));
    }
    if (native.length !== plan.storeys.length) throw Error(t('Nombre de niveaux incohérent.', 'The floor count does not match.'));
    for (const [i, layout] of plan.storeys.entries()) {
      const l = native[i];
      if (l.fixed) continue;
      layout.pilotAccess = true;
      if (slots[i] > ground && !upperSanitation(design.culture)) reuseUpperServices(layout);
      if (design.role === 'commerce.caravanserai' && !i) for (const door of layout.doors) if (door.rooms[1] === null) door.pilotCourt = true;
      for (const room of layout.rooms) if (room.kind === 'buttery') room.purpose = 'pantry';
      reviseWindows(layout, { ...l, windows: 'auto', parts: l.parts.map(p => ({ ...p, windows: undefined })) }, l);
      l.layout = layout;
      if (additions?.[slots[i]].length) l.extend = additions[slots[i]];
    }
    installExtensions(design, p, core, wasm);
  }
  // Reuse MU's floor solver for the remaining levels. It fits flights in
  // both directions starting at ground, without replacing accepted layouts.
  // Drawing two adjacent rectangles creates two ranges. The outline union
  // alone loses that seam, and can leave an L-shaped hall disconnected on
  // every draw. Reapply the independent additions in their drawing order.
  const extended = levels.map(l => !!l.extend?.length);
  const stages = enlarged
    ? levels.map(l => {
        if (!l.extend?.length || l.fixed || l.parts.length < 2) return [];
        const parts = l.parts.map(p => clip([p], l.extend!, 'intersection')).filter(batch => size(batch) > 1e-7);
        if (parts.length < 2 || parts.length > 12 || Math.abs(size(parts.flat()) - size(l.extend)) > 1e-6) return [];
        l.extend = parts.shift();
        return parts;
      })
    : [];
  let { proposal, graph } = await proposeWithAccess(design, engine === 'pilot', catalogue && engine === 'pilot', maps);
  let { plan } = proposal;
  if (catalogue) design.generationNote = generationNote(proposal.warnings);
  // A freshly drawn stair against a former facade can occupy the entire
  // shared wall. Try fitting its two landings AFTER reserving the door.
  // Never move a locked flight, a continuous shaft, or a user's edit.
  if (extended[ground] && !ground && levels.length === 2 && levels.every(l => l.layout?.stairs.length === 1 && !l.fixed) && sameFlight(levels[0].layout!.stairs[0], levels[1].layout!.stairs[0]) && accessGraph([plan.storeys[0]])[0].some(n => !n.reachable)) {
    const candidate = structuredClone(plan);
    for (const s of candidate.storeys) s.stairs = [];
    const { repairPartitions } = await import('./pilotInterfaces');
    candidate.storeys[0] = repairPartitions(candidate.storeys[0], 0, []).storey;
    link(candidate.storeys, levels, maps, [], new Set([1]));
    const repaired = accessGraph(candidate.storeys);
    if (repaired.every(nodes => nodes.every(n => n.reachable))) {
      plan = candidate;
      graph = repaired;
    }
  }
  while (stages.some(batches => batches.length)) {
    for (const [i, l] of levels.entries()) {
      if (l.fixed) continue;
      l.layout = plan.storeys[i];
      const batch = stages[i].shift();
      if (batch) l.extend = batch;
      else delete l.extend;
    }
    const next = await proposeWithAccess(design, true, false, maps);
    plan = next.proposal.plan;
    graph = next.graph;
  }
  if (engine === 'pilot' && !isSite(familyOf(design.role))) {
    for (const [i, nodes] of graph.entries()) {
      const floor = i - ground;
      if (enlarged && levels[i].fixed) {
        // Even when a second stair still gives access, never silently
        // disconnect a flight serving a protected floor.
        for (const j of [i - 1, i + 1]) {
          const other = current?.levels[j];
          const before = other?.fixed ?? other?.layout;
          if (before && levels[i].fixed!.stairs.some(f => before.stairs.some(s => sameFlight(f, s)) && !plan.storeys[j].stairs.some(s => sameFlight(f, s))))
            throw new UnsuitableDraw(t(`Escalier incompatible avec le niveau protégé ${floor}.`, `A stair no longer connects to locked floor ${floor}.`));
        }
      }
      if (nodes.some(n => !n.reachable)) throw new UnsuitableDraw(t(`Niveau ${floor} inaccessible. Vérifiez les portes, les escaliers et les niveaux protégés.`, `Floor ${floor} is inaccessible. Check doors, stairs and locked floors.`));
      if (nodes.some(n => n.privateCellar || n.incompatible)) throw new UnsuitableDraw(t('Une chambre dessert une pièce de service ou la cave. Séparez les accès.', 'Sleeping quarters serve a service room or the cellar. Separate the routes.'));
      if (catalogue && !levels[i].fixed) {
        const issues = accessIssues(nodes);
        if (issues.disconnected.length || issues.indirect.length || issues.privateStairs.length) throw new UnsuitableDraw(t(`Niveau ${floor} — la distribution impose un passage privé.`, `Floor ${floor} — the route requires crossing a private room.`));
      }
      if (!extended[i]) continue;
      const local = floor ? nodes : accessGraph([plan.storeys[i]])[0];
      const issues = accessIssues(local);
      if (issues.disconnected.length || issues.indirect.length || (!floor && !plan.storeys[i].doors.some(d => d.front)))
        throw new UnsuitableDraw(t(`Niveau ${floor} — reliez l’extension à une circulation ou dégagez l’entrée.`, `Floor ${floor} — connect the addition to a passage or clear the entrance.`));
    }
    // Rust generated the original ranges. Validate the real footprint and
    // actual wall widths after adding wings, before changing the journal.
    if (checkDraw && current) {
      const faults = walkEdited(plan, checkDraw, levels) ?? [];
      let existing: [number, number][] = [];
      if (faults.some(([i]) => levels[i].fixed)) {
        const old = current.levels.map(l => l.fixed ?? l.layout);
        if (old.every((s): s is PlanStorey => !!s)) existing = walkEdited({ ...plan, storeys: old }, checkDraw, current.levels) ?? [];
      }
      const blocked = faults.find(([i, j]) => !levels[i].fixed || !existing.some(([a, b]) => a === i && b === j));
      if (blocked) {
        const floor = blocked[0] - ground;
        throw new UnsuitableDraw(t(`Passage trop étroit ou bloqué vers le niveau ${floor}. Vérifiez les paliers et l’épaisseur des murs.`, `Narrow or blocked route to floor ${floor}. Check landings and wall thickness.`));
      }
    }
  }
  for (const [i, storey] of plan.storeys.entries()) {
    const l = levels[i];
    if (!l.parts.length || (l.fixed && !enlarged)) continue;
    if (!fits(storey, maps[i].land)) throw Error(t(`Surface incorrecte au niveau ${i - ground}.`, `The footprint does not match floor ${i - ground}.`));
    if (l.fixed) continue;
    l.layout = structuredClone(storey);
    delete l.extend;
    if (!isSite(familyOf(design.role)) || i < ground) delete l.layout.furniture;
  }
  return validateDesign(design);
}
