/**
 * Billboard trees for the tilted view (treesLayer.ts, PaintedTreePlacement instances) of the Painted map and the Parchment: one
 * quad per tree facing the camera, showing the specimen whose top view the 2D ground lays at the same root (one id selects every
 * view, vegetationAtlas.ts masks), coloured by the same GLSL as the 2D crowns (vegetationShade.ts), at the family's real size.
 *
 * The view follows the elevation of the eye over each tree, as an impostor does: the side view near the horizon, the 45° view
 * between, the top view from above, crossfaded over 15°–35° and 50°–70°. An upright sprite seen from 25° above is never shown.
 * Each view is exact on a plane facing the eye; the quad is moved towards the eye along its rays (same image) by what keeps the
 * part drawn below the root out of the ground. The season is a draw uniform: the instances hold what the season cannot change
 * (paintedTrees3d.ts packTree), so a new date recolours without a rebuild.
 */
import { VEGETATION_MASK_ANCHORS, VEGETATION_MASK_LEVELS } from '../ground/modules/vegetationAtlas';
import { VEGETATION_SHADE_GLSL } from '../ground/modules/vegetationShade';

import { TREE_FADE_FS, TREE_FADE_VS } from './treesFade';

const CELL = VEGETATION_MASK_LEVELS[0].cell;
/** The share of the cell above and below the root, per view (top, mid, side). */
const above = VEGETATION_MASK_ANCHORS.map(([, y]) => (y / CELL).toFixed(4)),
  below = VEGETATION_MASK_ANCHORS.map(([, y]) => (1 - y / CELL).toFixed(4));

export const PAINTED_TREE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 treeBase;  // x, y (block-local m), ground (m), crown radius (m)
layout(location=1) in vec4 treeShape; // mask cell side (m), specimen id + 1 (negative mirrored), turn (share of a turn), jitter
layout(location=2) in vec4 treeColor; // family tint rgb, packed season-free bits (paintedTrees3d.ts packTree)
uniform mat4 uProjection;
uniform vec4 uBlock;
uniform vec2 uRelief;
uniform vec3 uFacing;
uniform vec3 eye;
uniform float fogDistance;
uniform float uFocal;     // device pixels per metre at 1 m
uniform vec3 uCrownTints[4]; // Painted map: the look's crown pigments; Parchment: [0] fill, [1] ink
uniform vec3 uLeafMean;
uniform vec3 uWood;
uniform vec4 uSeason;     // foliage, larch, autumn, spring
uniform vec3 uFall[3];    // autumn hues
uniform vec3 uSpring;
uniform float uSnow[16];  // crown snow by ground height, 0 .. uSnowTop m
uniform float uSnowTop;
uniform int uPaper;
out vec2 vUvA;
out vec2 vUvB;
out float vFog;
flat out ivec4 vView; // view A, view B, specimen id, mask level
flat out float vBlend;
flat out vec3 vLeaf;
flat out float vSnow;
flat out float vRetained;
${TREE_FADE_VS}
const float ABOVE[3]=float[3](${above.join(',')});
const float BELOW[3]=float[3](${below.join(',')});
${VEGETATION_SHADE_GLSL}
// Cell uv of a view at the quad point q (in cell sides, right and up from the root's image): the side and mid views as drawn;
// the top view lies on the ground under the eye, so it is unrolled from the screen back to the map (q.y over sin(elevation))
// and turned like the 2D crown.
vec2 viewUv(int view, vec2 q, float mirror, vec2 turn, vec2 right, vec2 ahead, float rise){
  if(view==0){
    vec2 o=q.x*right+q.y/rise*ahead;
    vec2 t=vec2(o.x*turn.x+o.y*turn.y,o.y*turn.x-o.x*turn.y);
    return .5+(mirror<0.?t.yx:t);
  }
  return vec2(mirror<0.?.5-q.x:.5+q.x,ABOVE[view]-q.y);
}
void main(){
  int v=gl_VertexID;
  vec2 corner=vec2(v==1||v==4||v==5?1.:0.,v==2||v==3||v==5?1.:0.);
  float side=treeShape.x;
  vec3 root=vec3(uBlock.xy+treeBase.xy,treeBase.z*uRelief.x+uBlock.z);
  vTreeAlpha=treeAlpha(root,side,treeShape.w);
  if(vTreeAlpha<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  vec3 toEye=eye-root;
  float dist=max(length(toEye),1e-3);
  float rise=clamp(toEye.z/dist,.02,1.);
  float elevation=degrees(asin(rise));
  // The two views bracketing the elevation and the share of the second.
  int a=elevation<35.?2:1,b=elevation<35.?1:0;
  float blend=elevation<35.?smoothstep(15.,35.,elevation):smoothstep(50.,70.,elevation);
  if(blend<=0.)b=a;
  if(blend>=1.)a=b;
  // The quad faces the eye: the camera's right, and the world's up tilted back square to the ray (no cross product: the map's
  // axes are left-handed on screen).
  vec3 ray=-toEye/dist;
  vec3 right=vec3(normalize(uFacing.xy+vec2(1e-6,0.)),0.);
  vec3 up=normalize(vec3(0.,0.,1.)-ray*ray.z);
  float topLift=.5*rise;
  float low=max(a==0?topLift:BELOW[a],b==0?topLift:BELOW[b]),high=max(a==0?topLift:ABOVE[a],b==0?topLift:ABOVE[b]);
  vec2 q=vec2(corner.x-.5,mix(-low,high,corner.y));
  vec3 pos=root+(right*q.x+up*q.y*vec3(1.,1.,uRelief.y))*side;
  // Towards the eye along its rays: the image stays, the part drawn under the root's image clears the ground (b cos e = d sin e).
  // The side view has nothing under its root but the gutter.
  float under=max(a==0?topLift:a==1?BELOW[1]:0.,b==0?topLift:b==1?BELOW[1]:0.);
  float pull=min(side*(under*sqrt(max(1.-rise*rise,0.))/rise+.04),.7*side);
  pos=eye+(pos-eye)*(1.-pull/dist);
  gl_Position=uProjection*vec4(pos,1.);
  float id=abs(treeShape.y)-1.;
  float turnAngle=treeShape.z*6.2831853;
  // Away from the eye on the ground: what the top of the screen shows of the map.
  vec2 turn=vec2(cos(turnAngle),sin(turnAngle)),ahead=normalize(ray.xy+vec2(1e-6,0.));
  vUvA=viewUv(a,q,treeShape.y,turn,right.xy,ahead,rise);
  vUvB=viewUv(b,q,treeShape.y,turn,right.xy,ahead,rise);
  vView=ivec4(a,b,int(id+.5),vegLevel(side*uFocal/dist));
  vBlend=b==a?0.:blend;
  int bits=int(treeColor.w+.5),pigment=bits&3,high8=(bits>>11)&255,hue=(bits>>19)&3;
  bool sheds=(bits&4)!=0;
  float draw=float((bits>>3)&255)/256.;
  // The season's broadleaf foliage and the brush hash's draw, as the 2D crown (paintedTrees.glsl): bare in 2D, bare here.
  vRetained=vegRetained(sheds,draw,uSeason.x);
  if(uPaper==1){
    // paperMark: the fill toned towards the ink by the mark's tone, then its season.
    vec3 fill=mix(uCrownTints[0],uCrownTints[1],.06+.32*float(high8)/256.);
    vLeaf=vegLeaf(fill,vec3(1.),vec3(1.),sheds,uFall[min(hue,2)],uSpring,uSeason.z,uSeason.w);
  }else vLeaf=vegLeaf(treeColor.rgb,uCrownTints[pigment],uLeafMean,sheds,uFall[min(hue,2)],uSpring,uSeason.z,uSeason.w);
  float h=clamp(treeBase.z/uSnowTop,0.,1.)*15.;
  int k=int(h);
  vSnow=mix(uSnow[k],uSnow[min(k+1,15)],h-float(k));
  vec3 d=(pos-eye)/fogDistance;
  vFog=min(.62,1.-exp(-dot(d,d)*.11));
}`;

export const PAINTED_TREE_FS = `#version 300 es
precision highp float;
in vec2 vUvA;
in vec2 vUvB;
in float vFog;
flat in ivec4 vView;
flat in float vBlend;
flat in vec3 vLeaf;
flat in float vSnow;
flat in float vRetained;
uniform highp sampler2D uMasks; // vegetationAtlas.ts loadVegetationMasks, nearest, no GPU mips
uniform vec3 uWood;
uniform vec3 uInk;
uniform vec3 uSnowColor;
uniform int uNight;
${TREE_FADE_FS}
out vec4 color;
${VEGETATION_SHADE_GLSL}
vec4 view(int which,vec2 uv){
  vec4 m,d;
  if(!vegMasks(uMasks,vView.w,vView.z,which,uv,m,d))return vec4(0.);
  return vegShade(m,d,vLeaf,uWood,uInk,vRetained,vSnow,uSnowColor);
}
void main(){
  fadeTree();
  vec4 c=view(vView.x,vUvA);
  if(vBlend>0.)c=mix(c,view(vView.y,vUvB),vBlend);
  // Partial coverage (crown edges, a bare crown's twigs) as a hashed stipple, not a hard cut at one half.
  if(c.a<.3+.4*fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))))discard;
  vec3 rgb=c.rgb/c.a;
  if(uNight==1)rgb*=vec3(.149,.196,.31);
  color=vec4(mix(rgb,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),vFog),1.);
}`;
