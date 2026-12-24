/** A stroke of the sea, land or lake brush: the relief is stored, its water computed again, and the towns kept. */
import type { PageActions, PageState } from './contract';
import type { Vec2, World } from '../../gen/types';
import { polylineLength } from '../../gen/core/geom';
import { registerMessages, translate } from '../i18n';
import { settlementDisplayName } from '../mapPresentation';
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
async function applyStroke(state: PageState, actions: PageActions, asked: ShorePaint, path: readonly Vec2[], radius: number): Promise<boolean> {
  const before = state.world;
  if (!before || state.busy) return false;
  const kind = shoreKind(before, path, radius, asked),
    modification = paintShore(before, state.settings, path, radius, kind);
  const held = asked !== 'land' && path.some(point => heldGround(before, point));
  if (!modification) {
    if (held) actions.toast(HELD);
    return false;
  }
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
  const named = keepNames(before, keepDrawnRivers(before, kept.world), settings);
  // One stroke, one undo step: the roads and towns made again after it belong to it.
  await editHistoryOf(state)!.edit('Land and water', async () => {
    state.settings = { ...settings, naming: named.naming };
    await actions.applyDirectMapEdit(byHand(named.world));
    let done = !kept.roads || (await actions.generate('roads'));
    for (const town of kept.towns) done &&= await actions.generate('town', town, undefined, undefined, undefined, undefined, false, true);
    if (!done) throw new Error(translate(REFUSED));
    await actions.redrawNames();
  });
  const redrawn = kept.towns.map(key => settlementDisplayName(state.world!, key, state.settings) ?? key),
    told = [...(held ? [translate(HELD)] : []), ...(kind !== asked ? [translate(INLAND)] : []), ...(redrawn.length ? [translate(REDRAWN).replace('{towns}', redrawn.join(', '))] : [])];
  if (told.length) actions.toast(told.join('\n'));
  return true;
}
