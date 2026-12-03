/**
 * Billboard trees for the tilted view (treesLayer.ts, PaintedTreePlacement instances) of the Painted map and the Parchment: one
 * upright, camera-facing quad per tree showing the side view of the specimen whose plan the 2D ground lays at the same root
 * (vegetationAtlas.ts: one id selects both). The season is a draw uniform: the instances hold what the season cannot change
 * (paintedTrees3d.ts packTree), so a new date recolours without a rebuild.
 */
import { VEGETATION_BILLBOARD_BASE, VEGETATION_BILLBOARD_CELL, VEGETATION_BILLBOARD_COLUMNS, VEGETATION_BILLBOARD_ROWS } from '../ground/modules/vegetationAtlas';

export const PAINTED_TREE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 treeBase;  // x, y (block-local m), ground (m), crown radius (m)
layout(location=1) in vec4 treeShape; // billboard cell side (m), billboard id + 1 (negative mirrored), bare id + turn share, jitter
layout(location=2) in vec4 treeColor; // brush tint rgb, packed season-free bits (paintedTrees3d.ts packTree)
uniform mat4 uProjection;
uniform vec4 uBlock;
uniform vec2 uRelief;
uniform vec3 uFacing;
uniform vec3 eye;
uniform float fogDistance;
uniform vec3 uCrownTints[4];
uniform vec3 uWood;
uniform vec3 uBareTint;
uniform vec4 uSeason;     // leaf, larch, autumn, spring
uniform vec3 uFall[3];    // parchment autumn hues
uniform vec3 uSpring;
uniform float uSnow[16];  // crown snow by ground height, 0 .. uSnowTop m
uniform float uSnowTop;
uniform int uPaper;
uniform vec3 uLeafMean; // the look's mean pigment: the art is tinted by each tree's colour over its family's
out vec2 vUv;
out float vFog;
flat out vec3 vLeaf;
flat out float vSnow;
flat out float vCell;
const float BASE=${(VEGETATION_BILLBOARD_CELL - VEGETATION_BILLBOARD_BASE) / VEGETATION_BILLBOARD_CELL};
void main(){
  int v=gl_VertexID;
  // Two triangles over the corners (0,0), (1,0), (0,1), (1,1) of the cell, its base row on the root.
  vec2 corner=vec2(v==1||v==4||v==5?1.:0.,v==2||v==3||v==5?1.:0.);
  float size=treeShape.x;
  vec2 right=normalize(uFacing.xy+vec2(1e-6,0.));
  vec3 base=vec3(uBlock.xy+treeBase.xy,treeBase.z*uRelief.x+uBlock.z);
  vec3 pos=base+vec3(right*(corner.x-.5)*size,(corner.y-BASE)*size*uRelief.y);
  gl_Position=uProjection*vec4(pos,1.);
  int bits=int(treeColor.w+.5),pigment=bits&3,high=(bits>>11)&255;
  bool candidate=(bits&4)!=0;
  float frac=float((bits>>3)&255)/256.;
  // stand.glsl forestEnvironment's foliage, then the leaf fall of the brush pick: a deciduous tree gives way to its bare form.
  float foliage=uPaper==1?uSeason.x:mix(uSeason.x,1.,float(high)/255.*(1.-uSeason.y));
  bool bare=candidate&&frac>=foliage;
  float id=bare?floor(treeShape.z):abs(treeShape.y)-1.;
  vCell=id;
  // Image rows run down; a mirrored brush mirrors its side view.
  vUv=vec2(treeShape.y<0.?1.-corner.x:corner.x,1.-corner.y);
  vec3 leaf;
  if(uPaper==1){
    // paperMark: the tone's fill, the autumn hue and the spring green on the leafy deciduous marks.
    leaf=uCrownTints[pigment];
    if(high>0&&!bare)leaf=mix(mix(leaf,uFall[min(high,3)-1],.6*uSeason.z),uSpring,.32*uSeason.w);
  }else leaf=mix((bare?uBareTint:treeColor.rgb)*uCrownTints[pigment],uWood,(1.-foliage)*.32);
  vec3 tint=uPaper==1?vec3(1.):bare?uBareTint:treeColor.rgb;
  vLeaf=leaf/max(tint*uLeafMean,vec3(.02));
  float h=clamp(treeBase.z/uSnowTop,0.,1.)*15.;
  int k=int(h);
  vSnow=mix(uSnow[k],uSnow[min(k+1,15)],h-float(k));
  vec3 d=(pos-eye)/fogDistance;
  vFog=min(.62,1.-exp(-dot(d,d)*.11));
}`;

export const PAINTED_TREE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in float vFog;
flat in vec3 vLeaf; // the tree's colour over its family's own
flat in float vSnow;
flat in float vCell;
uniform highp sampler2D uBillboards; // premultiplied RGBA, mipmapped
uniform vec3 uSnowColor;
uniform int uNight;
uniform float uAppear;   // the block's fade-in, 0 .. 1
out vec4 color;
const vec2 GRID=vec2(${VEGETATION_BILLBOARD_COLUMNS}.,${VEGETATION_BILLBOARD_ROWS}.);
const float CELL=${VEGETATION_BILLBOARD_CELL}.;
// 4 x 4 ordered dither in (0, 1): the fade-in trades pixels, never blends them.
float dither(){
  ivec2 p=ivec2(gl_FragCoord.xy)&3;
  const float B[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (B[(p.y<<2)|p.x]+.5)/16.;
}
void main(){
  if(uAppear<1.&&dither()>=uAppear)discard;
  int id=int(vCell+.5);
  // Half a texel inside the cell, so bilinear reads never take the neighbouring specimen.
  vec2 inCell=clamp(vUv,.5/CELL,1.-.5/CELL);
  vec4 t=texture(uBillboards,(vec2(id%int(GRID.x),id/int(GRID.x))+inCell)/GRID);
  if(t.a<.5)discard;
  vec3 art=t.rgb/t.a;
  // The tree's pigment and season over its family's colour: the art keeps its strokes and shading.
  vec3 c=art*clamp(vLeaf,.4,2.2);
  // Snow sits on the upper, lit part of the crown, softly: the painted ground's warm white, never satellite white.
  float lum=dot(art,vec3(.2126,.7152,.0722));
  c=mix(c,uSnowColor*(.8+.2*lum),vSnow*smoothstep(.15,.6,1.-vUv.y)*smoothstep(.12,.4,lum));
  if(uNight==1)c*=vec3(.149,.196,.31);
  color=vec4(mix(c,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),vFog),1.);
}`;
