/** A native ruin may already be a short strip of wall or a mound. The
 * workshop sends the complete footprint, including any courtyards. Build
 * the visible masonry only while its area is being meshed. */
import type { Point } from '../../../../rust/bridge/housesContract';
import { Rng } from '../../gen/core/rng';
import type { BuildingTriangle, BuildingVector as V, OverviewVolume } from '../urbanBuildingGeometry';
import { pointInRing } from '../util';
import { orientedBox, ringArea } from './roofGeometry';

// The city shares a massing mesh between Medium and High. The other
// three meshes are the overview, Extra and Ultra, respectively.
export type RuinDetail = 0 | 1 | 2 | 3;

export interface Ruin {
  seed: string;
  bottom: number;
  mound: boolean;
  cut?: number;
}

// Keep the coating chosen by the volume on both faces. Only the exposed
// section, splash zone and debris switch to the underlying construction.
function fracture(material: string, colors: string[]) {
  const [core, damp, ...chips] = colors.map(color => 'city3d:wall:' + material + '@' + color);
  return { core, damp, chips };
}
const stonework = fracture('stone', ['817565','595546','a79a83','71685a','938879','887969']);
const timber = fracture('wood', ['705138','49382b','aa8154','69513b','987047','5a412e']);
const adobe = fracture('earth', ['947353','604b39','b19470','856247','9a7555','ad8764']);
const brick = fracture('brick', ['995e47','67453a','b48169','825541','986143','a17761']);
const metal = fracture('steel', ['676869','444341','83756a','524e4c','73665f','79797a']);
function substrate(coating: string) {
  switch (coating.split('@', 1)[0]) {
    case 'city3d:wall:timber':
    case 'city3d:wall:wood':
    case 'city3d:wall:bamboo':
    case 'city3d:wall:hide': return timber;
    case 'city3d:wall:earth':
    case 'city3d:wall:wattle': return adobe;
    case 'city3d:wall:brick': return brick;
    case 'city3d:wall:glass':
    case 'city3d:wall:steel': return metal;
    default: return stonework;
  }
}
const length = (a: Point, b: Point) => Math.hypot(b.x-a.x, b.y-a.y);

/** Everything is a wall face, including exposed cores and loose blocks.
 * A roof face here would receive snow, ridge trim and a plan outline. */
export function emitRuin(volume: OverviewVolume, ruin: Ruin, emit: (t: BuildingTriangle) => void, detail: RuinDetail) {
  const { materials, z_m: grade, wall_height_m: height } = volume;
  const shape = volume.footprint[0];
  if (!shape?.outer.length) return;
  const box = orientedBox(shape.outer);
  if (!box || box.halfWidth < .001) return;
  const rng = new Rng(ruin.seed);
  const strip = !shape.holes.length && box.halfWidth <= .8 && shape.outer.length === 4;
  const width = strip ? box.halfWidth * 2 : Math.min(.8, .26 + height * .028, box.halfWidth * .4);
  const peak = Math.min(24, Math.max(.18, height));
  const surface = materials.coating;
  const broken = substrate(surface);
  const { core, damp, chips } = broken;
  const inside = (x: number,y: number) => pointInRing(shape.outer,x,y) && !shape.holes.some(h => pointInRing(h,x,y));
  function tri(a: V, b: V, c: V, material: string) {
    const x = b[0]-a[0], y = b[1]-a[1], z = b[2]-a[2];
    const u = c[0]-a[0], v = c[1]-a[1], w = c[2]-a[2];
    const nx = y*w-z*v, ny = z*u-x*w, nz = x*v-y*u;
    const n = Math.hypot(nx,ny,nz);
    if (n > 1e-8) emit({points:[a,b,c],normal:[nx/n,ny/n,nz/n],materials,material,surface:'wall'});
  }
  function quad(a: V,b: V,c: V,d: V,material: string) {
    tri(a,b,c,material);
    tri(a,c,d,material);
  }

  // Independent streams keep all major breaks, blocks and openings fixed
  // across zoom levels, cutaways and switches between Extra and Ultra.
  const debris = rng.fork('fall');
  let stones = [0, 10, 44, 110][detail];
  function fragment(x: number,y: number,r: number,random: Rng, flat = false) {
    const turn = random.range(0, Math.PI*2);
    const rock = flat ? damp : random.pick(chips);
    const top: V = [x + r*.14, y - r*.19, grade + r * (flat ? .085 : random.range(.54,1.08))];
    if (broken === timber && !flat) {
      // A split length of beam, with its jagged end resting on the ground.
      const dx = Math.cos(turn)*r, dy = Math.sin(turn)*r;
      const at = (u: number, v: number, z: number): V =>
        [x + dx*u - dy*v, y + dy*u + dx*v, grade + z*r - .012];
      const a = at(-1.6,-.29,0), b = at(1.7,-.29,0), c = at(1.2,.29,0), d = at(-1.6,.29,0);
      const e = at(-1.5,0,.62), f = at(1.28,0,.35);
      quad(a,b,f,e,rock);
      quad(c,d,e,f,core);
      tri(a,e,d,chips[0]);
      tri(b,c,f,chips[0]);
      return;
    }
    const rim: V[] = [];
    for (let k=0;k<5;k++) {
      const angle = turn+k*2*Math.PI/5;
      const s = r * random.range(.67,1);
      rim.push([x+Math.cos(angle)*s,y+Math.sin(angle)*s,grade-.04]);
    }
    for (let k=0;k<5;k++) tri(rim[k],rim[(k+1)%5],top,rock);
  }
  if (ruin.mound) {
    const {center:{x,y},halfWidth:r} = box;
    fragment(x,y,r*.85,debris);
    for (let k=0;k<detail*6;k++) fragment(x+debris.range(-.68,.68)*r,y+debris.range(-.68,.68)*r,r*debris.range(.18,.48),debris);
    return;
  }

  function run(a: Point, b: Point, start: number, end: number, left: number, right: number, key: string, thickness = width, partition = false) {
    const len = length(a,b), span = end-start;
    if (span < .08 || len < .08) return;
    const ux = (b.x-a.x)/len, uy = (b.y-a.y)/len;
    const at = (t: number, across: number,z: number): V => [a.x+ux*t-uy*across,a.y+uy*t+ux*across,grade+z];
    const weather = rng.fork(key);
    const damage = detail === 3 ? rng.fork(key+'/spall') : undefined;
    const count = detail >= 2 ? Math.min(24, Math.max(3, Math.ceil(span/.49)))
      : detail ? Math.min(9, Math.ceil(span/.92)) : Math.min(3, Math.ceil(span/2));
    const floor = ruin.bottom-grade;
    const cap = ruin.cut ?? Infinity;
    function section(i: number) {
      const t = i/count;
      const along = start+span*t;
      const rough = i && i<count ? weather.range(-.25,.25)*Math.min(1.7,peak*.5) : 0;
      const h = Math.min(cap, Math.max(.11, left+(right-left)*t+rough));
      const scar = Math.min(h*.68,weather.range(.13,.68));
      const base = Math.min(h-scar,weather.range(.12,.48));
      const chip = weather.range(.01,.26)*thickness;
      return {
        foot:at(along,0,floor), backFoot:at(along,thickness,floor),
        dry:at(along,0,base), backDry:at(along,thickness,base),
        worn:at(along,0,h-scar), backWorn:at(along,thickness,h-scar*.82),
        crown:at(along,chip,h), back:at(along,thickness-chip*.7,Math.max(.06,h-chip*.9)),
      };
    }
    let p = section(0);
    if (detail >= 2) {
      quad(p.backFoot,p.foot,p.worn,p.backWorn,core);
      quad(p.backWorn,p.worn,p.crown,p.back,core);
    } else quad(p.backFoot,p.foot,p.crown,p.back,core);
    for (let i=1;i<=count;i++) {
      const q = section(i);
      if (detail >= 2) {
        // A damp base, patches of the original facing, and an exposed,
        // chipped crown. Vary their boundaries independently at each end.
        quad(p.foot,q.foot,q.dry,p.dry,damp);
        quad(q.backFoot,p.backFoot,p.backDry,q.backDry,damp);
        quad(p.dry,q.dry,q.worn,p.worn,partition ? core : surface);
        quad(q.backDry,p.backDry,p.backWorn,q.backWorn,partition ? core : surface);
        quad(p.worn,q.worn,q.crown,p.crown,core);
        quad(q.backWorn,p.backWorn,p.back,q.back,core);
      } else {
        quad(p.foot,q.foot,q.crown,p.crown,surface);
        quad(q.backFoot,p.backFoot,p.back,q.back,surface);
      }
      quad(p.crown,q.crown,q.back,p.back,chips[i%3]);
      if (damage && !partition && damage.chance(.42)) {
        // A few courses delaminate on the outer face, leaving a dark
        // fracture with daylight on the broken edges of the facing.
        const x = start+span*(i-.5)/count;
        const w = Math.min(.22,span/count*.37);
        const z = (Math.min(p.worn[2],q.worn[2])-grade)*damage.range(.38,1);
        if (z>.65) {
          const point = at(x,-.036,z-.24);
          const l = at(x-w,-.004,z-.16), r = at(x+w,-.005,z-.17);
          const hi = at(x+w*.4,-.004,z-.04), lo = at(x-w*.55,-.006,z-.55);
          tri(l,lo,point,damp);
          tri(lo,r,point,core);
          tri(r,hi,point,chips[0]);
          tri(hi,l,point,core);
        }
      }
      p = q;
    }
    if (detail >= 2) {
      quad(p.foot,p.backFoot,p.backWorn,p.worn,core);
      quad(p.worn,p.backWorn,p.back,p.crown,core);
    } else quad(p.foot,p.backFoot,p.back,p.crown,core);
    if (!detail || partition || !stones) return;
    const fall = rng.fork(key+'/debris');
    const countRocks = Math.min(stones, Math.ceil(span*1.35)+2);
    stones -= countRocks;
    for (let i=0;i<countRocks;i++) {
      const r = fall.range(.09,.36);
      const t = fall.range(start,end);
      const [x,y] = at(t,thickness+fall.range(.12,1.24),0);
      if (!strip && !inside(x,y)) continue;
      if (i%3===0) fragment(x,y,r*1.9,fall,true);
      fragment(x,y,r,fall);
      if (detail===3) for (let j=0;j<2;j++) {
        const [u,v] = at(t+debris.range(-.4,.4),thickness+debris.range(.15,1.8),0);
        if (strip || inside(u,v)) fragment(u,v,debris.range(.045,.15),debris);
      }
    }
  }

  // Native city walls are already the thickness of a single wall. Do
  // not draw a second perimeter inside each stub or bridge its door gap.
  if (strip) {
    const ring = ringArea(shape.outer)>0 ? shape.outer : [...shape.outer].reverse();
    const i = length(ring[0],ring[1]) >= length(ring[1],ring[2]) ? 0 : 1;
    const a=ring[i], b=ring[i+1];
    const high = peak*rng.range(.84,1), low = peak*rng.range(.24,.69);
    const reverse = rng.chance(.5);
    run(a,b,0,length(a,b),reverse ? low : high,reverse ? high : low,'stub');
    return;
  }
  for (const [j,source] of [shape.outer,...shape.holes].entries()) {
    const ring = (ringArea(source)>0)===(j===0) ? source : [...source].reverse();
    const n = ring.length;
    const standing = rng.int(0,n-1);
    const corners = ring.map((_,i) => peak * (i===standing ? .96 : rng.range(.15,.83)));
    for (let i=0;i<n;i++) {
      const k=(i+1)%n, a=ring[i], b=ring[k], len=length(a,b);
      if (len < .12) continue;
      const key = j+'/'+i, r = rng.fork(key+'/break');
      const h = corners[i], g = corners[k];
      if (i!==standing && k!==standing && r.chance(.24)) continue;
      if (len<2 || (i===standing && len<4)) {
        run(a,b,0,len,h,g,key);
        continue;
      }
      const cut = len*r.range(.38,.64);
      const gap = Math.min(len*.28,r.range(.46,1.6));
      const sill = Math.min(.82,peak*.23);
      run(a,b,0,cut-gap,h,Math.max(sill,h*r.range(.22,.82)),key+'a');
      run(a,b,cut+gap,len,Math.max(sill,g*r.range(.16,.76)),g,key+'b');
      if (i!==standing && r.chance(.49)) run(a,b,cut-gap,cut+gap,sill*.81,sill,key+'s');
      if (detail && j===0 && len>4 && (i===standing || r.chance(.27))) {
        const x = a.x+(b.x-a.x)*.18, y = a.y+(b.y-a.y)*.18;
        const depth = Math.min(4, box.halfWidth*.83);
        const tail = {x:x-(b.y-a.y)*depth/len,y:y+(b.x-a.x)*depth/len};
        if (inside(tail.x,tail.y) && inside((x+tail.x)/2,(y+tail.y)/2))
          run({x,y},tail,width*.85,depth,Math.min(1.47,h*.57),.15,key+'p',width*.65,true);
      }
    }
  }
}
