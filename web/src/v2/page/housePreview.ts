/**
 * What the changes of the open house will put on the map, before they are applied: the engine builds the lot with the
 * current settings and the map keeps its own. The run that applies them takes the same result (engine.worker.ts).
 */
import { rerollSeed } from '../../../../rust/bridge/generationSeed';
import { ultraTown } from '../../render/ultraPilot';
import type { PlacementBatch } from '../../../../rust/bridge/urbanArchitecture';
import type { World } from '../../gen/types';
import type { V2Settings } from '../contracts';
import { nativeCityRecords } from '../nativeProducts';
import { withHandEdits } from '../nativeSceneEdits';
import { validateSettings } from '../project';
import { editRefusal } from '../urbanEditOptions';
import type { PageState } from './contract';

type TownHit = NonNullable<PageState['selectedBuilding']>;
type NativeBuilding = TownHit['building'] & { nativeId?: string; nativeRequestId?: string; nativeParcelId?: string };
export interface HousePreview {
  /** Being computed: `scene` is then the one of the change before. */
  waiting: boolean;
  /** The building to come, alone. */
  scene?: PlacementBatch;
  /** Why the lot cannot take it. */
  refusal?: string;
  roll?: {
    seed: string;
    base: World;
    prepared?: World;
    workshop?: NonNullable<V2Settings['workshopBuildings']>[string];
  };
}
export const HOUSE_PREVIEW_EVENT = 'v2-house-preview';
/** Several changes in a row ask once. */
const WAIT_MS = 150;
/** A city of this many buildings takes the engine too long for a picture. */
const MOST_BUILDINGS = 12000;

/** The map a run starts from. */
export const runBase = (state: PageState): World | undefined => state.previewBase?.pristine ?? state.previewBase?.world ?? state.pristine ?? state.world ?? undefined;
/** The settings with the own edit of a house: those of the run that applies it. */
export const withHouseEdit = (settings: V2Settings, house: string, value: unknown): V2Settings =>
  ({ ...settings, urban: { ...settings.urban, backend: settings.urban?.backend ?? settings.runtime?.backend ?? ('rust' as const), buildings: { ...settings.urban?.buildings, [house]: value } } }) as V2Settings;

const houseId = (hit: TownHit): string => `${hit.settlement}/${(hit.building as NativeBuilding).nativeRequestId}`;
const ownEdits = ({ urban }: V2Settings, hit: TownHit): string =>
  JSON.stringify([urban?.buildings?.[houseId(hit)], urban?.local?.[hit.settlement]?.parcels?.overrides?.parcels?.[(hit.building as NativeBuilding).nativeParcelId!]].map(edit => (edit && Object.keys(edit).length ? edit : null)));

/** The edits each town was built with, for the houses that were opened: a name or a colour keeps the town record. */
const built = new WeakMap<object, Map<string, string>>();
let current: (HousePreview & { town: object; house: string; edits: string }) | undefined,
  timer: ReturnType<typeof setTimeout> | undefined,
  running = false;

const tell = (): void => void window.dispatchEvent(new Event(HOUSE_PREVIEW_EVENT));
/** The building to come on the lot of `hit`; undefined while the map shows what the settings ask for. */
export function housePreview(state: PageState, hit: TownHit | null | undefined): HousePreview | undefined {
  return hit && current?.house === houseId(hit) && current.town === nativeCityRecords(state.world ?? undefined)?.[hit.settlement] ? current : undefined;
}

/** The die changes only this preview. A later draw starts at the accepted seed. */
export function stageHouseRoll(state: PageState, hit: TownHit, seed: string): void {
  const town = nativeCityRecords(state.world ?? undefined)?.[hit.settlement], base = runBase(state);
  if (!town?.scene || state.busy || !base || !state.selectedBuilding || houseId(state.selectedBuilding) !== houseId(hit)) return;
  const previous = housePreview(state, hit);
  const roll = { seed: rerollSeed(previous?.roll?.seed ?? seed, ['house']), base };
  clearTimeout(timer);
  current = { town, house: houseId(hit), edits: ownEdits(state.settings, hit), waiting: true, scene: previous?.scene, roll };
  tell();
  void compute(state);
}

export function cancelHouseRoll(state: PageState): void {
  if (!current?.roll) return;
  dropHousePreview();
  followHouse(state);
}

/** The open house or its settings changed. */
export function followHouse(state: PageState): void {
  if (state.busy) return;
  const hit = state.selectedBuilding,
    { nativeRequestId, nativeParcelId } = (hit?.building ?? {}) as Partial<NativeBuilding>,
    town = hit && nativeCityRecords(state.world ?? undefined)?.[hit.settlement];
  if (!hit || !nativeRequestId || !nativeParcelId || !town?.scene || town.scene.buildings.length > MOST_BUILDINGS) return dropHousePreview();
  const house = houseId(hit),
    edits = ownEdits(state.settings, hit),
    before = built.get(town) ?? new Map<string, string>();
  built.set(town, before);
  if (!before.has(house)) before.set(house, edits);
  const same = current?.town === town && current.house === house ? current : undefined;
  // Editing a roof or a material after rolling must keep the proposed seed.
  const roll = same?.roll && same.roll.base === runBase(state) ? { seed: same.roll.seed, base: same.roll.base } : undefined;
  if (!roll && before.get(house) === edits) return dropHousePreview();
  if (same?.edits === edits && (!same.roll || roll)) return;
  current = { town, house, edits, waiting: true, scene: same?.scene, roll };
  tell();
  clearTimeout(timer);
  timer = setTimeout(() => void compute(state), WAIT_MS);
}
export function dropHousePreview(): void {
  clearTimeout(timer);
  if (!current) return;
  current = undefined;
  tell();
}

async function compute(state: PageState): Promise<void> {
  const asked = current,
    hit = state.selectedBuilding,
    base = runBase(state);
  if (running || !asked?.waiting || !hit || !base || state.busy || houseId(hit) !== asked.house) return;
  running = true;
  const building = hit.building as NativeBuilding;
  try {
    const edit = state.settings.urban?.buildings?.[asked.house] ?? {};
    const settings = withHouseEdit(state.settings, asked.house, asked.roll ? { ...edit, seed: asked.roll.seed } : edit);
    const key = hit.settlement + '/' + building.nativeId;
    if (asked.roll && settings.workshopBuildings?.[key]) {
      settings.workshopBuildings = { ...settings.workshopBuildings };
      delete settings.workshopBuildings[key];
    }
    validateSettings(settings);
    const workshop = ultraTown ? await import('../atelier/townPilot') : undefined;
    const single = asked.roll && workshop && building.nativeId
      ? await workshop.rollBuilding(base, settings, hit.settlement, building.nativeId, () => current === asked, asked.scene?.buildings[0])
      : undefined;
    if (current !== asked) return;
    let lot: PlacementBatch;
    if (single && asked.roll) {
      const scene = nativeCityRecords(single.world)![hit.settlement].scene!;
      lot = { ...scene, buildings: scene.buildings.filter(b => b.id === building.nativeId) };
      asked.roll = { base, seed: single.settings.urban?.buildings?.[asked.house]?.seed ?? asked.roll.seed,
        prepared: single.world, workshop: single.settings.workshopBuildings?.[key] };
    } else {
      const native = await state.client.previewHouse(workshop ? workshop.allocation(base) : base, settings, hit.settlement, building.nativeParcelId!);
      lot = workshop ? await workshop.previewLot(base, settings, hit.settlement, native) : native;
    }
    if (current === asked) {
      const scene = state.world ? withHandEdits(state.world, hit.settlement, lot) : lot,
        area = ({ footprint }: PlacementBatch['buildings'][number]): number => footprint.reduce((sum, { outer }) => sum + Math.abs(outer.reduce((twice, p, i) => twice + p.x * outer[(i + 1) % outer.length].y - outer[(i + 1) % outer.length].x * p.y, 0)), 0),
        // Another use may put other bodies on the lot: the main one stands for it.
        shown = scene.buildings.find(({ id }) => id === building.nativeId) ?? scene.buildings.find(({ id }) => id === building.nativeRequestId) ?? [...scene.buildings].sort((a, b) => area(b) - area(a))[0];
      if (!shown && asked.roll) throw Error('No building fits on this ground.');
      current = { ...asked, waiting: false, scene: shown && { ...scene, buildings: [shown] } };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (current === asked) current = { ...asked, waiting: false, scene: undefined, refusal: editRefusal(message) ?? message };
  } finally {
    running = false;
  }
  if (current?.waiting) void compute(state);
  else tell();
}
