/** The same exact names as the planner, also used before asking a worker to remove a roof. */
import groups from '../../../../rust/crates/interiors/src/families.json';
import type { InteriorPlan, RoomUse } from './contract';

type Recipe = InteriorPlan['recipe'];
const byRole = new Map<string, Recipe>();
for (const group of Object.values(groups)) for (const [family, roles] of Object.entries(group)) for (const role of roles) byRole.set(role, family as Recipe);

export function familyOf(role: string): Recipe {
  const tail = role.slice(role.lastIndexOf('.') + 1);
  if (tail === 'ruin' || tail === 'abandoned') return 'ruin';
  return byRole.get(role) ?? byRole.get(role.replace(/^rural\./, '')) ?? byRole.get(tail) ?? (tail.endsWith('kiln') ? 'kiln' : role.startsWith('open.') ? 'common' : role.startsWith('funerary.') ? 'tomb' : 'public');
}
export const isSite = (recipe: Recipe): boolean => Object.hasOwn(groups.sites, recipe);

/** A single undivided space if the worker itself is unavailable. */
export function mainUse(recipe: Recipe): RoomUse {
  if (isSite(recipe)) return ['forum', 'plaza', 'arch', 'terrace', 'stepwell', 'ghat', 'basin', 'steps', 'stupa', 'shrine', 'monument'].includes(recipe) ? 'court' : 'ground';
  if (['store', 'vault', 'tomb'].includes(recipe)) return 'store';
  if (['craft', 'works', 'mill', 'power', 'growing', 'wash', 'waterTower'].includes(recipe)) return 'workshop';
  if (['shop', 'market'].includes(recipe)) return 'shop';
  if (['hospital', 'barracks'].includes(recipe)) return 'dormitory';
  if (recipe === 'stable' || recipe === 'kitchen') return recipe;
  return recipe === 'latrine' ? 'privy' : recipe === 'gate' ? 'gateway' : 'hall';
}
