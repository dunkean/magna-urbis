/** A stroke of the sea, land or lake brush: the relief is stored, its water computed again, and the towns kept. */
import type { PageActions, PageState } from './contract';
import type { Vec2 } from '../../gen/types';
import { registerMessages } from '../i18n';
import { keepNames } from '../sculpt/keepNames';
import { keepTowns, paintShore, type ShorePaint } from '../sculpt/shoreStroke';

const LABEL = 'Computing the shores and rivers…';
registerMessages({ [LABEL]: { en: LABEL, fr: 'Calcul des rives et des rivières…' } });

/** False when the stroke changes nothing. */
export async function paintShoreOnMap(state: PageState, actions: PageActions, kind: ShorePaint, path: readonly Vec2[], radius: number): Promise<boolean> {
  const before = state.world;
  if (!before || state.busy) return false;
  const modification = paintShore(before, state.settings, path, radius, kind);
  if (!modification) return false;
  const settings = { ...state.settings, terrain: { ...state.settings.terrain, modification } } as typeof state.settings;
  state.cancelled = false;
  actions.setBusy(true, true);
  let kept: ReturnType<typeof keepTowns>;
  try {
    await state.smallPlaces?.stop();
    actions.updateProgress({ stage: 'terrain', label: LABEL, completed: 0, total: 0 });
    const after = await state.client.run('terrain', settings, undefined);
    if (state.cancelled || state.world !== before) return true;
    kept = keepTowns(before, after, settings);
  } catch (error) {
    if (state.cancelled) return true;
    throw error;
  } finally {
    actions.setBusy(false, true);
  }
  const named = keepNames(before, kept.world, settings);
  state.settings = { ...settings, naming: named.naming };
  await actions.applyDirectMapEdit(named.world);
  if (kept.roads) await actions.generate('roads');
  for (const town of kept.towns) await actions.generate('town', town, undefined, undefined, undefined, undefined, false, true);
  await actions.redrawNames();
  return true;
}
