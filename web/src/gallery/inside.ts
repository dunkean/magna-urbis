/** What the plans and the roof-off view need to know of a building: loaded by the worker only when somebody looks inside. */
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { hasRoof, placedHouse } from '../v2/interiors/card';
import { facadeOf } from '../v2/interiors/facade';
import type { Inside } from './protocol';

export function insideOf(building: PlacedBuilding, floors: number, height: number): Inside | undefined {
  if (!hasRoof(building)) return undefined;
  const house = placedHouse(building, [], floors, height);
  return house && { house, facade: facadeOf(building) };
}
