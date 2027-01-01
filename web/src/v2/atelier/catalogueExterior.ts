/** The volumes of a building of the library, without its rooms: towns draw it, and need no floor planner for it. */
import { necropolisCondition } from '../townRuin';
import { validateDesign } from './geometry';
import { townDesign } from './massing';
import type { Design } from './types';

// Shared by a typed seed in the editor and every cell of a review sheet.
export async function catalogueExterior(input: Design, variant: string, catalogue: boolean, title: (role: string) => string) {
  const { width, depth, wealth } = input.lot!;
  const result = await townDesign(input, width, depth, variant, wealth, { catalogue, varyOpenSite: catalogue });
  const condition = necropolisCondition(input.culture, input.role, String(input.seed + 1));
  if (condition && !result.condition) result.condition = condition;
  if (catalogue) result.massingSeed = input.seed + 1;
  return validateDesign({ ...result, name: title(result.role) + ' · ' + result.seed, lot: result.lot ?? input.lot });
}
