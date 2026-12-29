import type { CoreWasm } from '../../../../rust/bridge/wasmRuntime';
import type { ProgrammeIntent } from '../../../../rust/bridge/urbanConfig';
import { defaultCityLayoutConfig } from '../../render/cityGeneration';
import { silhouetteScene, type CityPlacementRequest } from '../../ui/urbanSilhouettes';
import { city3dScene } from '../../render/city3d/scene';
import { urbanActivityNames } from '../urbanLabelNames';
import { mapExterior } from './cityExterior';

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
export const hasBank = (id:string) => id==='isolated-mill' || /watermill|tide_mill|paper_mill|fishing/.test(id);

const road = JSON.stringify([{path:[{x:300,y:4500},{x:8700,y:4300}],widths:[6,6],rank:0,role:'regional'}]);
export function isolatedScene(engine: CoreWasm, id:string, culture:string, seed:number) {
  const intent: ProgrammeIntent = Object.hasOwn(single,id) ? id as ProgrammeIntent : 'activity';
  const template = intent==='activity' ? id : '';
  if (template && !Object.hasOwn(urbanActivityNames,template)) throw Error('Unknown activity');
  // Explicit V2 defaults are required. An absent footprint selects the
  // historical city layout, which does not allocate activity yards.
  const defaults = defaultCityLayoutConfig();
  const cfg = JSON.stringify({...defaults,programme:{...defaults.programme,intent,template}});
  const n=128, h=new Float32Array(n*n).fill(10), water=new Uint8Array(n*n);
  if(hasBank(id)) for(let j=0;j<n;j++)water[j*n+65]=water[j*n+66]=3;
  const terrain=new engine.SettlementTerrain(9000,n,h,water,h,new Float32Array(n*n),new Int32Array(n*n).fill(-1));
  try {
    const key='atelier-'+seed, site={key,name:'',population:template?40:12,culture,center:{x:4500,y:4560},radius:150};
    const layouts=terrain.urban_quarters(key,JSON.stringify([site]),cfg,road);
    const parts=terrain.urban_parcels(key,layouts,'{}');
    const requests=JSON.parse(terrain.urban_building_sites(key,layouts,parts)) as CityPlacementRequest[];
    const scene=city3dScene(silhouetteScene(requests));
    const corners=scene.buildings.flatMap(b=>b.footprint.flatMap(p=>p.outer));
    if(!corners.length) throw Error('MU · Empty site');
    const xs=corners.map(p=>p.x), ys=corners.map(p=>p.y);
    const centre={x:(Math.min(...xs)+Math.max(...xs))/2,y:(Math.min(...ys)+Math.max(...ys))/2};
    const model=mapExterior(scene.buildings,{centre,corners,radius:1,floor:0,facing:0,count:0,data:new Float32Array()});
    return {model,requests};
  } finally { terrain.free(); }
}
