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
  const house = insideOf(state,entity)?.house;
  if (!world || !house) {
    actions.toast(fr ? 'Ce bâtiment n’a pas de plan éditable.' : 'No editable floor plan.',true);
    return;
  }
  const { card } = house;
  const alone = selectedStandalone(state,entity);
  const town = entity.hit?.settlement;
  const home = town && entity.hit ? placedAt(shownScene(world,town),entity.hit.building) : undefined;
  const data = (home as {programme?: {atelierSeed?: number; atelierVariant?: string; atelierLot?: {width:number; depth:number;wealth:number};role?:string}})?.programme;
  const id = town + '/' + home?.id;
  const saved = state.settings.workshopBuildings?.[id];
  const points = home?.footprint.flatMap(p=>p.outer) ?? [];
  const coords = (axis:'x'|'y') => points.map(p=>p[axis]);
  const middle = (axis:'x'|'y') => (Math.min(...coords(axis))+Math.max(...coords(axis)))/2;
  const center = saved?.center ?? (home ? {x:middle('x'),y:middle('y')} : undefined);
  let angle = saved?.angle ?? 0;
  async function source() {
    if (house!.atelier) return house!.atelier;
    const {fromPlan} = await import('../atelier/document');
    if (home && data?.atelierLot && data.atelierSeed && data.role) {
      const {drawExterior} = await import('../atelier/townPilot');
      const design = await drawExterior(data.role,home.culture.culture,data.atelierSeed-1,data.atelierLot,data.atelierVariant ?? 'auto');
      angle = home.transform.orientation_deg;
      return { name:title, source:JSON.stringify(design) };
    }
    const plan = await planForDisplay(card,state.settings.interiors?.[card.id] ?? 0);
    return { name:title, source:JSON.stringify(fromPlan(card,plan,title)) };
  }
  const parcel = town && home && nativeCityRecords(world)?.[town]?.partitions?.some(p=>p.parcels.some(l=>l.id===home.parcel_id));
  const apply = async (text:string) => {
    const changed = () => Error(fr ? 'La carte a changé. Rouvrez ce bâtiment depuis la carte.' : 'Map changed. Reopen this building from the map.');
    if (alone) {
      const [{readPlacement},{saveStandalone,checkMessage}] = await Promise.all([import('../atelier/placement'),import('../page/standalonePlacement')]);
      if (!world || state.world !== world || state.busy) throw changed();
      const next = {...readPlacement(text,alone.center), id:alone.id, angle:alone.angle, road:alone.road};
      const check = checkStandalonePlacement(world,standaloneBuildingsOf(state.settings),next,next.id);
      if (!check.ok) throw Error(checkMessage(check));
      if (!await saveStandalone(state,actions,next)) throw changed();
    } else if (town && home && center) {
      const {changeWorkshopBuilding} = await import('../atelier/townPilot');
      if (!world || state.world !== world || state.busy) throw changed();
      const edit = {source:text,center,angle,parcel:home.parcel_id};
      const next = changeWorkshopBuilding(world,town,home.id,edit);
      const old = state.settings.workshopBuildings;
      state.settings.workshopBuildings = {...old,[id]:edit};
      try { await actions.applyDirectMapEdit(next,'Building changed'); }
      catch(e) { state.settings.workshopBuildings=old; throw e; }
    }
    world = state.world;
  };
  void editWorkshopCopy(title,source(),(m,e)=>actions.toast(m,e),alone || parcel ? apply : undefined);
}
