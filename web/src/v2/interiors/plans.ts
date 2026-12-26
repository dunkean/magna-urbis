/** The floor plan of a building, drawn once by a worker and kept: the same building and draw always give the same plan. */
import type { InteriorCard, InteriorPlan } from './contract';

/** Few workers: the plans of a battlemap come together, and the machine keeps its breath. */
const WORKERS = (globalThis.navigator?.hardwareConcurrency ?? 4) > 8 ? 3 : 2,
  KEPT = 1500;
/** Cultures living in round tents of felt or skins: a door and a smoke hole, no window. A long house among them keeps its own. */
const TENTS = new Set(['mongol-ordu', 'nomad-camp', 'native-plains', 'siberian-camp', 'inuit-camp']);
const isTent = ({ culture = '', bodies }: InteriorCard): boolean => TENTS.has(culture) && bodies.length === 1 && bodies[0].outline.length > 6;
interface Hand {
  worker: Worker;
  waiting: number;
}
const hands: Hand[] = [],
  jobs = new Map<number, { resolve: (plan: InteriorPlan) => void; reject: (error: Error) => void; hand: Hand }>(),
  kept = new Map<string, Promise<InteriorPlan>>();
let last = 0,
  resting: ReturnType<typeof setTimeout> | undefined;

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
  worker.onmessage = ({ data }: MessageEvent<{ job: number; plan?: string; error?: string }>) => {
    const job = jobs.get(data.job);
    if (!job) return;
    jobs.delete(data.job);
    hand.waiting--;
    if (data.plan) job.resolve(JSON.parse(data.plan) as InteriorPlan);
    else job.reject(new Error(data.error));
    // Nothing asked for a while: the memory goes back.
    clearTimeout(resting);
    if (!jobs.size) resting = setTimeout(() => [...hands].forEach(idle => drop(idle)), 60000);
  };
  worker.onerror = event => drop(hand, new Error(event.message || 'The floor plan module could not be loaded.'));
  hands.push(hand);
  return hand;
}
/** `draw`: 0 for the plan of the building, 1 and more for others of the same building. */
export function interiorPlan(card: InteriorCard, draw = 0): Promise<InteriorPlan> {
  const { culture, ...asked } = card,
    text = JSON.stringify(asked),
    key = `${draw}/${culture ?? ''}/${text}`,
    known = kept.get(key);
  if (known) return known;
  const plan = new Promise<InteriorPlan>((resolve, reject) => {
    clearTimeout(resting);
    const free = hands.find(hand => !hand.waiting) ?? (hands.length < WORKERS ? hire() : [...hands].sort((a, b) => a.waiting - b.waiting)[0]),
      job = ++last;
    free.waiting++;
    jobs.set(job, { resolve: plan => resolve({ ...plan, culture, ...(isTent(card) && { storeys: plan.storeys.map(storey => ({ ...storey, windows: [] })) }) }), reject, hand: free });
    free.worker.postMessage({ job, card: text, seed: String(draw) });
  });
  kept.set(key, plan);
  plan.catch(() => kept.delete(key));
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  return plan;
}
