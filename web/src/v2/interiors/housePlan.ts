/** The floor plan of a building where it stands on the map: the one drawn in the workshop, else the one `generated` gives. */
import type { House } from './card';
import type { InteriorPlan } from './contract';
import type { HouseModel } from './model';
import { workshopPlan } from './workshop';

export type PlacedPlan = InteriorPlan & { cutaway?(storey: number, bare: boolean): HouseModel };
export async function housePlan({ atelier, frame }: House, generated: () => Promise<InteriorPlan>): Promise<PlacedPlan> {
  if (!atelier || !frame) return generated();
  const [{ planAt }, prepared] = await Promise.all([import('../atelier/placement'), workshopPlan(atelier)]);
  return planAt(prepared, frame.center, frame.angle);
}
