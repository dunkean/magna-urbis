import type { RoofMode } from '../roofMode';
import { smoothstep } from '../util';

/** Only the near-horizontal sight lines of a low orbit, walk or flight.
 * Independent of the tree switch, including on treeless terrain. */
export function cliffStrength(detail: RoofMode, pitch: number, physical: boolean): number {
  return physical && detail === 'crafted' ? smoothstep(0.98, 1.34, pitch) : 0;
}

/** Cut into the continuous height mesh, never out toward the walker. Use the
 * unmoved world position so shared vertices have identical offsets at all LODs.
 * Broad fluting survives the distant mesh. Recessed beds resolve up close. */
export const CLIFF_VERTEX = `
float wallCut(vec3 p,float d) {
  vec2 q=mat2(.8,.6,-.6,.8)*p.xy;
  float fold=stoneNoise(q*.035);
  float z=p.z+.073*q.x+.048*q.y+3.1*fold;
  float trunk=stoneNoise(q*.053+vec2(z*.003,-z*.004));
  float rib=abs(stoneNoise(q*.17+vec2(z*.014,.46*fold))-.52);
  float fluting=1.-smoothstep(.01,.18,rib);
  float bed=stoneNoise(vec2(z*.105,fold*3.1));
  float pocket=stoneNoise(q*.34+vec2(z*.053,-z*.019));
  float channel=stoneNoise(q*.017+vec2(z*.0017,.46*fold));
  float cut=1.-smoothstep(.01,.22,abs(channel-.5));
  float mass=5.*cut*cut+2.*fold+2.*stoneNoise(vec2(z*.031,fold*2.7));
  return mass+3.1*trunk*trunk+(1.75*fluting+1.14*bed)*(1.-smoothstep(200.,590.,d))+.48*pocket*(1.-smoothstep(80.,225.,d));
}
`;

/** Two intersecting joint sets and uneven, tilted strata cut through the
 * same mass. Evaluate in metres, not in the top-down drape's UVs. */
export const CLIFF_FRAGMENT = `
vec3 cliffRock(vec3 albedo,vec3 p,vec3 normal,float pixel,vec3 dx,vec3 dy){
  vec2 q=mat2(.8,.6,-.6,.8)*p.xy;
  float fold=stoneNoise(q*.035);
  float z=p.z+.073*q.x+.048*q.y+3.1*fold;
  vec2 chart=vec2(dot(q,vec2(.71,.71))+.09*z,z);
  vec2 cut=vec2(q.x-.6*q.y-.09*z,z);
  float major=stoneNoise(chart*vec2(.083,.022)+fold);
  float erosion=stoneNoise(cut*vec2(.21,.045)+major);
  float warp=stoneNoise(chart*.21+erosion)+.52*stoneNoise(cut*.63);
  float grit=stoneNoise(cut*2.1+warp)-.5;
  float micro=0.;
  if(pixel<.19){
    micro=(stoneNoise(9.*chart+3.*grit)-.5)*(1.-smoothstep(.038,.19,pixel));
    if(pixel<.05)micro+=(stoneNoise(53.*vec2(q.y+.7*q.x,z)+warp)-.5)*(1.-smoothstep(.007,.05,pixel));
  }
  float weather=warp+.21*grit+.08*micro;
  float horizon=z*.121+1.05*stoneNoise(vec2(z*.039,fold))+.085*weather+.31*major;
  float f=fract(horizon);
  float split=min(f,1.-f);
  float edge=(1.-smoothstep(.002,.035+.13*pixel,split))*smoothstep(.18,.62,erosion);
  float stratum=floor(horizon);
  float hue=mix(stoneHash(vec2(stratum,3.)),major,.53);
  float bed=stoneNoise(vec2(z*.105,fold*3.1));
  float lamina=stoneNoise(vec2(z*1.35+.68*weather,warp*.64))-.5;
  // Joints run for several beds before weathering breaks them up.
  float fault=stoneNoise(vec2(q.y+.57*q.x+.035*z,z*.092)*.145+vec2(.22*major,.43*fold));
  float joint=abs(fault-.49+.046*weather+.032*grit);
  float broken=smoothstep(.22,.69,major+.22*grit);
  float crevice=(1.-smoothstep(.001,.012+pixel*.04,joint))*broken;
  float recess=(1.-smoothstep(.0,.078,joint))*broken;
  float fine=1.-smoothstep(.06,.48,pixel);
  float chips=.23*grit+.16*micro;
  float height=1.27*erosion+.39*warp+.44*bed-.28*recess-.13*edge-.039*crevice+fine*(.048*lamina+.061*chips);
  vec3 s=cross(dy,normal),t=cross(normal,dx);
  float det=dot(dx,s);
  vec3 grad=(s*dFdx(height)+t*dFdy(height))/(abs(det)<1.e-10?1.e-10:det);
  vec3 sun=normalize(uMaterialSun.xyz);
  float diffuse=clamp(dot(normalize(normal-grad),sun)-dot(normal,sun),-.46,.55);
  float lit=.94+.30*(bed-.5)+.19*(warp-.74)+.18*(hue-.5)+.65*diffuse+.39*(erosion-.5);
  float shade=.15*edge+.27*crevice+.26*recess;
  vec3 mineral=mix(vec3(.91,.94,.98),vec3(1.09,1.01,.93),hue);
  float grain=fine*(.32*lamina+chips);
  return albedo*mineral*max(.13,lit+grain-shade*(1.-smoothstep(.24,1.1,pixel)));
}
`;
