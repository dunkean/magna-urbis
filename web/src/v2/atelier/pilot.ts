/** Local benchmark only. No imports from the normal worker or deployment assets. */
import samples from '../../../../rust/crates/interiors/src/pilot/cases.json';
import { level, part } from './document';
import { validateDesign } from './geometry';
import { footprint, fits } from './planFootprint';
import { propose, requests } from './propose';
import { reviseWindows } from './planOpenings';
import { t } from './catalogue';
import type { Design, InteriorPlan } from './types';

export const pilotCases: Record<string, string> = Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, v.label]));

interface Module {
  default(): Promise<unknown>;
  pilot_plan_json(card: string, draw: string): string;
  pilot_reroll_json(card: string, draw: string, core: string, fixed: string): string;
}
let pending: Promise<Module> | undefined;
async function load(): Promise<Module> {
  const url = new URL('./pilot/magna_urbis_interiors_wasm.js', document.baseURI).href;
  const module: Module = await import(/* @vite-ignore */ url);
  await module.default();
  return module;
}

function example(id: string, draw: number): Design {
  const { card, label } = samples[id as keyof typeof samples];
  const khan = id === 'khan';
  const levels = Array.from({ length: Math.max(...card.bodies.map(b => b.floors)) }, (_, i) =>
    level(card.bodies.filter(b => b.floors > i).map(b => part({ outer: structuredClone(b.outline), holes: [] })), khan ? 2.5 : 3.2));
  return {
    version: 1, name: label + ' · ' + draw, role: card.role, culture: 'european-organic', seed: draw,
    levels, entrance: { ...card.entrance }, variant: 'auto',
    ...(khan ? { lot: { width: 25, depth: 33, wealth: 0.55 } } : {}),
  };
}

// Only a deliberate change of example replaces the envelope. Work on a
// detached copy so a rejected or superseded request cannot alter the journal.
export async function pilotDesign(id: string, draw: number, engine: 'mu' | 'pilot', current?: Design, core = draw): Promise<Design> {
  if (!Object.hasOwn(samples, id) || !Number.isSafeInteger(draw) || draw < 0 || draw > 0xffffffff) throw Error('Tirage inconnu');
  const { card: sample, label } = samples[id as keyof typeof samples];
  const design = current ? structuredClone(current) : example(id, draw);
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
  let plan: InteriorPlan;
  if (engine === 'mu') {
    // Use the ordinary atelier proposal, including its floor and programme rules.
    plan = (await propose(design)).plan;
  } else {
    const jobs = requests(design, maps, false);
    if (design.basements || jobs.some(j => j.card !== jobs[0].card))
      throw Error(t('Cette emprise nécessite le témoin MU. Le plan est conservé.', 'This shape needs the MU baseline. Your layout is unchanged.'));
    const card = { ...jobs[0].card, id: sample.id };
    const wasm = await (pending ??= load().catch(error => { pending = undefined; throw error; }));
    const fixed = levels.map(l => l.fixed ?? null);
    const json = JSON.stringify(card);
    plan = JSON.parse(fixed.some(Boolean)
      ? wasm.pilot_reroll_json(json, String(draw), String(core), JSON.stringify(fixed))
      : wasm.pilot_plan_json(json, String(draw)));
  }
  if (levels.length !== plan.storeys.length) throw Error('Nombre de niveaux incohérent');
  for (const [i, storey] of plan.storeys.entries()) {
    const l = levels[i];
    if (l.fixed || !l.parts.length) continue;
    if (!fits(storey, maps[i].land)) throw Error('Surface incorrecte au niveau ' + i);
    const layout = structuredClone(storey);
    delete layout.furniture;
    if (engine === 'pilot') {
      layout.pilotAccess = true;
      if (design.role === 'commerce.caravanserai' && !i) for (const door of layout.doors) if (door.rooms[1] === null) door.pilotCourt = true;
      reviseWindows(layout, { ...l, windows: 'auto', parts: l.parts.map(p => ({ ...p, windows: undefined })) }, l);
    }
    l.layout = layout;
  }
  return validateDesign(design);
}
