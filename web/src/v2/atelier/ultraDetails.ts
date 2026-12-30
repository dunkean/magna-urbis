import { facadeProgramme, type EntranceLight } from './facadeProgramme';
import { houseWallStyle } from '../../render/houseWallArt';
import { pointInRing, segSegT } from '../../gen/geo/poly';
import { Rng } from '../../gen/core/rng';
import { featureBox } from '../../render/city3d/features';
import { RoofBuilder } from '../../render/city3d/roofGeometry';
import { familyOf } from '../interiors/families';
import { alongWall, stretches, wallsOf, type Wall } from '../interiors/walls';
import { habitat } from './habitat';
import { traditionOf } from './projection';
import type { Design, InteriorPlan, Point, Shape } from './types';

const material = (name: string, tint: string) => `city3d:detail:${name}@${tint}`;
const iron = material('forged-iron', '3b3730');
const oak = material('oiled-oak', '77563a');
const stone = material('dressed-stone', 'aa9780');
const zinc = material('anodized-metal', '747d7d');
const leaves = ['405635', '5c7040', '6e7c45', '879452'].map(tint => material('leaf', tint));
const flowers = ['b34651', 'd67f85', 'ebc599', 'e2d9bf', '926b9f'].map(tint => material('flower', tint));

type Interval = [number, number];

function approach(wall: Wall): Point[][] {
  return wall.openings.flatMap(({ door, from, to }) => door ? [[
    alongWall(wall, from - 0.28),
    alongWall(wall, to + 0.28),
    alongWall(wall, to + 0.28, -0.95),
    alongWall(wall, from - 0.28, -0.95),
  ]] : []);
}

function facade(mesh: RoofBuilder, wall: Wall, base: number, parts: readonly Shape[], approaches: Point[][]) {
  const angle = Math.atan2(wall.along.y, wall.along.x);
  const inside = (p: Point) => parts.some(part => pointInRing(part.outer, p) && !part.holes.some(hole => pointInRing(hole, p)));
  const rings = parts.flatMap(part => [part.outer, ...part.holes]);
  const p = (s: number, z: number, out: number) => ({ ...alongWall(wall, s, -out), z: base + z });
  const box = (s: number, width: number, out: number, depth: number, z: number, height: number, mat: string) => {
    const at = p(s, z, out);
    featureBox(mesh, at.x, at.y, width, depth, height, angle, at.z, mat);
  };
  const front = (s: number, out: number, points: [number, number][], mat: string) =>
    mesh.gable(points.map(([u, z]) => p(s + u, z, out)), mat, p(s, 0, out - 1));

  // A plan wall can face a terrace, gap in a layout, or another wing. Anchor
  // each fitting to a continuous physical edge and keep its projection clear.
  const supported = (lo: number, hi: number, depth: number, overhead = false) => {
    if (lo < 0.12 || hi > wall.length - 0.12) return false;
    const eps = 0.018;
    const onEdge = (ring: Point[]) => ring.some((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const project = (q: Point) => (q.x - wall.a.x) * wall.along.x + (q.y - wall.a.y) * wall.along.y;
      const offset = (q: Point) => (q.x - wall.a.x) * wall.inward.x + (q.y - wall.a.y) * wall.inward.y;
      if (Math.max(Math.abs(offset(a)), Math.abs(offset(b))) > eps) return false;
      const u = project(a), v = project(b);
      return Math.min(u, v) <= lo + eps && Math.max(u, v) >= hi - eps;
    });
    if (!rings.some(onEdge)) return false;
    const outer = [p(lo, 0, 0.025), p(hi, 0, 0.025), p(hi, 0, depth), p(lo, 0, depth)];
    if ([lo, (lo + hi) / 2, hi].some(s => !inside(p(s, 0, -0.024))) || outer.some(inside)) return false;
    const crosses = (ring: Point[]) => ring.some((a, i) => outer.some((b, j) => segSegT(a, ring[(i + 1) % ring.length], b, outer[(j + 1) % outer.length])));
    return !rings.some(crosses) && (overhead || !approaches.some(path => crosses(path) || path.some(q => pointInRing(outer, q)) || outer.some(q => pointInRing(path, q))));
  };
  return { p, box, front, supported };
}
type Facade = ReturnType<typeof facade>;

/** A solid, bevelled section bonded into the wall, with individually closed ends. */
function moulding(mesh: RoofBuilder, f: Facade, [lo, hi]: Interval, z: number, profile: readonly Interval[], body: string, lip: string) {
  const back = profile[0][0];
  const middle = (lo + hi) / 2;
  for (let i = 1; i < profile.length; i++) {
    const [out0, h0] = profile[i - 1], [out1, h1] = profile[i];
    const lower = z + h0, upper = z + h1;
    const finish = i >= profile.length - 2 ? lip : body;
    mesh.gable([f.p(lo, lower, out0), f.p(hi, lower, out0), f.p(hi, upper, out1), f.p(lo, upper, out1)], finish, f.p(middle, z, back - 1));
    for (const [end, inset] of [[lo, 1], [hi, -1]]) {
      const points = [f.p(end, lower, out0), f.p(end, upper, out1)];
      if (out1 !== back) points.push(f.p(end, upper, back));
      if (out0 !== back) points.push(f.p(end, lower, back));
      mesh.gable(points, finish, f.p(end + inset, z, 0));
    }
  }
}

type ReliefKind = 'stone' | 'brick' | 'wood' | 'render' | 'metal';
const reliefFinishes: Record<ReliefKind, [string, string, string]> = {
  stone: ['moulded-stone', 'b7a58d', 'c5b399'],
  brick: ['pressed-brick', '9c6148', 'ad7154'],
  wood: ['carved-timber', '684f39', '8a6746'],
  render: ['rendered-course', 'b4a388', 'c4b598'],
  metal: ['folded-drip-cap', '727876', '9a9f98'],
};

function wallRelief(mesh: RoofBuilder, f: Facade, span: Interval, height: number, kind: ReliefKind, elaborate: boolean) {
  const [name, main, edge] = reliefFinishes[kind];
  const face = material(name, main), lip = material(name, edge);
  const z = height - 0.39;
  const profile: Interval[] = kind === 'metal'
    ? [[-0.022, 0], [0.073, 0.036], [0.073, 0.084], [0.048, 0.12], [-0.022, 0.143]]
    : kind === 'wood'
      ? [[-0.022, 0], [0.084, 0.037], [0.084, 0.133], [0.128, 0.168], [0.128, 0.207], [-0.022, 0.24]]
      : [[-0.022, 0], [0.068, 0.036], [0.084, 0.09], [0.132, 0.125], [0.147, 0.184], [-0.022, 0.228]];
  moulding(mesh, f, span, z, profile, face, lip);
  if (!elaborate || kind === 'metal' || kind === 'render') return;
  const [lo, hi] = span, width = hi - lo;
  const spacing = kind === 'wood' ? 0.62 : kind === 'brick' ? 0.29 : 0.4;
  const count = Math.min(12, Math.max(2, Math.floor(width / spacing)));
  for (let i = 0; i < count; i++) {
    const s = lo + ((i + 0.5) * width) / count;
    if (kind === 'wood') {
      // Square peg heads stand proud of the timber plate at its joint line.
      f.box(s, 0.038, 0.087, 0.026, z + 0.068, 0.04, material('oak-peg-head', 'aa875f'));
    } else {
      // Dentils meet the bottom bevel and leave a shadow between each block.
      const half = kind === 'brick' ? 0.049 : 0.069;
      moulding(mesh, f, [s - half, s + half], z - 0.079, [[-0.016, 0], [0.079, 0.044], [0.079, 0.1], [-0.016, 0.126]], face, lip);
    }
  }
}

/** Free space between the actual apertures, including their joinery and approach. */
function clearIntervals(wall: Wall): Interval[] {
  return stretches(wall, () => true).map(([lo, hi]) => [
    lo + (lo === 0 ? 0.26 : 0.53),
    hi - (hi === wall.length ? 0.26 : 0.53),
  ]);
}

function lantern(mesh: RoofBuilder, f: Facade, x: number, z: number, kind: EntranceLight) {
  if(kind==='none')return;
  // Sweep a closed section about the local vertical. Torches lean away
  // from the wall. The other forms hang or sit on a projecting shelf.
  const body=(levels:number[][],finish:string,facets=8)=>{
    let last:ReturnType<Facade['p']>[]=[];
    for(const [height,radius,out] of levels){
      const ring=Array.from({length:facets},(_,i)=>{
        const a=i*2*Math.PI/facets;
        return f.p(x+radius*Math.cos(a),z+height,out+radius*Math.sin(a));
      });
      if(last.length)for(let i=0;i<facets;i++){
        const j=(i+1)%facets;
        mesh.gable([last[i],last[j],ring[j],ring[i]],finish,f.p(x,z,out));
      }else mesh.face(ring.slice().reverse(),finish);
      last=ring;
    }
    mesh.face(last,finish);
  };
  if(kind==='torch'){
    const cord=material('torch-binding','77532f');
    f.box(x,.085,.052,.14,z-.23,.24,oak);
    body([[-.38,.026,.057],[.08,.042,.254]],material('torch-shaft','704224'));
    body([[.01,.045,.224],[.19,.084,.307],[.23,.068,.32]],material('torch-fibre','ab793e'));
    for(const y of [-.19,-.13,.052,.106,.157]) {
      const out=.22+y*.44, width=y<0?.042:.077;
      body([[y,width,out],[y+.021,width,out+.009]],cord);
    }
    body([[.223,.071,.32],[.25,.056,.332]],material('charred-wick','362923'));
    return;
  }
  if(kind==='strip'){
    f.box(x,.16,.053,.155,z-.37,.57,material('light-housing','243541'));
    f.box(x,.058,.14,.026,z-.31,.46,material('light-strip','4af8fa'));
    f.box(x-.052,.021,.14,.03,z+.02,.13,material('status-light','ff578a'));
    return;
  }
  if(kind==='living'||kind==='crystal'){
    const plant=kind==='living';
    f.box(x,.055,.15,.34,z+.17,.041,plant?oak:iron);
    body([[-.29,.017,.284],[-.07,.116,.284],[.081,.084,.284],[.175,.021,.284]],
      plant?material('luminous-pod','aade8c'):material('crystal-lamp','81addf'),plant?9:5);
    return;
  }
  if(kind==='oil'||kind==='basket'||kind==='forge'){
    const shelf=kind==='oil'?material('clay-shelf','926042'):iron;
    f.box(x,.086,.14,.32,z-.132,.067,shelf);
    if(kind==='oil'){
      body([[-.09,.058,.22],[-.047,.138,.22],[.01,.102,.22]],material('oil-cup','b16f39'));
      f.box(x,.04,.32,.052,z-.01,.063,material('wick','53351f'));
    }else{
      body([[-.09,.055,.245],[.125,.144,.245]],material('brazier','483730'));
      for(let j=0;j<7;j++){
        const y=-.067+j*.031, r=.078+j*.012;
        body([[y,r,.245],[y+.013,r,.245]],iron);
      }
      if(kind==='forge')f.box(x,.28,.244,.27,z+.155,.056,material('forge-hood','625045'));
    }
    return;
  }
  if(kind==='electric') {
    f.box(x, 0.25, 0.045, 0.14, z - 0.2, 0.31, zinc);
    f.box(x, 0.19, 0.105, 0.028, z - 0.145, 0.18, material('opal-diffuser', 'f3e0ac'));
    return;
  }
  f.box(x, 0.12, 0.022, 0.084, z - 0.12, 0.37, iron);
  f.box(x, 0.052, 0.225, 0.49, z + 0.21, 0.055, iron);
  mesh.gable([f.p(x - 0.018, z - 0.11, 0.045), f.p(x - 0.018, z + 0.21, 0.37), f.p(x - 0.018, z + 0.15, 0.37)], iron, f.p(x + 0.1, z, 0.2));
  f.box(x, 0.036, 0.415, 0.04, z + 0.11, 0.11, iron);
  if(kind==='pierced'||kind==='gas'){
    const brass=material('brass-shade','986031');
    const faceted=kind==='pierced';
    body([[-.265,.034,.415],[-.19,.119,.415],[.018,.12,.415],[.108,.033,.415]],
      faceted?brass:material('gas-glass','f2d59b'),6);
    if(faceted)for(const y of [-.135,-.058])for(const offset of [-.045,.045])
      f.front(x+offset,.522,[[-.024,z+y],[0,z+y+.029],[.024,z+y],[0,z+y-.029]],material('lamp-cutout','f6b451'));
    body([[.012,.133,.415],[.12,.044,.415]],faceted?brass:iron,6);
    return;
  }
  if (kind==='paper') {
    const ring = (u: number, r: number) => Array.from({ length: 8 }, (_, j) => {
      const a = (j * Math.PI) / 4;
      return f.p(x + Math.cos(a) * r, z + u, 0.415 + Math.sin(a) * r);
    });
    const foot = ring(-0.25, 0.067), waist = ring(-0.09, 0.123), cap = ring(0.09, 0.068);
    for (let j = 0; j < 8; j++) {
      const k = (j + 1) % 8;
      const mat = material('lantern-paper', j % 2 ? 'dba66a' : 'e8bd7d');
      mesh.gable([foot[j], foot[k], waist[k], waist[j]], mat, f.p(x, z, 0.415));
      mesh.gable([waist[j], waist[k], cap[k], cap[j]], mat, f.p(x, z, 0.415));
    }
    f.box(x, 0.12, 0.415, 0.12, z + 0.085, 0.044, iron);
    f.box(x, 0.12, 0.415, 0.12, z - 0.29, 0.045, iron);
    return;
  }
  f.box(x, 0.2, 0.415, 0.19, z - 0.23, 0.27, material('lantern-horn', 'd7ad60'));
  f.box(x, 0.24, 0.415, 0.23, z - 0.26, 0.045, iron);
  f.box(x, 0.25, 0.415, 0.24, z + 0.026, 0.04, iron);
  f.box(x, 0.137, 0.415, 0.14, z + 0.066, 0.051, iron);
  for (const shift of [-0.093, 0.093]) {
    f.box(x + shift, 0.021, 0.415, 0.204, z - 0.227, 0.254, iron);
    f.box(x + shift, 0.025, 0.517, 0.025, z - 0.227, 0.254, iron);
  }
}

function plaque(f: Facade, x: number, z: number, inn: boolean, ceramic: boolean, modern: boolean) {
  const finish = modern ? zinc : ceramic ? material('glazed-border', '287372') : oak;
  const sign = modern ? material('enamel-sign', '254f57') : ceramic ? material('glazed-tile', 'c5b88b') : material('painted-sign', inn ? '536154' : '824b3b');
  f.box(x, 0.59, 0.038, 0.105, z - 0.21, 0.42, finish);
  f.box(x, 0.52, 0.085, 0.028, z - 0.18, 0.36, sign);
  const mark = material('sign-paint', modern ? 'e1e4dc' : 'e1c98d');
  if (inn) {
    f.front(x, 0.102, [[-0.09, z + 0.105], [0.07, z + 0.105], [0.038, z + 0.004], [-0.057, z + 0.004]], mark);
    f.box(x - 0.01, 0.025, 0.107, 0.012, z - 0.077, 0.1, mark);
    f.box(x - 0.01, 0.115, 0.107, 0.012, z - 0.089, 0.024, mark);
  } else {
    f.front(x, 0.103, [[-0.12, z], [0, z - 0.12], [0.12, z], [0, z + 0.12]], mark);
    f.front(x, 0.107, [[-0.055, z], [0, z - 0.056], [0.055, z], [0, z + 0.056]], sign);
  }
}

function leaf(f: Facade, s: number, z: number, out: number, size: number, rng: Rng, pigment: string) {
  const turn = rng.range(-2.2, 2.2);
  const dx = Math.cos(turn) * size, dz = Math.sin(turn) * size;
  f.front(s, out, [[-dx, z - dz], [-dz * 0.52, z + dx * 0.52], [dx, z + dz], [dz * 0.52, z - dx * 0.52]], pigment);
}

function planter(f: Facade, x: number, w: number, z: number, rng: Rng, modern: boolean, dry: boolean) {
  const body = modern ? zinc : dry ? material('unglazed-terracotta', 'a76443') : oak;
  const trim = modern ? material('planter-rim', '939a95') : dry ? material('terracotta-rim', 'b77a51') : material('planter-rim', '8c6342');
  for (const end of [-0.35, 0.35]) f.box(x + end * w, 0.075, 0.095, 0.24, z - 0.092, 0.1, modern ? zinc : iron);
  f.box(x, w - 0.06, 0.145, 0.32, z, 0.16, body);
  f.box(x, w, 0.148, 0.35, z + 0.135, 0.047, trim);
  f.box(x, w - 0.095, 0.148, 0.26, z + 0.171, 0.022, material('potting-soil', '514336'));
  const blooms = [rng.pick(flowers), rng.pick(flowers)];
  for (let j = 0; j < 8; j++) {
    const s = x + w * ((j + 0.55) / 8 - 0.5);
    const top = z + rng.range(0.24, 0.37), out = rng.range(0.18, 0.34);
    f.box(s, 0.013, out, 0.013, z + 0.18, top - z - 0.18, leaves[0]);
    leaf(f, s - 0.015, top - 0.037, out + 0.015, rng.range(0.045, 0.083), rng, rng.pick(leaves));
    leaf(f, s + 0.021, top - 0.073, out + 0.025, rng.range(0.042, 0.067), rng, rng.pick(leaves));
    if (dry && j % 2) continue;
    leaf(f, s, top, out + 0.035, rng.range(0.027, 0.05), rng, rng.pick(blooms));
    leaf(f, s, top + 0.015, out + 0.036, 0.014, rng, blooms[1]);
  }
}

function ivy(f: Facade, x: number, height: number, rng: Rng) {
  const stem = material('ivy-stem', '5c563c');
  let prev = x;
  let low = 0.025;
  const steps = Math.ceil(height / 0.17);
  for (let j = 1; j <= steps; j++) {
    const z = (j * height) / steps;
    const s = x + Math.sin(j * 0.89) * 0.14;
    f.front(x, 0.045, [[prev - x - 0.013, low], [prev - x + 0.013, low], [s - x + 0.013, z], [s - x - 0.013, z]], stem);
    const spread = 0.13 + 0.21 * Math.sin((j / (steps + 3)) * Math.PI);
    for (const dir of [-1, 1]) {
      const u = s + dir * rng.range(0.08, spread);
      f.front(s, 0.047, [[0, z - 0.025], [u - s, z + 0.035], [u - s, z + 0.047], [0, z - 0.008]], stem);
      leaf(f, u, z + 0.047, rng.range(0.057, 0.098), rng.range(0.072, 0.129), rng, rng.pick(leaves));
      leaf(f, u + dir * 0.04, z - 0.026, rng.range(0.1, 0.16), rng.range(0.05, 0.088), rng, rng.pick(leaves));
    }
    prev = s;
    low = z;
  }
}

// A visible butt belongs to a perpendicular exterior log, never a
// partition. Alternate the lap direction and leave every opening clear.
function logEnds(mesh: RoofBuilder, f: ReturnType<typeof facade>, wall: Wall, height: number, parts: readonly Shape[]) {
  for(const end of [0,wall.length]){
    const corner=f.p(end,0,0);
    if(!parts.some(part=>part.outer.some((p,i,ring)=>{
      if(Math.hypot(p.x-corner.x,p.y-corner.y)>.025)return false;
      const prev=ring[(i+ring.length-1)%ring.length], next=ring[(i+1)%ring.length];
      const u=prev.x-p.x,v=prev.y-p.y,x=next.x-p.x,y=next.y-p.y;
      return Math.hypot(u,v)>1 && Math.hypot(x,y)>1 && Math.abs(u*x+v*y)<.04*Math.hypot(u,v)*Math.hypot(x,y);
    })))continue;
    const s=end ? end-.25 : .25;
    if(!f.supported(s-.124,s+.124,.23)||wall.openings.some(o=>o.from<s+.17 && o.to>s-.17))continue;
    const parity=Math.abs(wall.along.x)>.707 ? 0 : 1;
    for(let i=parity; i<10 && mesh.faces.length<880;i+=2){
      const z=height-(i+.5)*3/11;
      if(z<.13)break;
      const depth=.154+.029*Math.sin(13*i+corner.x+corner.y);
      const ring=(out:number,r:number)=>Array.from({length:10},(_,k)=>{
        const angle=k*Math.PI/5;
        return f.p(s+Math.cos(angle)*r,z+Math.sin(angle)*r,out);
      });
      const root=ring(-.035,.126),tip=ring(depth,.119),heart=ring(depth+.008,.096);
      const back=f.p(s,z,-1);
      for(let j=0;j<10;j++){
        const k=(j+1)%10;
        mesh.gable([root[j],root[k],tip[k],tip[j]],oak,f.p(s,z,0));
        mesh.gable([tip[j],tip[k],heart[k],heart[j]],material('log-rind','65432c'),back);
      }
      mesh.gable(heart,material('log-end','bb895c'),back);
    }
  }
}

/** Close-up props on the measured workshop facade, in ground-relative metres. */
export function ultraDetails(d: Design, plan: InteriorPlan, lift?: (wall: Wall) => number): RoofBuilder {
  const mesh = new RoofBuilder();
  const ground = d.basements ?? plan.ground ?? 0;
  const culture = d.culture === 'maghreb' ? 'medina' : d.culture;
  const style = habitat(culture, d.lot?.wealth ?? 0.5);
  const modern = style.indoorSanitation;
  const fittings=facadeProgramme(d);
  const family = familyOf(d.role);
  const inn = family === 'inn' || family === 'tavern';
  const fort = family === 'fort' || family === 'gate';
  const neglected = d.condition === 'neglected' || d.condition === 'ruin';
  const weathered = d.condition === 'weathered' || neglected;
  const reliefs: (() => void)[] = [];
  const reliefWall = traditionOf(culture === 'medieval-england' ? 'european-organic' : culture).wall;
  let lit = 0, signed = false, planted = 0, vines = 0, courses = 0;
  let base = 0;

  for (let i = ground; i < d.levels.length && mesh.faces.length < 1_100; i++) {
    const level = d.levels[i], storey = plan.storeys[i];
    if (!storey) break;
    const masonry = fort || family === 'temple' || family === 'church' || family === 'monastery' || ['ashlar', 'stone', 'brick', 'plaster', 'concrete'].includes(level.wallMaterial ?? '') || style.court;
    const frontage = (wall: Wall) => wall.openings.some(o => o.door?.front) ? 2 : wall.openings.some(o => o.door) ? 1 : 0;
    const outside = wallsOf(storey).filter(wall => wall.outer && !wall.loose);
    const approaches = outside.flatMap(approach);
    const walls = outside.filter(wall => wall.length > 1.15);
    walls.sort((a, b) => frontage(b) - frontage(a) || b.length - a.length);
    for (const wall of walls) {
      if (mesh.faces.length >= 1_100) break;
      const f = facade(mesh, wall, base + (lift?.(wall) ?? 0), level.parts, approaches);
      // Preserve the original seed namespace for existing buildings.
      const rng = new Rng(`${d.massingSeed ?? d.seed}/aaa/${i - ground}/${wall.a.x.toFixed(2)}/${wall.a.y.toFixed(2)}/${wall.length.toFixed(2)}`);
      if (houseWallStyle(culture,level.wallMaterial ?? reliefWall)==='logs' && wall.length>1.8)
        logEnds(mesh,f,wall,level.height,level.parts);
      const clear = clearIntervals(wall);
      const available = (s: number, w: number, depth: number) =>
        clear.some(([lo, hi]) => s - w / 2 >= lo && s + w / 2 <= hi) && f.supported(s - w / 2, s + w / 2, depth);
      const reserved: Interval[] = [];
      const spare = (s: number, w: number) => !reserved.some(([lo, hi]) => s + w / 2 > lo - 0.12 && s - w / 2 < hi + 0.12);
      const occupy = (s: number, w: number) => reserved.push([s - w / 2, s + w / 2]);

      if (i === ground && !neglected && level.height > 2.05) {
        for (const { from, to, door } of wall.openings) {
          if (!door || (!door.front && !fort)) continue;
          const sides = [to + 0.85, from - 0.85];
          for (const s of sides) {
            if (lit >= fittings.count || !available(s, 0.36, 0.56) || !spare(s, 0.36)) continue;
            lantern(mesh, f, s, Math.min(2.15, level.height - 0.42), fittings.light);
            occupy(s, 0.36);
            lit++;
            if (fittings.count<2) break;
          }
          if (door.front && fittings.signs && !signed) {
            const s = [from - 0.88, to + 0.88, from - 1.54, to + 1.54].find(x => spare(x, 0.61) && available(x, 0.61, 0.14));
            if (s !== undefined) {
              plaque(f, s, Math.min(1.86, level.height - 0.43), inn && !fittings.ceramic, fittings.ceramic, modern);
              occupy(s, 0.61);
              signed = true;
            }
          }
        }
      }

      if (i === ground && fittings.trim && masonry && courses < 24 && level.height > 1.8) {
        for (const [lo, hi] of clear) {
          const width = hi - lo;
          if (width < 0.8 || !f.supported(lo, hi, 0.12)) continue;
          const s = (lo + hi) / 2;
          f.box(s, width, 0.013, 0.08, 0.04, modern ? 0.18 : 0.25, modern ? material('precast-plinth', '92948a') : stone);
          if (!modern) f.box(s, width, 0.035, 0.13, 0.28, 0.065, material('drip-course', 'bca98e'));
          if (++courses >= 24) break;
        }
      }

      if (fittings.plants && planted < 7 && wall.openings.some(o => o.window) && level.height > 2.15) {
        // Keep the entire planting beside the bay. Even low or full-height
        // glazing remains free, and the window can still open outwards.
        const w = modern ? 0.95 : 0.82;
        const s = wall.openings.flatMap(o => o.window ? [o.to + 0.56 + w / 2, o.from - 0.56 - w / 2] : []).find(x => spare(x, w) && available(x, w + 0.04, 0.41));
        if (s !== undefined) {
          planter(f, s, w, 0.53, rng, modern, style.dry);
          occupy(s, w);
          planted++;
        }
      }

      if (i === ground && weathered && fittings.ivy && !style.dry && !modern && vines < (neglected ? 3 : 1)) {
        const s = clear.map(([lo, hi]) => lo + Math.min((hi - lo) / 2, 0.76)).find(x => spare(x, 1.24) && available(x, 1.24, 0.2));
        if (s !== undefined && level.height >= 1.8) {
          ivy(f, s, Math.min(level.height - 0.25, rng.range(1.15, neglected ? 3.2 : 2.15)), rng);
          occupy(s, 1.24);
          vines++;
        }
      }

      if (fittings.joists && !masonry && !style.dry && i > ground && courses < 24 && level.height > 1.8 && wall.length > 2.5) {
        // Exposed joist ends are grouped along the floor line on timber work.
        for (const [lo, hi] of clear) {
          const width = hi - lo;
          if (width < 1.12 || !f.supported(lo, hi, 0.18)) continue;
          const count = Math.min(7, Math.floor(width / 0.6));
          for (let k = 0; k < count; k++) {
            const s = lo + ((k + 0.5) * width) / count;
            f.box(s, 0.18, 0.055, 0.161, 0.08, 0.19, oak);
            f.box(s, 0.034, 0.139, 0.02, 0.15, 0.036, material('oak-peg', '52432e'));
          }
          if (++courses >= 24) break;
        }
      }

      if (fittings.trim && d.condition !== 'ruin' && wall.length >= 2 && level.height >= 2.15 && reliefs.length < 12) {
        const wallFinish = level.wallMaterial ?? reliefWall;
        const kind: ReliefKind = /glass|steel/.test(wallFinish) ? 'metal'
          : /wood|timber|bamboo/.test(wallFinish) ? 'wood'
            : wallFinish === 'brick' ? 'brick'
              : /stone|ashlar|coral/.test(wallFinish) ? 'stone' : modern ? 'metal' : 'render';
        // Once the lowest dentil clears the lanterns and lintels the
        // course runs over the whole bay, including above the entrance.
        const span: Interval | undefined = level.height >= 2.95 && f.supported(0.14, wall.length-0.14, 0.16, true)
          ? [0.14, wall.length-0.14]
          : clear.filter(([lo, hi]) => hi - lo >= Math.max(1.32,wall.length*.6) &&
              spare((lo + hi) / 2, hi - lo) && f.supported(lo, hi, 0.16))
            .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
        if (span) reliefs.push(() => wallRelief(mesh, f, span, level.height, kind, !neglected && (kind === 'wood' || style.wealth >= 0.58)));
      }
    }
    base += level.height;
  }
  for (const draw of reliefs) {
    if (mesh.faces.length >= 1_500) break;
    draw();
  }
  return mesh;
}
