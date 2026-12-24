/** A stroke of the sea, land or lake brush: the relief is stored, its water computed again, and the towns kept. */
import type { PageActions, PageState } from './contract';
import type { Vec2 } from '../../gen/types';
import { registerMessages, translate } from '../i18n';
import { editHistoryOf } from './editHistory';
import { byHand } from '../cityCode';
import { keepNames } from '../sculpt/keepNames';
import { keepTowns, paintShore, type ShorePaint } from '../sculpt/shoreStroke';

const LABEL = 'Computing the shores and rivers…';
const REFUSED = 'The stroke was undone: the roads or towns it touches could not be computed again.';
registerMessages({ [LABEL]: { en: LABEL, fr: 'Calcul des rives et des rivières…' }, [REFUSED]: { en: REFUSED, fr: 'Trait annulé : les routes ou les villes touchées n’ont pas pu être recalculées.' }, 'Land and water': { en: 'Land and water', fr: 'Terre et eau' } });

let applying = false;
/** A stroke and the roads and towns made again after it are under way. */
export const shoreStrokeApplying = (): boolean => applying;

/** False when the stroke changes nothing. */
export async function paintShoreOnMap(state: PageState, actions: PageActions, kind: ShorePaint, path: readonly Vec2[], radius: number): Promise<boolean> {
  applying = true;
  try {
    return await applyStroke(state, actions, kind, path, radius);
  } finally {
    applying = false;
  }
}
async function applyStroke(state: PageState, actions: PageActions, kind: ShorePaint, path: readonly Vec2[], radius: number): Promise<boolean> {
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
  // One stroke, one undo step: the roads and towns made again after it belong to it.
  await editHistoryOf(state)!.edit('Land and water', async () => {
    state.settings = { ...settings, naming: named.naming };
    await actions.applyDirectMapEdit(byHand(named.world));
    let done = !kept.roads || (await actions.generate('roads'));
    for (const town of kept.towns) done &&= await actions.generate('town', town, undefined, undefined, undefined, undefined, false, true);
    if (!done) throw new Error(translate(REFUSED));
    await actions.redrawNames();
  });
  return true;
}
