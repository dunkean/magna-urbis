import type { InteriorPlan } from './contract';

/** Keep the access graph intact. The dead have no need of a light, a fire
 * or a door leaf. Never mutate a cached plan shared with another culture. */
export function funeraryPlan(plan: InteriorPlan): InteriorPlan {
  if (plan.culture !== 'necropolis') return plan;
  return {
    ...plan,
    storeys: plan.storeys.map(s => ({
      ...s, windows: [], furniture: [], hearths: [],
      doors: s.doors.map(door => ({ ...door, arch: true as const })),
    })),
  };
}
