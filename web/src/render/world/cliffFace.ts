import type { RoofMode } from '../roofMode';
import { smoothstep } from '../util';

/** Only the near-horizontal sight lines of a low orbit, walk or flight.
 * Independent of the tree switch, including on treeless terrain. */
export function cliffStrength(detail: RoofMode, pitch: number, physical: boolean): number {
  return physical && detail === 'crafted' ? smoothstep(0.98, 1.34, pitch) : 0;
}

export const hasCliffProgram = (detail: RoofMode): boolean => detail === 'v2' || detail === 'crafted';

export function cliffMass(detail: RoofMode, pitch: number, physical: boolean): number {
  return physical && hasCliffProgram(detail) ? smoothstep(0.56, 1.12, pitch) * (detail === 'crafted' ? 1 : 0.73) : 0;
}

/** Match the direction and aridity threshold of landSite.glsl. Higher bedding
 * in dry sedimentary terrain, broken spurs in wet and frost-shattered rock.
 * The tile still supplies the actual colour, local lithology and snow. */
export function cliffGeology(seed: number, temperature: number, rainfall: number): readonly [number, number, number, number] {
  const angle = ((seed & 1023) * Math.PI) / 512;
  const dry = 1 - smoothstep(0.35, 1, rainfall / Math.max(120, 20 * temperature + 280));
  const frost = 1 - smoothstep(-8, 8, temperature);
  return [Math.cos(angle), Math.sin(angle), (0.22 + 0.78 * dry) * (1 - 0.72 * frost), (Math.imul(seed, 0x9e3779b1) >>> 0) / 4294967296];
}

/** Three-dimensional simplex field. Avoid planar seams on vertical walls and
 * the rectangular contours of the old two perpendicular noise charts. */
export const ROCK_FIELD = `
uniform vec4 uRock;
float corner(vec3 i,vec3 p){
  vec3 q=fract(i*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  float a=max(.59-dot(p,p),0.);a*=a;
  return a*a*dot(fract((q.xxy+q.yzz)*q.zyx)-.5,p);
}
float crag(vec3 p){
  vec3 i=floor(p+dot(p,vec3(1./3.))),x=p-i+dot(i,vec3(1./6.));
  vec3 g=step(x.yzx,x),a=min(g,1.-g.zxy),b=max(g,1.-g.zxy);
  return 60.*(corner(i,x)+corner(i+a,x-a+1./6.)+corner(i+b,x-b+1./3.)+corner(i+1.,x-.5));
}
vec3 strike(vec3 p){
  vec2 q=mat2(uRock.x,-uRock.y,uRock.y,uRock.x)*p.xy;
  return vec3(q,p.z+.09*q.x)+uRock.w*357.;
}
// Depth of broad gullies, tilted ledges, and local bedding strength.
// Same uncut world point and scale at every mesh resolution.
vec3 massField(vec3 p){
  float m=crag(p*.0038);
  float k=smoothstep(.03,1.,.04+.76*uRock.z+.89*m);
  float a=crag(p*vec3(.008,.015,.0021)+.26*m);
  float b=crag(p.yzx*vec3(.0026,.013,.002)+.37*m);
  // Let one structure dominate locally. Equally strong cross cuts read as masonry.
  float r=smoothstep(.22,.71,k);
  return vec3((1.-smoothstep(.012,.43,abs(a+.14*b)))*(1.-.86*r),smoothstep(-.27,.28,b+.19*a)*(.18+.82*r),k);
}
`;

export const CLIFF_VERTEX =
  ROCK_FIELD +
  `
uniform float uMass;
float wallCut(vec3 at,float d){
  vec3 p=strike(at),v=massField(p);
  float pocket=crag(p*vec3(.086,.091,.042));
  return uMass*(mix(13.,6.,v.z)*v.x+mix(2.,10.,v.z)*v.y)+uCliff*(2.3+2.7*pocket)*(1.-smoothstep(180.,590.,d));
}
`;

export const CLIFF_FRAGMENT =
  ROCK_FIELD +
  `
vec3 cliffRock(vec3 albedo,vec3 at,vec3 n,float px,vec3 dx,vec3 dy){
  vec3 p=strike(at),v=massField(p);
  // Exposed warm bands and the cooler local rock keep different responses.
  float k=clamp(smoothstep(.06,.94,v.z)+.28*(albedo.r-albedo.b),0.,1.);
  float rib=crag(p*vec3(.029,.046,.006)+.09*v.x);
  float ledge=crag(p.zxy*vec3(.042,.006,.003)+.13*rib);
  float h=mix(6.,3.,k)*v.x+mix(1.,4.,k)*v.y+mix(2.8*rib,2.*ledge,k);
  float cavity=mix(.35,.19,k)*v.x+mix(.06,.27,k)*v.y;
  float fleck=mix(.25*rib,.27*ledge,k);
  if(px<4.){
    float a=crag(p*vec3(.163,.19,.034)+.42*rib);
    float b=crag(p.yzx*vec3(.034,.32,.068)+.15*a);
    float keep=1.-smoothstep(.29,2.9,px);
    float fault=abs(mix(rib,ledge,k)+.09*a+.018*b);
    float split=(1.-smoothstep(.006,.069,fault))*smoothstep(-.4,.15,ledge);
    h+=keep*(.41*a+.17*b+.11*split);
    cavity+=keep*.28*split;
    fleck+=keep*(mix(.27,.08,k)*a+mix(.06,.26,k)*b);
    if(px<.52){
      float g=crag(p*1.7+.14*b);
      float t=1.-smoothstep(.07,.52,px);
      h+=.048*g*t;
      fleck+=.16*g*t;
      if(uCliff>0.&&px<.21){
        float grit=crag(p*8.+.22*g);
        float micro=crag(p.zxy*37.+.32*grit)*(1.-smoothstep(.009,.049,px));
        float vein=abs(b+.12*g+.05*grit);
        float f=uCliff*(1.-smoothstep(.033,.21,px));
        h+=f*(.008*grit+.0015*micro);
        fleck+=f*(.24*grit+.19*micro);
        cavity+=.39*f*(1.-smoothstep(.004,.044,vein))*smoothstep(-.1,.29,a);
      }
    }
  }
  vec3 s=cross(dy,n),t=cross(n,dx);
  vec3 grad=(s*dFdx(h)+t*dFdy(h))/min(-1.e-10,dot(dx,s));
  vec3 sun=normalize(uMaterialSun.xyz);
  float diffuse=clamp(dot(normalize(n+grad)-n,sun),-.68,.64);
  vec3 mineral=mix(vec3(.94,.98,1.04),vec3(1.09,1.02,.92),clamp(k+.52*ledge,0.,1.));
  return albedo*mineral*clamp(1.15+fleck-cavity+.65*diffuse,.31,1.73);
}
`;
