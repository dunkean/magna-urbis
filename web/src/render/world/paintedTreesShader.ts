/**
 * Painted map tree sprites for the tilted view (treesLayer.ts, PaintedTreePlacement instances): one upright, camera-facing quad
 * per woods stamp, drawn from the painted tree atlas with the ground crowns' shading and ink (paintedCommon.glsl paintAtlas,
 * paintLay; Painter::crown at f1f0bcaf). The quad stands on the stamp's root; its image is the brush the ground lays there.
 */
import { PAINTED_BRUSH_SCALE } from './paintedTrees3d';

export const PAINTED_TREE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 treeBase;  // x, y (block-local m), ground (m), crown radius (m)
layout(location=1) in vec4 treeShape; // sprite height (m), brush (index + 1, negative mirrored), turn (rad), jitter
layout(location=2) in vec4 treeColor; // brush tint rgb, pigment index + half leaf fraction
uniform mat4 uProjection;
uniform vec4 uBlock;
uniform vec2 uRelief;
uniform vec3 uFacing;
uniform vec3 eye;
uniform float fogDistance;
uniform vec3 uCrownTints[4];
uniform vec3 uWood;
out vec2 vLocal;
out float vFog;
flat out vec4 vBrush; // index, cos, sin, mirrored
flat out vec3 vLeaf;
void main(){
  // Triangle strip corners (-1,-1), (1,-1), (-1,1), (1,1).
  vec2 corner=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.;
  float halfSize=.5*treeShape.x;
  vec2 right=normalize(uFacing.xy+vec2(1e-6,0.));
  vec3 base=vec3(uBlock.xy+treeBase.xy,treeBase.z*uRelief.x+uBlock.z);
  vec3 pos=base+vec3(right*corner.x*halfSize,(corner.y+1.)*halfSize*uRelief.y);
  gl_Position=uProjection*vec4(pos,1.);
  // Brush-local crown radii: the quad spans the brush's whole cell (uv 0..1 at +-0.5 / scale); image rows run down.
  vLocal=vec2(corner.x,-corner.y)*(.5/${PAINTED_BRUSH_SCALE});
  float brush=treeShape.y;
  vBrush=vec4(abs(brush)-1.,cos(treeShape.z),sin(treeShape.z),brush<0.?1.:0.);
  vLeaf=mix(treeColor.rgb*uCrownTints[int(treeColor.w)],uWood,(1.-2.*fract(treeColor.w))*.32);
  vec3 d=(pos-eye)/fogDistance;
  vFog=min(.62,1.-exp(-dot(d,d)*.11));
}`;

export const PAINTED_TREE_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in float vFog;
flat in vec4 vBrush;
flat in vec3 vLeaf;
uniform highp sampler2D uAtlas;
uniform vec3 uInk;   // the palette's crown ink at half (the brushes were drawn in black)
uniform int uNight;
out vec4 color;
// paintedCommon.glsl paintAtlas: (shade, ink, 0, coverage), bilinear within the brush cell of one atlas level.
vec4 atlasTexel(int level,vec2 uv){
  int cell=4<<level,index=int(vBrush.x+.5);
  ivec2 origin=ivec2(index%16*cell,index/16*cell+40*((1<<level)-1));
  vec2 g=uv*float(cell)-.5,g0=floor(g),t=g-g0;
  ivec2 a=origin+clamp(ivec2(g0),0,cell-1),b=origin+clamp(ivec2(g0)+1,0,cell-1);
  vec4 p=texelFetch(uAtlas,a,0),q=texelFetch(uAtlas,ivec2(b.x,a.y),0),r=texelFetch(uAtlas,ivec2(a.x,b.y),0),s=texelFetch(uAtlas,b,0);
  vec4 top=p+(q-p)*t.x,bottom=r+(s-r)*t.x;
  return top+(bottom-top)*t.y;
}
void main(){
  vec2 turned=vec2(vLocal.x*vBrush.y+vLocal.y*vBrush.z,vLocal.y*vBrush.y-vLocal.x*vBrush.z);
  vec2 uv=.5+(vBrush.w>.5?turned.yx:turned)*${PAINTED_BRUSH_SCALE};
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))discard;
  // The atlas level whose texels match the screen pixels (Atlas::level picks it from the crown's pixel size).
  vec2 rate=max(abs(dFdx(uv)),abs(dFdy(uv)));
  int level=clamp(int(floor(log2(1./max(max(rate.x,rate.y),1e-4)/4.)+.5)),0,4);
  vec4 t=atlasTexel(level,uv);
  if(t.w<.4)discard;
  // Painter::crown over the crown itself: the tinted shade, then the ink by its share of the coverage.
  vec3 c=mix(vLeaf*t.x,uInk,min(1.3*t.y,t.w)/t.w)*.94;
  if(uNight==1)c*=vec3(.149,.196,.31);
  color=vec4(mix(c,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),vFog),1.);
}`;
