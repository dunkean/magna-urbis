import type { Point } from '../atelier/types';
import type { Entity } from '../entityPick';
import type { PageActions, PageState } from '../page/contract';
import { getLanguage } from '../i18n';
import { nativeCityRecords } from '../nativeProducts';
import { insideOf, selectedStandalone } from './open';
import { editWorkshopCopy } from './workshop';
import { planForDisplay } from './plans';
import { placedAt, shownScene } from './card';
import { checkStandalonePlacement, standaloneBuildingsOf } from '../standaloneBuildings';

export function editOnMap(state: PageState, actions: PageActions, entity: Entity, title: string) {
  let world = state.world;
  const fr = getLanguage() === 'fr';
  const house = insideOf(state, entity)?.house;
  if (!world || !house) {
    actions.toast(fr ? 'Ce bâtiment n’a pas de plan éditable.' : 'No editable floor plan.', true);
    return;
  }
  const { card } = house;
  const alone = selectedStandalone(state, entity);
  const town = entity.hit?.settlement;
  const scene = town ? shownScene(world, town) : undefined;
  const home = entity.hit ? placedAt(scene, entity.hit.building) : undefined;
  const data = (home as { programme?: { atelierSeed?: number; atelierCenter?: Point; atelierVariant?: string; atelierLot?: { width: number; depth: number; wealth: number }; role?: string } })?.programme;
  const id = town + '/' + home?.id;
  const saved = state.settings.workshopBuildings?.[id];
  const city = town && home ? nativeCityRecords(world)?.[town] : undefined;
  const parcel = city?.partitions?.flatMap(p => p.parcels).find(p => p.id === home?.parcel_id);
  let angle = saved?.angle ?? 0;
  let origin: Point | undefined;
  async function source() {
    const { fromPlan, readDesign } = await import('../atelier/document');
    const { offset, localPlot, midpoint, projectionOffset, zero } = await import('../atelier/plotLimit');
    let copy = house!.atelier;
    if (!copy && home && data?.atelierLot && data.atelierSeed && data.role) {
      const { drawExterior } = await import('../atelier/townPilot');
      const design = await drawExterior(data.role, home.culture.culture, data.atelierSeed - 1, data.atelierLot, data.atelierVariant ?? 'auto', {
        overrides: state.settings.urban?.buildings?.[town + '/' + (entity.hit?.building as { nativeRequestId?: string })?.nativeRequestId]?.overrides,
      });
      angle = home.transform.orientation_deg;
      copy = { name: title, source: JSON.stringify(design) };
    }
    if (!copy) {
      const plan = await planForDisplay(card, state.settings.interiors?.[card.id] ?? 0);
      const design = fromPlan(card, plan, title);
      origin = card.bodies[0].outline[0];
      if (home) {
        try {
          const [{ fromPlaced }, { inheritFinishes }] = await Promise.all([import('../atelier/importBuilding'), import('../atelier/volumes')]);
          const shell = fromPlaced(title, home, design.role, design.culture, undefined, origin);
          inheritFinishes(design, shell);
        } catch (error) {
          // A legacy or damaged shell must not make its valid rooms uneditable.
          console.warn('Using the plan with cultural finishes', error);
        }
      }
      copy = { name: title, source: JSON.stringify(design) };
    }
    if (!home || !parcel || !scene || alone) return copy;
    if (!origin) {
      // Older saves did not store the centre. Recover the oriented box,
      // not the axis-aligned centre of a rotated L-shaped building.
      const center = saved?.center ?? data?.atelierCenter ?? offset(zero, midpoint(home.footprint.flatMap(p => p.outer.map(q => offset(zero, q, -angle)))), angle);
      const delta = projectionOffset(readDesign(copy.source));
      origin = offset(center, { x: -delta.x, y: -delta.y }, angle);
    }
    const { editingPlot } = await import('../atelier/sharedPlot');
    const plot = editingPlot(parcel.shape, home, scene.buildings);
    return { ...copy, plot: localPlot(plot, origin, angle) };
  }
  const apply = async (text: string, shift: Point = { x: 0, y: 0 }) => {
    const changed = () => Error(fr ? 'La carte a changé. Rouvrez ce bâtiment depuis la carte.' : 'Map changed. Reopen this building from the map.');
    if (alone) {
      const [{ readPlacement }, { saveStandalone, checkMessage }] = await Promise.all([import('../atelier/placement'), import('../page/standalonePlacement')]);
      if (!world || state.world !== world || state.busy) throw changed();
      const next = { ...readPlacement(text, alone.center), id: alone.id, angle: alone.angle, road: alone.road };
      const check = checkStandalonePlacement(world, standaloneBuildingsOf(state.settings), next, next.id);
      if (!check.ok) throw Error(checkMessage(check));
      if (!(await saveStandalone(state, actions, next))) throw changed();
    } else if (town && home && origin) {
      const { readDesign } = await import('../atelier/document');
      const { offset, projectionOffset } = await import('../atelier/plotLimit');
      const center = offset(origin, offset(shift, projectionOffset(readDesign(text))), angle);
      const { changeWorkshopBuilding } = await import('../atelier/townPilot');
      if (!world || state.world !== world || state.busy) throw changed();
      const edit = { source: text, center, angle, parcel: home.parcel_id };
      const next = changeWorkshopBuilding(world, town, home.id, edit);
      const old = state.settings.workshopBuildings;
      state.settings.workshopBuildings = { ...old, [id]: edit };
      try {
        await actions.applyDirectMapEdit(next, 'Building changed');
      } catch (e) {
        state.settings.workshopBuildings = old;
        throw e;
      }
    }
    world = state.world;
  };
  void editWorkshopCopy(title, source(), (m, e) => actions.toast(m, e), alone || parcel ? apply : undefined);
}
