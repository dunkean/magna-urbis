import { sites, archetypes, bank_installations, bank_buildings } from '../../../../rust/crates/core/src/urban/activities.json';
import type { CoreWasm } from '../../../../rust/bridge/wasmRuntime';
import type { ProgrammeIntent } from '../../../../rust/bridge/urbanConfig';
import { defaultCityLayoutConfig } from '../../render/cityGeneration';
import { silhouetteScene, type CityBuilding, type CityPlacementRequest } from '../../ui/urbanSilhouettes';
import { city3dScene } from '../../render/city3d/scene';
import { urbanActivityNames } from '../urbanLabelNames';
import { mapExterior } from './cityExterior';
import { t } from './catalogue';

// Keep the settlement intent separate from the building role. E.g. an inn
// drawn on an urban lot, a roadside inn and an entire waystation differ.
const single: Record<string, [string,string]> = {
  'isolated-farm':['Isolated farm','Ferme isolée'],
  'isolated-inn':['Isolated inn','Auberge isolée'],
  'isolated-mill':['Isolated mill','Moulin isolé'],
  'isolated-tower':['Isolated tower','Tour isolée'],
  'isolated-shrine':['Isolated shrine','Sanctuaire isolé'],
  'roadside-temple':['Roadside temple','Temple de bord de route'],
};
export const isolatedNames = (fr:boolean): Record<string,string> =>
  Object.fromEntries(Object.entries({...single, ...urbanActivityNames}).map(([key,names])=>[key,names[fr?1:0]]));
// Keep the test terrain in sync with activities::site_wants_water.
const riverside = new Set(sites.filter(site =>
  site.installations.some(id => bank_installations.includes(id)) ||
  site.required.some(id => bank_buildings.includes(id))
).map(site => site.id));
export const hasBank = (id:string) => id==='isolated-mill' || riverside.has(id);

const archetypeById = new Map(archetypes.map(a => [a.id, a]));

/** Import the exact native request already on the sheet. No second placement draw. */
export async function isolatedSiteDesign(requests: CityPlacementRequest[], name: string, template?: string) {
  const scene = silhouetteScene(requests);
  if (scene.buildings.length !== 1) throw Error(t('Ce site contient plusieurs implantations indépendantes.', 'This site contains multiple independent placements.'));
  const b = scene.buildings[0] as CityBuilding;
  const request = requests.find(r => r.id === b.id) as (CityPlacementRequest & { preview_parts?: string[] }) | undefined;
  if (!request?.preview?.length) throw Error(t('Le site ne fournit pas de volumes natifs.', 'The site has no native volumes.'));
  const programme = b.programme as (CityBuilding['programme'] & {
    activity?: { template: string; archetypes: string[]; forms: string[] };
    farmstead?: { outbuildings?: string[] };
  });
  const activity = programme?.activity;
  const role = programme?.role;
  if (!role || (activity && (activity.archetypes?.length !== b.footprint.length || activity.forms?.length !== b.footprint.length)))
    throw Error(t('Les usages ne correspondent pas aux volumes de ce site.', 'The uses do not match the volumes of this site.'));
  const outbuildings = programme?.farmstead?.outbuildings ?? [];
  const bodies = b.footprint.map((_, i) => {
    const form = activity?.forms[i] ?? request.preview_parts?.[i] ?? role;
    const archetype = activity?.archetypes[i] ?? outbuildings[i - (b.footprint.length - outbuildings.length)] ?? programme?.archetype ?? form;
    const source = archetypeById.get(archetype);
    return { form, archetype, role: source?.role ?? role, ...(source?.kind === 'installation' && { installation: true as const }) };
  });
  const { fromPlaced } = await import('./importBuilding');
  return fromPlaced(name, b, role, b.culture.culture, {
    id: b.id, template: activity?.template ?? template ?? role, function: b.function, bodies,
    ...(programme?.landmark && { landmark: true as const }),
    ...(programme?.archetype && { archetype: programme.archetype }),
    ...(programme?.farmstead?.outbuildings && { outbuildings }),
    ...(activity && { activity: true as const }),
  });
}

const road = JSON.stringify([{path:[{x:300,y:4500},{x:8700,y:4300}],widths:[6,6],rank:0,role:'regional'}]);
export function isolatedScene(engine: CoreWasm, id:string, culture:string, seed:number) {
  const intent: ProgrammeIntent = Object.hasOwn(single,id) ? id as ProgrammeIntent : 'activity';
  const template = intent==='activity' ? id : '';
  if (template && !Object.hasOwn(urbanActivityNames,template)) throw Error('Unknown activity');
  // Explicit V2 defaults are required. An absent footprint selects the
  // historical city layout, which does not allocate activity yards.
  const defaults = defaultCityLayoutConfig();
  const cfg = JSON.stringify({...defaults,programme:{...defaults.programme,intent,template}});
  // A road can run too close to the test river for a working yard.
  // Retry the same site on the opposite bank, then a second site
  // in the same seeded world. Only the bench has this synthetic terrain.
  const key='atelier-'+seed;
  const attempts = hasBank(id) ? [[65,key],[61,key],[65,key+'-bank']] as const : [[-1,key]] as const;
  for (const [column,siteKey] of attempts) {
    const drawn = trySite(column,siteKey);
    if (drawn) return drawn;
  }
  throw Error('MU · Empty site');

  function trySite(column:number,siteKey:string) {
    const n=128, h=new Float32Array(n*n).fill(10), water=new Uint8Array(n*n);
    if(column>=0) for(let j=0;j<n;j++)water[j*n+column]=water[j*n+column+1]=3;
    const terrain=new engine.SettlementTerrain(9000,n,h,water,h,new Float32Array(n*n),new Int32Array(n*n).fill(-1));
    try {
      const site={key:siteKey,name:'',population:template?40:12,culture,center:{x:4500,y:4560},radius:150};
      const layouts=terrain.urban_quarters(key,JSON.stringify([site]),cfg,road);
      const parts=terrain.urban_parcels(key,layouts,'{}');
      const requests=JSON.parse(terrain.urban_building_sites(key,layouts,parts)) as CityPlacementRequest[];
      const scene=city3dScene(silhouetteScene(requests));
      const corners=scene.buildings.flatMap(b=>b.footprint.flatMap(p=>p.outer));
      if(!corners.length) return;
      const xs=corners.map(p=>p.x), ys=corners.map(p=>p.y);
      const centre={x:(Math.min(...xs)+Math.max(...xs))/2,y:(Math.min(...ys)+Math.max(...ys))/2};
      const model=mapExterior(scene.buildings,{centre,corners,radius:1,floor:0,facing:0,count:0,data:new Float32Array()});
      return {model,requests,siteKey};
    } finally { terrain.free(); }
  }
}
