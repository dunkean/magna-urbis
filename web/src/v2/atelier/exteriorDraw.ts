import type { Design } from './types';

// Compare occupied mass, not UUIDs, room functions, furniture or materials.
// Prioritise a different arrangement on ordinary rolls. A typed seed or
// a curated model is exact and must not silently jump to a different seed.
export function structure(d:Design) {
  return d.levels.slice(d.basements??0).map(l=>{
    const ranges=l.parts.filter(p=>!p.annexUse);
    return [ranges.length,ranges.reduce((n,p)=>n+p.holes.length,0),l.parts.length].join('/');
  }).join('|');
}
function envelope(d:Design) {
  return JSON.stringify(d.levels.slice(d.basements??0).map(l=>[l.height,l.parts.map(p=>[p.outer,p.holes,p.extra,p.roof,p.pitch,p.turn])]));
}

export async function nextExterior(before:Design, seed:number, build:(seed:number)=>Promise<Design>) {
  const shape=structure(before), previous=envelope(before);
  let changed:Design|undefined;
  for(let offset=0;offset<8;offset++) {
    const next=await build((seed-1+offset)%0xffffffff+1);
    if (structure(next)!==shape) return next;
    if (!changed && envelope(next)!==previous) changed=next;
  }
  return changed;
}
