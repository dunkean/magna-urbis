/** A stroke of the sea, land or lake brush: the relief is stored, its water computed again, and the towns kept. */
import type { PageActions, PageState } from './contract';
import type { Vec2, World } from '../../gen/types';
import { registerMessages, translate } from '../i18n';
import { settlementDisplayName } from '../mapPresentation';
import { startEditProgress } from './editProgress';
import { displayedOrHidden } from './visibility';
import { editHistoryOf } from './editHistory';
import { byHand } from '../cityCode';
import { chooseAction } from '../actionDialog';
import { refreshRiverCrossings } from '../networkEdits';
import { recordRoadOverrides, withRoadSources } from '../roadOverrides';
import { withRoadRouter } from '../townRoads';
import { divertRoads, floodedRoads } from '../sculpt/shoreRoads';
import { keepNames } from '../sculpt/keepNames';
import { keepRivers } from '../sculpt/keepRivers';
import { heldGround } from '../sculpt/locks';
import { keepTowns, paintShore, shoreKind, type ShorePaint } from '../sculpt/shoreStroke';

const LABEL = 'Computing the shores and rivers…';
const REFUSED = 'The stroke was undone: the roads or towns it touches could not be computed again.';
/** Translated in editTextsFr.json and the shared tables. */
const INLAND = 'The sea does not reach here: a lake was made.';
const HELD = 'Towns and farms stay dry: paint beside them, or move the town first.';
const REDRAWN = 'Redrawn for the new shore: {towns}';
const CUT = 'Roads with no way around the water were cut at the shore or removed.';
registerMessages({ [LABEL]: { en: LABEL, fr: 'Calcul des rives et des rivières…' }, [REFUSED]: { en: REFUSED, fr: 'Trait annulé : les routes ou les villes touchées n’ont pas pu être recalculées.' }, 'Land and water': { en: 'Land and water', fr: 'Terre et eau' } });

const brushNames: Record<ShorePaint, string> = { sea: 'Sea', land: 'Land', lake: 'Lake' };
let applying = false;
/** A stroke and the roads and towns made again after it are under way. */
export const shoreStrokeApplying = (): boolean => applying;

/** False when the stroke changes nothing. */
export async function paintShoreOnMap(state: PageState, actions: PageActions, kind: ShorePaint, path: readonly Vec2[], radius: number): Promise<boolean> {
  const before = state.world;
  if (!before || state.busy || applying) return false;
  applying = true;
  const work = startEditProgress(state, brushNames[kind], 'Terrain');
  try {
    return await applyStroke(state, actions, before, kind, path, radius, work);
  } finally {
    work.finish();
    applying = false;
  }
}
async function applyStroke(state: PageState, actions: PageActions, before: World, asked: ShorePaint, path: readonly Vec2[], radius: number, work: ReturnType<typeof startEditProgress>): Promise<boolean> {
  state.cancelled = false;
  actions.setBusy(true, true);
  let kept: ReturnType<typeof keepTowns>,
    settings: typeof state.settings,
    kind: ShorePaint,
    held: boolean,
    wet: World,
    cut = false;
  try {
    // Let the card paint before sampling the relief.
    await displayedOrHidden(new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (state.cancelled || state.world !== before) return true;
    kind = shoreKind(before, path, radius, asked);
    const modification = paintShore(before, state.settings, path, radius, kind);
    held = asked !== 'land' && path.some(point => heldGround(before, point));
    if (!modification) {
      if (held) actions.toast(HELD);
      return false;
    }
    settings = { ...state.settings, terrain: { ...state.settings.terrain, modification } };
    await state.smallPlaces?.stop();
    if (state.cancelled || state.world !== before) return true;
    actions.updateProgress({ stage: 'terrain', label: LABEL, completed: 0, total: 0 });
    const after = await state.client.run('terrain', settings, undefined);
    if (state.cancelled || state.world !== before) return true;
    kept = keepTowns(before, after, settings);
    const terrain = kept.world.terrain;
    const crossed = refreshRiverCrossings({ ...kept.world, terrain: before.terrain }, terrain);
    wet = await keepRivers(before, crossed, settings);
    if (state.cancelled || state.world !== before) return true;
    const named = keepNames(before, wet, settings);
    wet = named.world;
    settings.naming = named.naming;
    const flooded = kind === 'land' ? [] : floodedRoads(before, wet);
    work.afterTerrain(Number(!!flooded.length) + kept.towns.length + 1);
    if (flooded.length) {
      work.next('Roads');
      const choice = await chooseAction({
        id: 'shore-roads',
        title: 'Roads',
        message: 'Water now covers part of the road network. Reroute the affected roads around it?',
        cancelValue: 'keep',
        choices: [
          { value: 'keep', label: 'Keep roads as they are' },
          { value: 'reroute', label: 'Reroute roads', primary: true },
        ],
      });
      if (state.cancelled || state.world !== before) return true;
      if (choice.value === 'reroute') {
        const source = withRoadSources(wet);
        const result = await withRoadRouter(settings, route => divertRoads(source, flooded, route), true);
        if (state.cancelled || state.world !== before) return true;
        wet = result.world;
        cut = result.cut;
        settings.roadOverrides = recordRoadOverrides(settings.roadOverrides, source, wet);
      }
    }
  } catch (error) {
    if (state.cancelled) return true;
    throw error;
  } finally {
    actions.setBusy(false, true);
  }
  // One stroke, one undo step: the roads and towns made again after it belong to it.
  await editHistoryOf(state)!.edit('Land and water', async () => {
    // The look may have changed during the work: only what the stroke writes is replaced.
    const { terrain, naming, roadOverrides } = settings;
    state.settings = { ...state.settings, terrain, naming, roadOverrides };
    await actions.applyDirectMapEdit(byHand(wet));
    for (const town of kept.towns) {
      work.next(settlementDisplayName(state.world!, town, state.settings) ?? town, true);
      if (!(await actions.generate('town', town, undefined, undefined, undefined, undefined, false, true))) throw new Error(translate(REFUSED));
    }
    work.next('Drawing the map…');
    await actions.redrawNames();
  });
  await displayedOrHidden(state.client.displayCovered()).catch(actions.reportAppearanceError);
  work.complete();
  const redrawn = kept.towns.map(key => settlementDisplayName(state.world!, key, state.settings) ?? key),
    told = [...(held ? [translate(HELD)] : []), ...(kind !== asked ? [translate(INLAND)] : []), ...(redrawn.length ? [translate(REDRAWN).replace('{towns}', redrawn.join(', '))] : [])];
  if (cut) told.unshift(translate(CUT));
  if (told.length) actions.toast(told.join('\n'));
  return true;
}
