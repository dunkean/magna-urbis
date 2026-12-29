/** Local benchmark only. No imports from the normal worker or deployment assets. */
import samples from '../../../../rust/crates/interiors/src/pilot/cases.json';
import { level, part } from './document';
import { validateDesign } from './geometry';
import { clip, footprint, fits, size, type Footprint } from './planFootprint';
import { coreCard, growSite } from './pilotMassing';
import { pilotEnvelope } from './pilotEnvelope';
import { propose, requests } from './propose';
import { reviseWindows } from './planOpenings';
import { link, sameFlight } from './planStairs';
import { accessGraph, accessIssues } from './accessGraph';
import { addBasement } from './basement';
import { t } from './catalogue';
import type { Design, InteriorPlan, Level, PlanStorey } from './types';
import type { InteriorCard } from '../interiors/contract';
import type { PilotSelection } from './pilotPanel';
import { PARTITION } from '../interiors/contract';
import { ribbon } from '../../gen/geo/offset';

const cellarCases: Record<string, string> = { khanCellar: 'khan', houseCellar: 'storey' };
export const pilotCases: Record<string, string> = {
  ...Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, v.label])),
  khanCellar: t('Caravansérail · cave', 'Caravanserai · cellar'),
  houseCellar: t('Maison · cave et étage', 'House · cellar and upper floor'),
};

/** Untrusted optional hint in .mub.json. Older editors can ignore it,
 * and a file without a matching role keeps the ordinary import path. */
export function savedSelection(raw: unknown, design: Design): PilotSelection | undefined {
  if (!raw || typeof raw !== 'object') return;
  const {id, engine, draw, core} = raw as Partial<PilotSelection>;
  if (typeof id !== 'string' || !Object.hasOwn(pilotCases,id)) return;
  if (engine !== 'pilot' && engine !== 'mu') return;
  if (samples[(cellarCases[id] ?? id) as keyof typeof samples].card.role !== design.role) return;
  const seed = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 0xffffffff;
  if (!seed(draw) || draw !== design.seed || (core !== undefined && !seed(core))) return;
  return {id, engine, draw, ...(core !== undefined && {core})};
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
const getModule = () => (pending ??= load().catch(error => { pending = undefined; throw error; }));

function example(id: string, draw: number, massingSeed?: number): Design {
  const { card: input, label } = samples[id as keyof typeof samples];
  const card = coreCard(input,massingSeed);
  const khan = id === 'khan';
  const levels = Array.from({ length: Math.max(...card.bodies.map(b => b.floors)) }, (_, i) =>
    level(card.bodies.filter(b => b.floors > i).map(b => part({ outer: structuredClone(b.outline), holes: [] })), khan ? 2.5 : 3.2));
  return {
    version: 1, name: label + ' · ' + draw, role: card.role, culture: 'european-organic', seed: draw,
    levels, entrance: { ...card.entrance }, variant: 'auto',
    ...(khan ? { lot: { width: 25, depth: 33, wealth: 0.55 } } : {}),
  };
}

function profile(design: Design, maps: Footprint[], sample: InteriorCard) {
  const ground = design.basements ?? 0;
  const envelope = pilotEnvelope(coreCard(sample,design.massingSeed), maps, ground);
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
  const jobs = requests({ ...design, levels: native }, slots.map(i => bases[i]), false);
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
    const s: PlanStorey = JSON.parse(wasm.pilot_extension_json(json, String(design.seed), String(core), i-ground, top));
    if (!fits(s, map.land)) continue;
    s.pilotAccess = true;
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
export function walkEdited(plan: InteriorPlan, wasm: Pick<Module,'pilot_walk_json'>, levels?: Level[]): [number,number][] | undefined {
  if (!wasm.pilot_walk_json || plan.storeys.some(s => s.wall === 0 || !s.rooms.length || s.rooms.some(r=>r.zone !== undefined))) return;
  const partitions = Float64Array.from(plan.storeys,(s,i)=>levels?.[i]?.partitionThickness ?? s.partition ?? PARTITION);
  const floors = plan.storeys.map((s,i) => {
    const level = levels?.[i];
    const walls = (level?.looseWalls ?? s.looseWalls ?? []).map(({a,b}) => ({outline:ribbon([a,b],partitions[i])}));
    return {rooms:s.rooms,doors:s.doors,stairs:s.stairs,wall:level?.wallThickness ?? s.wall,hearths:[...s.hearths,...walls]};
  });
  try {
    return JSON.parse(wasm.pilot_walk_json(JSON.stringify(floors), plan.ground ?? 0, partitions));
  } catch (e) {
    if (/grid budget|too many rooms|too many levels/.test(String(e))) return;
    throw e;
  }
}

async function inspected(d: Design) {
  const result = await propose(d,true);
  if (result.plan.storeys.some(s=>s.pilotAccess)) {
    result.walk = walkEdited(result.plan,await getModule(),d.levels);
    if (result.walk?.length) {
      const floors = accessGraph(result.plan.storeys,d.basements);
      if (result.walk.some(([i,j])=>floors[i][j].reachable)) result.warnings.push(t('Le test de marche MU signale un passage trop étroit.', 'MU walk check found a narrow or blocked passage.'));
    }
  }
  return result;
}

// An explicit addition preserves all the plans already in the journal. Only
// matching footprints borrow the existing shaft network.
export async function pilotAddition(source: Design, id: string, core: number) {
  const sample = samples[(cellarCases[id] ?? id) as keyof typeof samples]?.card;
  if (!sample || !source.levels.some(l => l.parts.length && !l.layout && !l.fixed)) return inspected(source);
  const d = structuredClone(source);
  const p = profile(d, d.levels.map(footprint), sample);
  const { jobs, native } = p;
  if (native.length === Math.max(...sample.bodies.map(b => b.floors)) && jobs.every(j => j.card === jobs[0].card)) {
    installExtensions(d, p, core, await getModule());
  }
  return inspected(d);
}

// A rejected draw can be retried with a different seed. This is separate
// from a structural failure, e.g. no compatible envelope or all floors fixed.
export class UnsuitableDraw extends Error {}

// A separate action replaces the envelope. Validation is identical to
// a hand-drawn expansion, including the native walk and public routes.
export async function pilotBuilding(id: string, draw: number, moduleForDraw = getModule) {
  if (!Object.hasOwn(pilotCases,id)) throw Error('Unknown pilot');
  const key = cellarCases[id] ?? id;
  const site = example(key,draw,draw);
  if (cellarCases[id]) addBasement(site);
  growSite(site,draw);
  return pilotDesign(id,draw,'pilot',site,draw,moduleForDraw);
}

// Only a deliberate change of example replaces the envelope. Work on a
// detached copy so a rejected or superseded request cannot alter the journal.
export async function pilotDesign(id: string, draw: number, engine: 'mu' | 'pilot', current?: Design, core = draw, moduleForDraw = getModule): Promise<Design> {
  if (!Object.hasOwn(pilotCases, id) || !Number.isSafeInteger(draw) || draw < 0 || draw > 0xffffffff) throw Error('Tirage inconnu');
  const key = cellarCases[id] ?? id;
  const { card: sample, label } = samples[key as keyof typeof samples];
  const design = current ? structuredClone(current) : example(key, draw);
  if (!current && cellarCases[id]) addBasement(design);
  if (design.name === label + ' · ' + design.seed) design.name = label + ' · ' + draw;
  design.seed = draw;
  const { levels } = design;
  if (levels.every(l => l.fixed || !l.parts.length))
    throw Error(t('Tous les plans sont protégés. Déverrouillez un niveau pour le relancer.', 'Unlock a floor to reroll its layout.'));
  for (const l of levels) {
    if (l.extend) throw Error(t('Attendez la fin du calcul de l’extension.', 'Wait for the extension to finish.'));
    if (!l.fixed) delete l.layout;
  }
  const maps = levels.map(footprint);
  const ground = design.basements ?? 0;
  let enlarged = false;
  let checkDraw: Module | undefined;
  if (engine === 'pilot') {
    // The Rust profile owns the original ranges. An inserted floor may repeat
    // all five wings before the two upper towers. Keep their real indices.
    const p = profile(design, maps, sample);
    const { slots, native, jobs, card, additions } = p;
    enlarged = !!additions;
    if (jobs.some(j => j.card !== jobs[0].card))
      throw Error(t('Cette emprise nécessite le témoin MU. Le plan est conservé.', 'This shape needs the MU baseline. Your layout is unchanged.'));
    const wasm = await moduleForDraw();
    if (current && (enlarged || levels.some(l => l.wallThickness !== undefined || l.partitionThickness !== undefined || l.looseWalls?.length))) checkDraw = wasm;
    // A flight that only goes to a cellar or an extension is not an orphan
    // in the actual design. Omit it only from the native validation copy.
    const fixed = native.map((l, k) => {
      // Rust can only validate rooms inside the original wings. Keep a
      // protected enlarged floor whole and check its actual links below.
      if (!l.fixed || additions?.[slots[k]].length) return null;
      const stairs = l.fixed.stairs.filter(f => [k-1, k+1].some(n => {
        const other = current?.levels[slots[n]];
        return (other?.fixed ?? other?.layout)?.stairs.some(t => sameFlight(f, t));
      }));
      return { ...l.fixed, stairs };
    });
    const json = JSON.stringify(card);
    let plan: InteriorPlan;
    try {
      plan = JSON.parse(fixed.some(Boolean) || core !== draw
        ? wasm.pilot_reroll_json(json, String(draw), String(core), JSON.stringify(fixed))
        : wasm.pilot_plan_json(json, String(draw)));
    } catch (error) {
      throw Error(t('Vérifiez l’emprise, l’entrée et les niveaux protégés.', 'Check the footprint, entrance and locked floors.') + ' ' + String(error));
    }
    if (native.length !== plan.storeys.length) throw Error(t('Nombre de niveaux incohérent.', 'The floor count does not match.'));
    for (const [i, layout] of plan.storeys.entries()) {
      const l = native[i];
      if (l.fixed) continue;
      layout.pilotAccess = true;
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
  const stages = enlarged ? levels.map(l => {
    if (!l.extend?.length || l.fixed || l.parts.length < 2) return [];
    const parts = l.parts.map(p => clip([p],l.extend!,'intersection')).filter(batch=>size(batch)>1e-7);
    if (parts.length < 2 || parts.length > 12 || Math.abs(size(parts.flat())-size(l.extend))>1e-6) return [];
    l.extend = parts.shift();
    return parts;
  }) : [];
  let { plan } = await propose(design, engine === 'pilot');
  // A freshly drawn stair against a former facade can occupy the entire
  // shared wall. Try fitting its two landings AFTER reserving the door.
  // Never move a locked flight, a continuous shaft, or a user's edit.
  if (extended[ground] && !ground && levels.length === 2 && levels.every(l => l.layout?.stairs.length === 1 && !l.fixed)
    && sameFlight(levels[0].layout!.stairs[0], levels[1].layout!.stairs[0])
    && accessGraph([plan.storeys[0]])[0].some(n => !n.reachable)) {
    const candidate = structuredClone(plan);
    for (const s of candidate.storeys) s.stairs = [];
    const { repairPartitions } = await import('./pilotInterfaces');
    candidate.storeys[0] = repairPartitions(candidate.storeys[0], 0, []).storey;
    link(candidate.storeys, levels, maps, [], new Set([1]));
    if (accessGraph(candidate.storeys).every(nodes => nodes.every(n => n.reachable))) plan = candidate;
  }
  while (stages.some(batches=>batches.length)) {
    for (const [i,l] of levels.entries()) {
      if (l.fixed) continue;
      l.layout = plan.storeys[i];
      const batch = stages[i].shift();
      if (batch) l.extend = batch;
      else delete l.extend;
    }
    plan = (await propose(design,true)).plan;
  }
  if (engine === 'pilot') {
    const graph = accessGraph(plan.storeys, ground);
    for (const [i, nodes] of graph.entries()) {
      const floor = i - ground;
      if (enlarged && levels[i].fixed) {
        // Even when a second stair still gives access, never silently
        // disconnect a flight serving a protected floor.
        for (const j of [i - 1, i + 1]) {
          const other = current?.levels[j];
          const before = other?.fixed ?? other?.layout;
          if (before && levels[i].fixed!.stairs.some(f => before.stairs.some(s => sameFlight(f, s))
            && !plan.storeys[j].stairs.some(s => sameFlight(f, s))))
            throw new UnsuitableDraw(t(`Escalier incompatible avec le niveau protégé ${floor}.`, `A stair no longer connects to locked floor ${floor}.`));
        }
      }
      if (nodes.some(n => !n.reachable))
        throw new UnsuitableDraw(t(`Niveau ${floor} inaccessible. Vérifiez les portes, les escaliers et les niveaux protégés.`, `Floor ${floor} is inaccessible. Check doors, stairs and locked floors.`));
      if (nodes.some(n => n.privateCellar || n.incompatible))
        throw new UnsuitableDraw(t('Une chambre dessert une pièce de service ou la cave. Séparez les accès.', 'Sleeping quarters serve a service room or the cellar. Separate the routes.'));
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
        if (old.every((s): s is PlanStorey => !!s))
          existing = walkEdited({ ...plan, storeys: old }, checkDraw, current.levels) ?? [];
      }
      const blocked = faults.find(([i, j]) => !levels[i].fixed || !existing.some(([a, b]) => a === i && b === j));
      if (blocked) {
        const floor = blocked[0] - ground;
        throw new UnsuitableDraw(t(`Passage trop étroit ou bloqué vers le niveau ${floor}. Vérifiez les paliers et l’épaisseur des murs.`,
          `Narrow or blocked route to floor ${floor}. Check landings and wall thickness.`));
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
    delete l.layout.furniture;
  }
  return validateDesign(design);
}
