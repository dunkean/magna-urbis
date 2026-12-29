import type { Design } from './types';
import { validateDesign } from './geometry';
import { townDesign } from './massing';
import { propose } from './propose';

export const pilotDraftKey = 'mu-atelier:plans-pilot:4';

// Shared by a typed seed in the editor and every cell of a review sheet.
export async function catalogueExterior(input: Design, variant: string, pilot: boolean, title: (role: string) => string) {
  const { width, depth, wealth } = input.lot!;
  const result = await townDesign(input, width, depth, variant, wealth, { catalogue: pilot, varyOpenSite: pilot });
  if (pilot) result.massingSeed = input.seed + 1;
  return validateDesign({ ...result, name: title(result.role) + ' · ' + result.seed, lot: result.lot ?? input.lot });
}

export async function prepareCatalogue(d: Design) {
  // Preserve hand-authored layouts and locks verbatim. Only a deliberate
  // interior reroll clears editable rooms from a saved collection model.
  if (d.levels.every(l => l.fixed || l.layout || !l.parts.length)) return validateDesign(d);
  const { pilotDesign } = await import('./pilot');
  if (d.levels.some(l => l.layout || l.fixed)) {
    const { plan } = await propose(d, true, true);
    d.levels.forEach((l, i) => {
      if (!l.fixed && !l.layout) l.layout = plan.storeys[i];
    });
    return validateDesign(d);
  }
  return pilotDesign('catalogue', d.seed, 'pilot', d);
}
