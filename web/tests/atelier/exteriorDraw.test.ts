import { describe, expect, it } from 'vitest';
import { example, level, part } from '../../src/v2/atelier/document';
import { nextExterior } from '../../src/v2/atelier/exteriorDraw';

describe('New building',()=>{
  it('ignores regenerated ids and prefers an extra wing or floor over a small size change',async()=>{
    const d=example(true);
    const chosen=await nextExterior(d,3,async seed=>{
      const next=example(true);
      next.seed=seed;
      if(seed===4) next.levels[0].parts[0].outer[0].x-=1;
      if(seed===5) next.levels.push(level([part(next.levels[1].parts[0])]));
      return next;
    });
    expect(chosen?.seed).toBe(5);
  });
  it('does not silently reroll the rooms on a fixed form and wraps seeds safely',async()=>{
    const seeds:number[]=[];
    const next=await nextExterior(example(true),0xffffffff,async seed=>{
      seeds.push(seed);
      return {...example(true),seed};
    });
    expect(next).toBeUndefined();
    expect(seeds).toEqual([0xffffffff,1,2,3,4,5,6,7]);
  });
});
