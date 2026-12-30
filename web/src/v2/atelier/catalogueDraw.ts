import { necropolisCondition } from '../townRuin';
import type { Design } from './types';
import { validateDesign } from './geometry';
import { townDesign } from './massing';
import { propose } from './propose';
import { catalogueCellar, connectCellar } from './catalogueCellar';

export const pilotDraftKey = 'mu-atelier:plans-pilot:4';

// Shared by a typed seed in the editor and every cell of a review sheet.
export async function catalogueExterior(input: Design, variant: string, pilot: boolean, title: (role: string) => string) {
  const { width, depth, wealth } = input.lot!;
  const result = await townDesign(input, width, depth, variant, wealth, { catalogue: pilot, varyOpenSite: pilot });
  const condition = necropolisCondition(input.culture, input.role, String(input.seed + 1));
  if (condition && !result.condition) result.condition = condition;
  if (pilot) result.massingSeed = input.seed + 1;
  return validateDesign({ ...result, name: title(result.role) + ' · ' + result.seed, lot: result.lot ?? input.lot });
}

// A rejected plan can still be inspected and corrected on an explicit
// open. Keep this out of automatic draws and never replace a saved plan.
export async function inspectEnvelope(d: Design, error: unknown): Promise<Design> {
  if (!(error instanceof Error) || error.name !== 'UnsuitableDraw' ||
      d.levels.some(l => l.layout || l.extend || l.fixed)) throw error;
  const draft = structuredClone(d);
  const { plan } = await propose(draft, true, true);
  draft.levels.forEach((level, i) => { level.layout = plan.storeys[i]; });
  const { t } = await import('./catalogue');
  draft.generationNote = t('Brouillon · accès à corriger. ', 'Draft · access needs correction. ') + error.message;
  return validateDesign(draft);
}

export async function prepareCatalogue(d: Design) {
  // Preserve hand-authored layouts and locks verbatim. Only a deliberate
  // interior reroll clears editable rooms from a saved collection model.
  if (d.levels.every(l => l.fixed || l.layout || !l.parts.length)) return validateDesign(d);
  const { pilotDesign, checkPilotWalk } = await import('./pilot');
  if (d.levels.some(l => l.layout || l.fixed)) {
    const { plan } = await propose(d, true, true);
    d.levels.forEach((l, i) => {
      if (!l.fixed && !l.layout) l.layout = plan.storeys[i];
    });
    return validateDesign(d);
  }
  const surface = await pilotDesign('catalogue', d.seed, 'pilot', d);
  // An excavation is optional. A full vertex budget or an unusable landing
  // must never reject a valid building or replace it with a different draw.
  try {
    const cellar = catalogueCellar(surface);
    if (cellar) return await connectCellar(surface, cellar, checkPilotWalk) ?? surface;
  } catch (error) {
    if (!(error instanceof Error && /too many .*vertices/.test(error.message))) throw error;
  }
  return surface;
}
