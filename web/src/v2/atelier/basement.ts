import { t } from './catalogue';
import { level, part } from './document';
import { LEVEL_LIMIT, validateDesign } from './geometry';
import type { Design } from './types';

export function basementDepth(d: Design): number {
  let depth = 0;
  for (let i = 0; i < (d.basements ?? 0); i++) depth += d.levels[i].height;
  return depth;
}

/** Dig down from the current lowest floor. Preserve actual wings, including
 * their courts, but leave roof groups, raised walls and room plans upstairs. */
export function addBasement(d: Design, partId?: string): void {
  if (d.levels.length >= LEVEL_LIMIT) throw Error(t('Maximum de 32 niveaux atteint.', 'Maximum of 32 floors reached.'));
  const base = d.levels[0];
  if (!base?.parts.length) throw Error(t('Dessinez d’abord un volume au niveau le plus bas.', 'Draw a volume on the lowest floor first.'));
  const selected = base.parts.find(p => p.id === partId);
  const parts = (selected ? [selected] : base.parts).map(shape => ({ ...part(shape), roof: 'none' as const }));
  const cellar = level(parts, 2.6);
  cellar.windows = 'none';
  const basements = (d.basements ?? 0) + 1;
  // Validate total vertex budgets before mutating the document. Use the
  // validated deep copy only for the new floor to preserve existing edits.
  const checked = validateDesign({ ...d, basements, levels: [cellar, ...d.levels] });
  d.levels.unshift(checked.levels[0]);
  d.basements = basements;
}
