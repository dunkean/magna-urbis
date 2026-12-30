import { describe, expect, it } from 'vitest';
import { city3dFarmBuildings, city3dFarmSources } from '../../src/render/city3d/display';
import { CITY3D_MATERIALS } from '../../src/render/city3d/materials';
import { silhouetteBuilding } from '../../src/render/city3d/silhouette';
import { eachBuildingTriangle, type BuildingTriangle } from '../../src/render/urbanBuildingGeometry';
import { buildingBox } from '../../src/render/world/buildingsBlocks';
import { buildingBatches } from '../../src/render/world/buildingsMesh';
import { level, part } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import { projectCity } from '../../src/v2/atelier/projection';
import { atelierModel } from '../../src/v2/atelier/scene';
import type { Design, InteriorPlan } from '../../src/v2/atelier/types';
import { standaloneFarmstead } from '../../src/v2/standaloneBuildings';

const outline = rectangle({x:-7,y:-5},{x:7,y:5});
function dwelling(): Design {
  const make = () => level([part(structuredClone(outline))],3.2);
  return {version:1, role:'dwelling', name:'Maison', culture:'european-organic', seed:631,
    levels:[make(),make()], condition:'ruin'};
}
const plan: InteriorPlan = {recipe:'house',storeys:[{
  rooms:[{kind:'hall',outline:outline.outer,body:0,area:140}],
  furniture:[{kind:'bed',outline:rectangle({x:-1,y:-1},{x:1,y:1}).outer}],
  doors:[],windows:[],hearths:[],stairs:[],
}],attic:false,fallback:0,faults:[]};

function sources(d: Design) {
  return city3dFarmSources([standaloneFarmstead(projectCity(d,{x:0,y:0}))],undefined,undefined);
}

describe('Broken buildings', () => {
  it('keeps roofless wall runs in Low, Extra and Ultra, including the box pass', () => {
    const [building] = city3dFarmBuildings(sources(dwelling()),{});
    expect(buildingBox(building,true)).toBe(building);
    expect(buildingBox(building,false)).toBe(building);
    function triangles(roof: 'minimal'|'flat'|'v2'|'crafted', ultra: boolean) {
      const faces: BuildingTriangle[] = [];
      const low = roof === 'minimal';
      buildingBatches([low ? buildingBox(building,true) : building], [0,0], {
        ultra, appearance:{roof, style:'cartographic', diagnostic:'none'},
        snowAltitudes:new Map(), materials:CITY3D_MATERIALS, onFace: f => faces.push(f),
      },low);
      expect(faces.every(f => f.surface==='wall' && f.material?.startsWith('city3d:wall:'))).toBe(true);
      expect(faces.every(f => f.points.flat().every(Number.isFinite))).toBe(true);
      expect(faces.some(f => f.points.some(p=>p[2]>4))).toBe(true);
      expect(faces.some(f => f.normal[2]>.5)).toBe(true);
      expect(faces.some(f => f.normal[0]>.95)).toBe(true);
      expect(faces.some(f => f.normal[0]<-.95)).toBe(true);
      return faces;
    }
    const low=triangles('minimal',true), extra=triangles('crafted',false), ultra=triangles('crafted',true);
    const medium = triangles('flat', false);
    expect(low.length).toBeLessThan(medium.length);
    expect(medium.length).toBe(triangles('v2', false).length);
    expect(medium.length).toBeLessThan(extra.length);
    expect(extra.length).toBeLessThan(ultra.length);
    expect(ultra.length).toBeLessThan(4000);
    expect(triangles('minimal',false)).toEqual(low);
  });

  it('leaves the original plan intact and the furniture, clean floors and roofs out of every cut', () => {
    const d = dwelling(), before = JSON.stringify({d,plan});
    const empty = {...plan,storeys:[]};
    for (const cut of [-1,0,1]) {
      const m = atelierModel(d,plan,cut,undefined,[],true,true);
      expect(m.data.every(Number.isFinite)).toBe(true);
      expect(m.data.every((v,i)=>i%12!==11 || v<=0 || v===17)).toBe(true);
      const atelierEmpty = atelierModel(d,empty,cut,undefined,[],true,true).data;
      expect(atelierEmpty.length).toBe(m.data.length);
      expect(m.data.every((v,i)=>atelierEmpty[i]===v)).toBe(true);
      if (cut===0) expect(m.bounds![1]).toBeLessThanOrEqual(1.06);
    }
    expect(JSON.stringify({d,plan})).toBe(before);
  });

  it('retains the standing frontage next to native stubs, with no cap across their gaps', () => {
    const [source] = sources(dwelling());
    const a=rectangle({x:0,y:0},{x:3,y:.6}), b=rectangle({x:5,y:0},{x:8,y:.6});
    const footprint=[a,b,rectangle({x:0,y:4},{x:8,y:10})];
    const massing = ['ruin','ruin','tile'].map(cover=>({floors:1,cover,roof:'flat',wall:'brick',ridges:[],eave_m:3,rise_m:0}));
    const partial = {...source, footprint, roof_footprint:footprint.slice(-1), historicalCondition:'partial-ruin' as const,
      programme:{role:'dwelling.ruin',massing}};
    const building = silhouetteBuilding(partial);
    for (const overview of [true,false]) {
      const faces: BuildingTriangle[]=[];
      eachBuildingTriangle(building,t=>faces.push(t),overview);
      // The roof mesh also carries the intact facade's projecting lit windows.
      const cover = faces.filter(t => t.surface === 'roof' && !t.material?.startsWith('city3d:wall:lit@'));
      expect(cover.length).toBeGreaterThan(0);
      expect(cover.every(t => t.points.every(p => p[1] >= 4))).toBe(true);
      expect(faces.filter(t=>t.points[0][1]<1 && t.points[0][2]>1).every(t=>t.points.every(p=>p[0]<=3 || p[0]>=5))).toBe(true);
    }
  });
});
