/** A stroke of the sea, land or lake brush: the relief is stored, its water computed again, and the towns kept. */
import type { PageActions, PageState } from './contract';
import type { Vec2, World } from '../../gen/types';
import { polylineLength } from '../../gen/core/geom';
import { registerMessages, translate } from '../i18n';
import { settlementDisplayName } from '../mapPresentation';
import { startEditProgress } from './editProgress';
import { displayedOrHidden } from './visibility';
import { editHistoryOf } from './editHistory';
import { byHand } from '../cityCode';
import { addRiver, deleteRiver } from '../networkEdits';
import { courseToShore, manualEditsOf } from '../riverManualEdits';
import type { V2TerrainLayer } from '../terrainProjection';
import { keepNames } from '../sculpt/keepNames';
import { heldGround } from '../sculpt/locks';
import { keepTowns, paintShore, shoreKind, type ShorePaint } from '../sculpt/shoreStroke';

const LABEL = 'Computing the shores and rivers…';
const REFUSED = 'The stroke was undone: the roads or towns it touches could not be computed again.';
/** Translated in editTextsFr.json and the shared tables. */
const INLAND = 'The sea does not reach here: a lake was made.';
const HELD = 'Towns and farms stay dry: paint beside them, or move the town first.';
const REDRAWN = 'Redrawn for the new shore: {towns}';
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
/** The new water does not know the rivers drawn or removed by hand: they are drawn and removed again. */
function keepDrawnRivers(before: World, after: World): World {
  const { deletedSources, drawn } = manualEditsOf((before.terrain as V2TerrainLayer).v2NativeTerrain?.water);
  let world = after;
  for (const source of deletedSources) {
    const index = world.terrain.rivers.findIndex(river => river.reachCells?.[0] === source);
    if (index >= 0) world = deleteRiver(world, index).world;
  }
  const { water, height } = after.terrain,
    standing = ({ x, y }: Vec2): boolean => [1, 2].includes(water[Math.floor(y / height.cell) * height.w + Math.floor(x / height.cell)]);
  for (const river of drawn) {
    const course = courseToShore(river.controls, standing);
    if (course.length > 1 && polylineLength(course) >= 1) world = addRiver(world, course, river.width, { id: river.id });
  }
  return world;
}
async function applyStroke(state: PageState, actions: PageActions, before: World, asked: ShorePaint, path: readonly Vec2[], radius: number, work: ReturnType<typeof startEditProgress>): Promise<boolean> {
  state.cancelled = false;
  actions.setBusy(true, true);
  let kept: ReturnType<typeof keepTowns>, settings: typeof state.settings, kind: ShorePaint, held: boolean;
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
    work.afterTerrain(Number(kept.roads) + kept.towns.length + 1);
  } catch (error) {
    if (state.cancelled) return true;
    throw error;
  } finally {
    actions.setBusy(false, true);
  }
  const named = keepNames(before, keepDrawnRivers(before, kept.world), settings);
  // One stroke, one undo step: the roads and towns made again after it belong to it.
  await editHistoryOf(state)!.edit('Land and water', async () => {
    state.settings = { ...settings, naming: named.naming };
    await actions.applyDirectMapEdit(byHand(named.world));
    if (kept.roads) {
      work.next('Roads');
      if (!(await actions.generate('roads'))) throw new Error(translate(REFUSED));
    }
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
  if (told.length) actions.toast(told.join('\n'));
  return true;
}
