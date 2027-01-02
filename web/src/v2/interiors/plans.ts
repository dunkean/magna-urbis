import { funeraryPlan } from './funerary';
/** The floor plan of a building, drawn once by a worker and kept: the same building and draw always give the same plan. */
import { fitFront } from './fitFront';
import { polygonArea } from '../../gen/core/geom';
import { familyOf, isSite, mainUse } from './families';
import type { InteriorCard, InteriorPlan } from './contract';

/** A third of the machine: the plans of a whole view come together, and the page keeps its breath. */
const WORKERS = Math.max(2, Math.min(6, Math.floor((globalThis.navigator?.hardwareConcurrency ?? 4) / 3))),
  KEPT = 3000;
/** Cultures living in round tents of felt or skins: a door and a smoke hole, no window. A long house among them keeps its own. */
const TENTS = new Set(['mongol-ordu', 'nomad-camp', 'native-plains', 'siberian-camp', 'inuit-camp']);
export const isTent = ({ culture = '', bodies }: InteriorCard): boolean => TENTS.has(culture) && bodies.length === 1 && bodies[0].outline.length > 6;
interface Hand {
  worker: Worker;
  waiting: number;
}
const hands: Hand[] = [],
  jobs = new Map<number, { resolve: (plan: InteriorPlan) => void; reject: (error: Error) => void; hand: Hand }>(),
  kept = new Map<string, Promise<InteriorPlan>>();
let last = 0,
  missing = false,
  resting: ReturnType<typeof setTimeout> | undefined;

/** The module that draws the plans could not be loaded: a page older than the site, or no network. */
export const plansMissing = (): boolean => missing;

function drop(hand: Hand, error?: Error): void {
  hand.worker.terminate();
  hands.splice(hands.indexOf(hand), 1);
  for (const [id, job] of jobs)
    if (job.hand === hand) {
      jobs.delete(id);
      job.reject(error ?? new Error('The floor plan was interrupted.'));
    }
}
function hire(): Hand {
  const worker = new Worker(new URL('./interiors.worker.ts', import.meta.url), { type: 'module', name: 'magna-interiors' }),
    hand: Hand = { worker, waiting: 0 };
  worker.onmessage = ({ data }: MessageEvent<{ job: number; plan?: string; error?: string; missing?: boolean }>) => {
    missing = !!data.missing;
    const job = jobs.get(data.job);
    if (!job) return;
    jobs.delete(data.job);
    hand.waiting--;
    try {
      if (!data.plan) throw new Error(data.error);
      job.resolve(JSON.parse(data.plan) as InteriorPlan);
    } catch (error) {
      job.reject(error instanceof Error ? error : new Error(String(error)));
    }
    // Nothing asked for a while: the memory goes back.
    clearTimeout(resting);
    if (!jobs.size) resting = setTimeout(() => [...hands].forEach(idle => drop(idle)), 60000);
  };
  worker.onerror = event => {
    missing = true;
    drop(hand, new Error(event.message || 'The floor plan module could not be loaded.'));
  };
  hands.push(hand);
  return hand;
}
/** The windows at the heights they have outside, and the sides of a hall without walls. */
function glazed(plan: InteriorPlan, { outside }: InteriorCard): InteriorPlan {
  plan.storeys.forEach((storey, floor) => {
    const seen = outside!.openings.filter(o => o.floor === floor && o.kind === 'window');
    for (const w of storey.windows) {
      const own = seen.find(o => Math.hypot((o.a.x + o.b.x) / 2 - w.at.x, (o.a.y + o.b.y) / 2 - w.at.y) < 0.75);
      if (own) Object.assign(w, { sill: own.sill, head: own.head });
    }
    const bays = outside!.openings.filter(o => o.floor === floor && o.kind === 'open');
    for (const door of storey.doors) if (bays.some(o => Math.hypot((o.a.x + o.b.x) / 2 - door.at.x, (o.a.y + o.b.y) / 2 - door.at.y) < 0.3)) door.open = true;
  });
  return plan;
}
/** `draw`: 0 for the plan of the building, 1 and more for others of the same building. */
export function interiorPlan(card: InteriorCard, draw = 0, keep = true): Promise<InteriorPlan> {
  const { culture, facadeWidth, ...asked } = card,
    text = JSON.stringify(asked),
    key = `${facadeWidth ?? 0}/${draw}/${culture ?? ''}/${text}`,
    known = kept.get(key);
  if (known) return known;
  const plan = new Promise<InteriorPlan>((resolve, reject) => {
    clearTimeout(resting);
    const free = hands.find(hand => !hand.waiting) ?? (hands.length < WORKERS ? hire() : [...hands].sort((a, b) => a.waiting - b.waiting)[0]),
      job = ++last;
    free.waiting++;
    jobs.set(job, { resolve: plan => resolve(funeraryPlan({ ...(card.outside ? glazed(plan, card) : fitFront(plan, card)), culture, ...(!card.outside && isTent(card) && { storeys: plan.storeys.map(storey => ({ ...storey, windows: [] })) }) })), reject, hand: free });
    free.worker.postMessage({ job, card: text, seed: String(draw) });
  });
  if (!keep) return plan;
  kept.set(key, plan);
  plan.catch(() => kept.delete(key));
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return plan;
}

/** The card and window stay usable even if the WASM worker is interrupted. */
export async function planForDisplay(card: InteriorCard, draw: number): Promise<InteriorPlan> {
  try {
    const plan = await interiorPlan(card, draw);
    if (plan.fallback !== 2 && plan.storeys.length && plan.storeys.every(s => s.rooms.length)) return plan;
  } catch {
    // Keep the worker error out of the cache so a later visit can retry.
  }
  const recipe = familyOf(card.role),
    open = isSite(recipe),
    kind = mainUse(recipe);
  const rooms = card.bodies.map(({ outline }, body) => ({ kind, body, outline, area: Math.abs(polygonArea(outline)), zone: open ? 1 : undefined }));
  const doors = rooms
    .map(({ outline }, body) => {
      const edges = outline.map((a, i) => {
        const b = outline[(i + 1) % outline.length],
          length = Math.hypot(b.x - a.x, b.y - a.y) || 1,
          at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        return { at, along: { x: (b.x - a.x) / length, y: (b.y - a.y) / length }, width: Math.min(1, length * 0.6), rooms: [body, null] as [number, null], front: false, distance: Math.hypot(at.x - card.entrance.x, at.y - card.entrance.y) };
      });
      return edges.reduce((a, b) => (a.distance < b.distance ? a : b));
    })
    .sort((a, b) => a.distance - b.distance);
  doors[0].front = true;
  return funeraryPlan({ recipe, culture: card.culture, attic: false, fallback: 1, faults: [], storeys: [{ rooms, doors: open ? doors.slice(0, 1) : doors, windows: [], stairs: [], hearths: [], wall: open ? 0 : undefined }] });
}
