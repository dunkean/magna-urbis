import type { Design } from './types';
import { validateDesign } from './geometry';
import { propose } from './propose';
import { catalogueCellar, connectCellar } from './catalogueCellar';

// A rejected plan can still be inspected and corrected on an explicit
// open. Keep this out of automatic draws and never replace a saved plan.
export async function inspectEnvelope(d: Design, error: unknown): Promise<Design> {
  if (!(error instanceof Error) || error.name !== 'UnsuitableDraw' || d.levels.some(l => l.layout || l.extend || l.fixed)) throw error;
  const draft = structuredClone(d);
  const { plan } = await propose(draft, true, true);
  draft.levels.forEach((level, i) => {
    level.layout = plan.storeys[i];
  });
  const { t } = await import('./catalogue');
  draft.generationNote = t('Brouillon · accès à corriger. ', 'Draft · access needs correction. ') + error.message;
  return validateDesign(draft);
}

export async function prepareCatalogue(d: Design) {
  // Preserve hand-authored layouts and locks verbatim. Only a deliberate
  // interior reroll clears editable rooms from a saved collection model.
  if (d.levels.every(l => l.fixed || l.layout || !l.parts.length)) return validateDesign(d);
  const [{ drawPlans, walkEdited }, { planner }] = await Promise.all([import('./planDraw'), import('./planner')]);
  if (d.levels.some(l => l.layout || l.fixed)) {
    const { plan } = await propose(d, true, true);
    d.levels.forEach((l, i) => {
      if (!l.fixed && !l.layout) l.layout = plan.storeys[i];
    });
    return validateDesign(d);
  }
  const surface = await drawPlans(d.seed, d);
  // An excavation is optional. A full vertex budget or an unusable landing
  // must never reject a valid building or replace it with a different draw.
  try {
    const cellar = catalogueCellar(surface);
    if (cellar) return (await connectCellar(surface, cellar, async (plan, levels) => walkEdited(plan, planner, levels))) ?? surface;
  } catch (error) {
    if (!(error instanceof Error && /too many .*vertices/.test(error.message))) throw error;
  }
  return surface;
}
