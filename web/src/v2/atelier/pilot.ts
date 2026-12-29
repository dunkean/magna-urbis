/** Local benchmark only. No imports from the normal worker or deployment assets. */
import samples from '../../../../rust/crates/interiors/src/pilot/cases.json';
import { level, part } from './document';
import { validateDesign } from './geometry';
import { footprint, fits } from './planFootprint';
import { propose } from './propose';
import type { Design, InteriorPlan } from './types';

export const pilotCases: Record<string, string> = Object.fromEntries(Object.entries(samples).map(([k, v]) => [k, v.label]));

interface Module {
  default(): Promise<unknown>;
  pilot_plan_json(card: string, draw: string): string;
}
let pending: Promise<Module> | undefined;
async function load(): Promise<Module> {
  const url = new URL('./pilot/magna_urbis_interiors_wasm.js', document.baseURI).href;
  const module: Module = await import(/* @vite-ignore */ url);
  await module.default();
  return module;
}

export async function pilotDesign(id: string, draw: number, engine: 'mu' | 'pilot'): Promise<Design> {
  if (!Object.hasOwn(samples, id) || !Number.isSafeInteger(draw) || draw < 0 || draw > 0xffffffff) throw Error('Tirage inconnu');
  const { card, label } = samples[id as keyof typeof samples];
  const khan = id === 'khan';
  const levels = Array.from({ length: Math.max(...card.bodies.map(b => b.floors)) }, (_, i) =>
    level(card.bodies.filter(b => b.floors > i).map(b => part({ outer: structuredClone(b.outline), holes: [] })), khan ? 2.5 : 3.2));
  const design: Design = {
    version: 1, name: label + ' · ' + draw, role: card.role, culture: 'european-organic', seed: draw,
    levels, entrance: { ...card.entrance }, variant: 'auto',
    ...(khan ? { lot: { width: 25, depth: 33, wealth: 0.55 } } : {}),
  };
  let plan: InteriorPlan;
  if (engine === 'mu') {
    // Use the ordinary atelier proposal, including its floor and programme rules.
    plan = (await propose(design)).plan;
  } else {
    const wasm = await (pending ??= load().catch(error => { pending = undefined; throw error; }));
    plan = JSON.parse(wasm.pilot_plan_json(JSON.stringify(card), String(draw)));
  }
  if (levels.length !== plan.storeys.length) throw Error('Nombre de niveaux incohérent');
  for (const [i, storey] of plan.storeys.entries()) {
    if (!fits(storey, footprint(levels[i]).land)) throw Error('Surface incorrecte au niveau ' + i);
    const layout = structuredClone(storey);
    delete layout.furniture;
    if (engine === 'pilot') {
      layout.pilotAccess = true;
      if (khan && !i) for (const door of layout.doors) if (door.rooms[1] === null) door.pilotCourt = true;
    }
    levels[i].layout = layout;
  }
  return validateDesign(design);
}
