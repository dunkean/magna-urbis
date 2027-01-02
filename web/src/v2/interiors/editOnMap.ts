/** Opens a building of the map in the workshop, and puts the drawing that comes back on the map. */
import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import type { FreePlotRequest } from '../../../../rust/bridge/urbanFreePlot';
import type { Design, Point } from '../atelier/types';
import type { Entity } from '../entityPick';
import { houseKey, withWorkshop } from '../houseRecords';
import { getLanguage } from '../i18n';
import { nativeCityRecords } from '../nativeProducts';
import type { PageActions, PageState } from '../page/contract';
import { forWorkshop } from './contract';
import { checkStandalonePlacement, standaloneBuildingsOf, type StandaloneBuilding } from '../standaloneBuildings';
import { placedAt, placedHouse, shownScene, type House } from './card';
import { insideOf, selectedStandalone } from './open';
import { planForDisplay } from './plans';
import { editWorkshopCopy } from './workshop';

type Copy = NonNullable<House['atelier']>;
/** A document and its origin on the map, turned by `angle` degrees. */
interface Opened {
  copy: Copy;
  origin: Point;
  angle: number;
}
interface Drawn {
  role?: string;
  atelierSeed?: number;
  atelierVariant?: string;
  atelierCenter?: Point;
  atelierLot?: NonNullable<Design['lot']>;
  /** The choices of its house, lot, block and quarter it was drawn with. */
  atelierOverrides?: FreePlotRequest['overrides'];
}
const say = (fr: string, en: string): string => (getLanguage() === 'fr' ? fr : en);
const mapChanged = (): Error => Error(say('La carte a changé. Rouvrez ce bâtiment depuis la carte.', 'Map changed. Reopen this building from the map.'));

/** The plan and the walls of a building of the engine, as a document of the workshop. */
async function fromMap(state: PageState, house: House, title: string, home?: PlacedBuilding): Promise<Opened> {
  const { fromPlan } = await import('../atelier/document');
  const { card } = house,
    plan = forWorkshop(await planForDisplay(card, state.settings.interiors?.[card.id] ?? 0)),
    origin = card.bodies[0].outline[0];
  let design = fromPlan(card, plan, title);
  if (home)
    try {
      const [{ fromPlaced }, { inheritFinishes }, { keepMapModel }] = await Promise.all([import('../atelier/importBuilding'), import('../atelier/volumes'), import('../atelier/citySource')]),
        native = fromPlaced(title, home, design.role, design.culture, undefined, origin);
      inheritFinishes(design, native);
      design = keepMapModel(design, native, !!plan.attic);
    } catch (error) {
      // Walls that cannot be read must not make valid rooms uneditable.
      console.warn('Using the plan with cultural finishes', error);
    }
  return { copy: { name: title, source: JSON.stringify(design) }, origin, angle: 0 };
}
/** The document of a building the workshop drew, by hand or not; undefined for a building of the engine. */
async function fromWorkshop(house: House, title: string, home: PlacedBuilding): Promise<Opened | undefined> {
  const [{ readDesign }, { offset, projectionOffset }] = await Promise.all([import('../atelier/document'), import('../atelier/plotLimit')]);
  const drawn = (home as { programme?: Drawn }).programme;
  let copy = house.atelier,
    center = house.frame?.center,
    angle = house.frame?.angle ?? 0;
  if (!copy) {
    if (!drawn?.atelierLot || !drawn.atelierSeed || !drawn.role || !drawn.atelierCenter) return;
    const { drawExterior } = await import('../atelier/lotFit');
    const design = await drawExterior(drawn.role, home.culture.culture, drawn.atelierSeed - 1, drawn.atelierLot, drawn.atelierVariant ?? 'auto', { overrides: drawn.atelierOverrides });
    copy = { name: title, source: JSON.stringify(design) };
    center = drawn.atelierCenter;
    angle = home.transform.orientation_deg;
  }
  if (!center) return;
  // The map centres a drawing on its outline; the workshop keeps its origin.
  const { x, y } = projectionOffset(readDesign(copy.source));
  return { copy, origin: offset(center, { x: -x, y: -y }, angle), angle };
}

export function editOnMap(state: PageState, actions: PageActions, entity: Entity, title: string): void {
  let world = state.world;
  const shown = insideOf(state, entity)?.house;
  if (!world || !shown) {
    actions.toast(say('Ce bâtiment n’a pas de plan éditable.', 'No editable floor plan.'), true);
    return;
  }
  const free = selectedStandalone(state, entity);
  if (free) {
    const apply = async (text: string): Promise<void> => {
      const [{ readPlacement }, { saveStandalone, checkMessage }] = await Promise.all([import('../atelier/placement'), import('../page/standalonePlacement')]);
      if (!world || state.world !== world || state.busy) throw mapChanged();
      const next: StandaloneBuilding = { ...readPlacement(text, free.center), id: free.id, angle: free.angle, road: free.road };
      const check = checkStandalonePlacement(world, standaloneBuildingsOf(state.settings), next, next.id);
      if (!check.ok) throw Error(checkMessage(check));
      if (!(await saveStandalone(state, actions, next))) throw mapChanged();
      world = state.world;
    };
    void editWorkshopCopy(title, shown.atelier ?? fromMap(state, shown, title).then(({ copy }) => copy), actions.toast, apply);
    return;
  }
  // The building where it was generated, not where it was moved by hand: its moves are applied after its drawing.
  const town = entity.hit?.settlement,
    visible = town && entity.hit ? placedAt(shownScene(world, town), entity.hit.building) : undefined,
    city = town ? nativeCityRecords(world)?.[town] : undefined,
    home = visible && city?.scene?.buildings.find(b => b.id === visible.id),
    parcel = home && city?.partitions?.flatMap(p => p.parcels).find(p => p.id === home.parcel_id);
  if (!town || !home || !parcel) {
    void editWorkshopCopy(title, shown.atelier ?? fromMap(state, shown, title, visible).then(({ copy }) => copy), actions.toast);
    return;
  }
  const house = placedHouse(home, city!.scene!.buildings) ?? shown,
    key = houseKey(town, home.id);
  let placed: Opened | undefined;
  const open = async (): Promise<Copy & { plot: ReturnType<typeof import('../atelier/plotLimit').localPlot> }> => {
    const [{ localPlot }, { editingPlot }] = await Promise.all([import('../atelier/plotLimit'), import('../atelier/sharedPlot')]);
    placed = (await fromWorkshop(house, title, home)) ?? (await fromMap(state, house, title, home));
    return { ...placed.copy, plot: localPlot(editingPlot(parcel.shape, home, shownScene(world!, town)!.buildings), placed.origin, placed.angle) };
  };
  const apply = async (text: string, shift: Point = { x: 0, y: 0 }): Promise<void> => {
    const [{ readDesign }, { offset, projectionOffset }, { changeWorkshopBuilding, followWorkshopChange }] = await Promise.all([import('../atelier/document'), import('../atelier/plotLimit'), import('../atelier/workshopEdit')]);
    if (!world || !placed || state.world !== world || state.busy) throw mapChanged();
    const center = offset(placed.origin, offset(shift, projectionOffset(readDesign(text))), placed.angle),
      edit = { source: text, center, angle: placed.angle, parcel: home.parcel_id },
      next = changeWorkshopBuilding(world, town, home.id, edit),
      { settings, mods } = state;
    state.settings = withWorkshop(settings, key, edit);
    state.mods = followWorkshopChange(mods, world, next, town, home.id);
    try {
      await actions.applyDirectMapEdit(next, 'Building changed');
    } catch (error) {
      state.settings = settings;
      state.mods = mods;
      throw error;
    }
    world = state.world;
  };
  void editWorkshopCopy(title, open(), actions.toast, apply);
}
