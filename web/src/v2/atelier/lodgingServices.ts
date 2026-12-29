/** Reserve services on the bare ground floor before assigning the guest
 * programme. Never split a locked plan, a route, or a stair landing. */
import { polygonContains } from '../../gen/core/geom';
import { inscribed } from '../../gen/geo/poly';
import { alongWall, wallsOf } from '../interiors/walls';
import { accessGraph, circulationRoom } from './accessGraph';
import { redraw } from './edit';
import { roomSides, splitOutline } from './editGeometry';
import { area, valid } from './geometry';
import { outdoorAreas } from './pilotCourt';
import { doorCandidates } from './pilotThreshold';
import { shape } from './planFootprint';
import type { AnnexUse, PlanStorey, Point } from './types';

export function sanitation(s:PlanStorey, landings?: Point[]):PlanStorey | undefined {
  if (s.rooms.some(r=>r.kind==='privy') || s.rooms.length >= 127) return;
  // Service ranges entered from the open yard are valid hosts too.
  const routes: PlanStorey = landings ? s : {...s, doors:s.doors.map(d =>
    d.rooms[1]===null && !d.front ? {...d,pilotCourt:true} : d)};
  const nodes=accessGraph([routes],0,{landings})[0];
  const bare={...s,windows:[]};
  const boundaries=wallsOf(bare);
  const faces=boundaries.flatMap(w=>{
    if (w.outer || w.loose || w.length<3.6) return [];
    const [a,b]=roomSides(s.rooms,w);
    if(a<0 || b<0) return [];
    const [hall,room]=circulationRoom(s.rooms[a]) ? [a,b] : [b,a];
    const r=s.rooms[room];
    if(!circulationRoom(s.rooms[hall]) || !Number.isFinite(nodes[hall].depth) ||
       r.zone!==undefined || r.area<12 || circulationRoom(r) || r.kind==='stable' ||
       s.stairs.some(f=>polygonContains(r.outline,f.foot)||polygonContains(r.outline,f.head))) return [];
    const doors=s.doors.filter(d=>d.rooms.includes(room));
    if(doors.length!==1 || !doors[0].rooms.includes(hall)) return [];
    return [{w,hall,room,r}];
  });
  // A compound of single-room huts has no gallery. A small bay
  // partitioned at the rear can instead be reached from the yard.
  const detached = landings || faces.length ? [] : boundaries.flatMap(w=>{
    if(!w.outer||w.loose||w.length<1.1) return [];
    const [room]=roomSides(s.rooms,w), r=s.rooms[room];
    if(!r || r.zone!==undefined || r.area<18 || circulationRoom(r) ||
       s.stairs.some(f=>polygonContains(r.outline,f.foot)||polygonContains(r.outline,f.head)))return [];
    const doors=s.doors.filter(d=>d.rooms.includes(room));
    if(doors.length!==1||doors[0].front||doors[0].rooms[1]!==null)return [];
    return [{w,hall:-1,room,r}];
  });
  const outside=detached.length ? outdoorAreas(s) : undefined;
  // Keep the larger side, including the original threshold, in its old slot.
  for(const {w,hall,room,r} of [...faces,...detached].sort((a,b)=>b.w.length-a.w.length).slice(0,12)) {
    for(const pos of w.outer ? [1.9,1.7] : [1.65,w.length-1.65,1.5,w.length-1.5]) {
      const at=w.outer ? alongWall(w,w.length/2,pos) : alongWall(w,pos);
      const parts=splitOutline(r.outline,at,w.outer?w.along:w.inward,at);
      if(!parts) continue;
      const [cubicle,rest]=parts.map(shape).sort((a,b)=>area(a)-area(b));
      if(!valid(cubicle)|| !valid(rest)||area(rest)<8||area(cubicle)<2.2||area(cubicle)>10 ||
         Math.abs(area(cubicle)+area(rest)-area(shape(r.outline)))>0.001 ||
         inscribed(cubicle.outer,[],0.1,1).r<0.7) continue;
      const rooms=s.rooms.slice();
      rooms[room]={...r,outline:rest.outer};
      const index=rooms.length;
      rooms.push({...r,outline:cubicle.outer,kind:'privy',purpose:undefined});
      let trial:PlanStorey;
      try { trial=redraw(bare,rooms,()=>{throw Error('occupied');}); }
      catch {continue;}
      if(trial.doors.some(d=>d.rooms.includes(index)))continue;
      const walls=wallsOf(trial);
      for(const wall of walls){
        if(wall.outer!==w.outer) continue;
        const sides=roomSides(trial.rooms,wall);
        if(!sides.includes(index)||(!wall.outer&&!sides.includes(hall))) continue;
        const door=doorCandidates(trial,wall,undefined,walls)[0];
        if(!door || (wall.outer && outside?.(door,trial)!==0))continue;
        if(wall.outer)door.pilotCourt=true;
        trial.doors.push(door);
        return trial;
      }
    }
  }
}

/** When two rooms form an independent pavilion, put its exterior
 * threshold in the lobby. Otherwise the only habitable space becomes
 * a corridor to an empty lobby, leaving no slot for the programme. */
function enterByLobby(s:PlanStorey) {
  const outdoors=outdoorAreas(s);
  let changed=false;
  for(const [k,door] of s.doors.entries()){
    if(door.front || door.rooms[1]!==null || outdoors(door)!==0) continue;
    const i=door.rooms[0], host=s.rooms[i];
    if(circulationRoom(host)||host.kind==='stable')continue;
    const links=s.doors.filter(d=>d.rooms.includes(i) && d!==door);
    if(links.length!==1)continue;
    const j=links[0].rooms.find(n=>n!==i);
    if(j==null || !circulationRoom(s.rooms[j]) || s.doors.some(d=>d!==links[0]&&d.rooms.includes(j)))continue;
    const trial={...s,windows:[],doors:s.doors.filter(d=>d!==door)};
    const walls=wallsOf(trial);
    for(const wall of walls){
      if(!wall.outer||roomSides(s.rooms,wall)[0]!==j)continue;
      const next=doorCandidates(trial,wall,undefined,walls).find(d=>outdoors(d)===0);
      if(!next)continue;
      s.doors[k]={...next,pilotCourt:true};
      changed=true;
      break;
    }
  }
  return changed;
}

/** A terminal stall bay needs a wide door onto traversable ground. No
 * animal traffic is routed through an indoor passage or the main hall. */
function stableEntrance(s:PlanStorey, required:boolean) {
  const outdoors=outdoorAreas(s);
  const bare={...s,windows:[]};
  const walls=wallsOf(bare);
  // A small guest house still needs a kitchen and a shared room. The
  // optional stable must never displace either of them.
  if (!required && s.rooms.filter(r=>!circulationRoom(r)&&r.kind!=='privy').length<3) return false;
  const options=walls.flatMap(w=>{
    if(!w.outer||w.length<1.8)return [];
    const [i]=roomSides(s.rooms,w);
    const r=s.rooms[i];
    if(!r||r.zone!==undefined||r.area<14||circulationRoom(r)||r.kind==='privy' ||
       s.stairs.some(f=>polygonContains(r.outline,f.foot)||polygonContains(r.outline,f.head)))return [];
    const doors=s.doors.filter(d=>d.rooms.includes(i));
    if(doors.length!==1 || doors[0].rooms[1]===null ||
       !doors[0].rooms.some(j=>j!==null && circulationRoom(s.rooms[j]))) return [];
    // A compact stall hall can use an adjoining tack lobby when both
    // are in a freestanding pavilion with its own separate entrance.
    const lobby=doors[0].rooms.find(j=>j!==null && j!==i);
    if(r.area<20 && (!required || lobby==null || s.rooms[lobby].area+r.area<20 ||
       !s.doors.some(d=>d.rooms[0]===lobby && d.rooms[1]===null && !d.front)))return [];
    const door=doorCandidates(bare,w,undefined,walls,w.length<2.1?1.6:1.8).find(d=>outdoors(d)===0);
    return door ? [{door,i,score:r.area+(r.kind==='stable'?100:0)}] : [];
  });
  const choice=options.sort((a,b)=>b.score-a.score)[0];
  if(!choice)return false;
  s.doors.push(choice.door);
  const room=s.rooms[choice.i];
  room.kind='stable';
  delete room.purpose;
  return true;
}

export function reserveLodgingServices(s:PlanStorey, yard:AnnexUse[], animals:boolean, required:boolean) {
  if(s.rooms.length<3||s.furniture?.length||!s.pilotAccess) return false;
  const moved=enterByLobby(s);
  const partition=yard.includes('privy')?undefined:sanitation(s);
  if(partition) Object.assign(s,partition);
  const stable=animals&&!yard.includes('stable')&&!s.rooms.some(r=>r.kind==='stable')&&stableEntrance(s,required);
  return moved||!!partition||stable;
}
