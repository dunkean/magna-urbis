/**
 * Billboard trees for the tilted view (treesLayer.ts, PaintedTreePlacement instances) of the Painted map and the Parchment: one
 * upright, camera-facing quad per tree showing the authored side view of the specimen whose plan the 2D ground lays at the same
 * root (vegetationAtlas.ts: one id selects both), at the 2D crown's size.
 *
 * Colour: the foliage keeps the art's own strokes and hues, scaled so that its mean is the tree's 2D crown colour (the same
 * leaf colour, season, snow and ink weights as paintLay / paperMarkPaint); bark, fruit, blossom and bare wood keep their
 * authored colour (the sprites' bark plane). The season is a draw uniform: the instances hold what the season cannot change
 * (paintedTrees3d.ts packTree), so a new date recolours without a rebuild.
 *
 * Size: the cell side the instance carries is the 2D plan's; the meta row's size correction (vegetationAtlas.ts
 * billboardScale) makes the side view's widest silhouette the 2D crown's diameter.
 *
 * Parchment's foliage takes the same paper wash as the overhead brush. The bark keeps its authored drawing.
 *
 * Shadow (uShadow 1, drawn first by treesLayer.ts drawSprites): a soft round spot of the palette's shadow ink on the ground at
 * the foot of each tree, a little away from the northwest light that shades the 2D crowns. No silhouette: a flat side view laid
 * on the ground read as a second, fallen tree.
 */
import { VEGETATION_BILLBOARD_BASE, VEGETATION_BILLBOARD_CELL, VEGETATION_BILLBOARD_COLUMNS, VEGETATION_SPRITE_LEVELS, VEGETATION_SPRITE_META } from '../ground/modules/vegetationAtlas';
import paperTreeWash from '../ground/modules/paper/paperTreeWash.glsl?raw';
import { AUTUMN_LEAF, SPRING_LEAF } from '../cityGrove';

import { TREE_FADE_VS } from './treesFade';

const CELL = VEGETATION_BILLBOARD_CELL;
const COLUMNS = VEGETATION_BILLBOARD_COLUMNS;
/** The share of the cell under the root (the art's base row). */
const BASE = ((CELL - VEGETATION_BILLBOARD_BASE) / CELL).toFixed(4);
const ORIGINS = VEGETATION_SPRITE_LEVELS.map(({ x, y }) => `ivec2(${x},${y})`).join(',');

export const PAINTED_TREE_VS = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec4 treeBase;  // x, y (block-local m), ground (m), crown radius (m)
layout(location=1) in vec4 treeShape; // sprite cell side (m), specimen id + 1 (negative mirrored), bare specimen id + turn share, jitter
layout(location=2) in vec4 treeColor; // family tint rgb, packed season-free bits (paintedTrees3d.ts packTree)
uniform mat4 uProjection;
uniform vec4 uBlock;
uniform vec3 uRelief;
uniform vec3 uFacing; // horizontal right, cosine of pitch
uniform vec3 eye;
uniform float fogDistance;
uniform float uFocal;        // device pixels per metre at 1 m
uniform highp sampler2D uMasks; // vegetationAtlas.ts loadVegetationSprites: nearest, its own levels
uniform vec3 uCrownTints[4]; // Painted map: the pigments' leaf factors; Parchment: [0] fill, [1] ink
uniform vec3 uWood;
uniform vec3 uInk;
uniform vec4 uSeason;        // foliage, larch, autumn, spring
uniform vec3 uTownSeason;    // leaf, autumn and spring of the inked town stamps
uniform vec3 uFall[3];       // parchment autumn hues
uniform vec3 uSpring;
uniform float uSnow[16];     // crown snow by ground height, 0 .. uSnowTop m
uniform float uSnowTop;
uniform vec3 uSnowColor;
uniform int uPaper;
uniform int uShadow;
out vec2 vUv;
out float vFog;
flat out ivec2 vCell;        // specimen id, sprite level
flat out vec3 vCrown;        // the tree's 2D crown colour, as a mean over its crown
flat out vec3 vArtMean;      // the specimen's foliage art, as a mean
flat out float vSnow;
flat out vec2 vFruitTilt;
#define PAINTED_CANOPY
${TREE_FADE_VS}
const float BASE=${BASE};
// Away from the light (world x east, y south).
const vec2 AWAY=vec2(.6,.8);
void main(){
  int v=gl_VertexID;
  // Two triangles over the corners (0,0), (1,0), (0,1), (1,1) of the cell, its base row on the root.
  vec2 corner=vec2(v==1||v==4||v==5?1.:0.,v==2||v==3||v==5?1.:0.);
  // Grass keeps its symbol size. A tree's side is corrected so that its widest silhouette is its 2D crown's diameter; the
  // leafy specimen's correction holds through the seasons, so a tree keeps its size when it stands bare.
  int leafy=int(abs(treeShape.y)-.5);
  float side=treeShape.x*(treeShape.w<0.?1.:texelFetch(uMasks,ivec2(${VEGETATION_SPRITE_META.x}+leafy,${VEGETATION_SPRITE_META.y + 1}),0).b*(255./128.));
  vec3 root=vec3(uBlock.xy+treeBase.xy,treeBase.z*uRelief.x+uRelief.z);
  float grown=treeGrowth(root,side,treeShape.w);
  // Grass tufts cast no shadow.
  if(grown<=0.||(uShadow==1&&treeShape.w<0.)){gl_Position=vec4(2.,2.,2.,1.);return;}
  // The plan-sized brushes overlap more and more towards the horizon. Keep orchard rows, small
  // shrubs and tufts at their authored size, easing only the largest crowns back at low eye angles.
  float profile=step(0.,treeShape.w);
  float overlap=profile*smoothstep(3.,6.,treeBase.w)*(1.-smoothstep(.34,.72,uFacing.z));
  grown*=1.-(uPaper==1?.11:.055)*overlap;
  side*=grown;
  vec2 right=normalize(uFacing.xy+vec2(1e-6,0.));
  // At the handover an upright side projects to only sin(35°) of its height. Incline the brush
  // towards the screen plane around its fixed foot, then straighten it as the camera lowers.
  float lean=.30*profile*smoothstep(.70,.85,uFacing.z);
  vec3 up=vec3(vec2(right.y,-right.x)*lean,uRelief.y);
  vec3 pos=uShadow==1?root+vec3((2.*corner-1.+.25*AWAY)*treeBase.w*grown,0.):root+(vec3(right,0.)*(corner.x-.5)+up*(corner.y-BASE))*side;
  gl_Position=uProjection*vec4(pos,1.);
  if(uShadow==1){
    vUv=2.*corner-1.;
    vec3 d=(pos-eye)/fogDistance;
    vFog=min(.62,1.-exp(-dot(d,d)*.11));
    return;
  }
  int bits=int((treeColor.w<0.?-1.-treeColor.w:treeColor.w)+.5),pigment=bits&3,high=(bits>>11)&255,hue=(bits>>19)&3;
  bool sheds=(bits&4)!=0,town=(bits&(1<<21))!=0;
  vFruitTilt=(bits&(1<<22))!=0 ? vec2(cos(treeShape.w),sin(treeShape.w)) : vec2(0.);
  float draw=float((bits>>3)&255)/256.;
  // stand.glsl forestEnvironment's foliage, then the leaf fall of the 2D pick: a shedding tree gives way to its bare specimen.
  float foliage=town?uTownSeason.x:uPaper==1?uSeason.x:mix(uSeason.x,1.,float(high)/255.*(1.-uSeason.y));
  bool bare=sheds&&draw>=foliage;
  int id=int((bare?floor(treeShape.z):abs(treeShape.y)-1.)+.5);
  float pixels=side*uFocal/max(treeDepth(root),.5);
  vCell=ivec2(id,clamp(int(floor(log2(${CELL}./max(pixels,1.))+(uPaper==1?.25:.5))),0,${VEGETATION_SPRITE_LEVELS.length - 1}));
  // Image rows run down; a mirrored brush mirrors its side view.
  vUv=vec2(treeShape.y<0.?1.-corner.x:corner.x,1.-corner.y);
  float h=clamp(treeBase.z/uSnowTop,0.,1.)*15.;
  int k=int(h);
  vSnow=mix(uSnow[k],uSnow[min(k+1,15)],h-float(k));
  vec3 leaf;
  if(uPaper==1){
    // paperMark: the fill toned towards the ink by the mark's tone, its autumn and spring; paperMarkPaint: toward the ink on the
    // shaded half (0.4 x a mean shade of 0.5), the snow on the lit half.
    leaf=mix(uCrownTints[0],uCrownTints[1],.06+.32*float(high)/256.);
    if(sheds&&!bare)leaf=mix(mix(leaf,uFall[min(hue,2)],.6*uSeason.z),uSpring,.32*uSeason.w);
    leaf=mix(mix(leaf,uInk,.2),uSnowColor,.5*vSnow);
  }else if(town){
    leaf=treeColor.rgb;
    if(sheds&&!bare)leaf=mix(mix(leaf,vec3(${AUTUMN_LEAF.join(',')}),.35*uTownSeason.y),vec3(${SPRING_LEAF.join(',')}),.15*uTownSeason.z);
    leaf=mix(leaf,uSnowColor,vSnow);
  }else{
    // paintLeafColor: the family tint by the pigment's factor, toward wood as the leaves turn; the crowns' snow.
    leaf=mix(mix(treeColor.rgb*uCrownTints[pigment],uWood,(1.-foliage)*.32),uSnowColor,vSnow);
  }
  ivec2 meta=ivec2(${VEGETATION_SPRITE_META.x}+id,${VEGETATION_SPRITE_META.y});
  vec2 weights=texelFetch(uMasks,meta+ivec2(0,1),0).rg;
  vCrown=leaf*weights.x+uInk*weights.y;
  vArtMean=max(texelFetch(uMasks,meta,0).rgb,vec3(.02));
  vec3 d=(pos-eye)/fogDistance;
  vFog=min(.62,1.-exp(-dot(d,d)*.11));
}`;

export const PAINTED_TREE_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
in float vFog;
flat in ivec2 vCell;
flat in vec3 vCrown;
flat in vec3 vArtMean;
flat in float vSnow;
flat in vec2 vFruitTilt;
uniform highp sampler2D uMasks;
uniform vec3 uSnowColor;
uniform int uNight;
uniform int uPaper;
uniform vec3 uSheet;
uniform int uShadow;
uniform vec4 uShadowInk;     // shadow colour, strength
${paperTreeWash}
out vec4 color;
const ivec2 ORIGIN[${VEGETATION_SPRITE_LEVELS.length}]=ivec2[${VEGETATION_SPRITE_LEVELS.length}](${ORIGINS});
// The specimen's art (premultiplied) and bark coverage at cell uv, bilinear within its cell of the level.
vec4 sprite(vec2 uv,out float bark){
  int s=${CELL}>>vCell.y;
  ivec2 o=ORIGIN[vCell.y]+s*ivec2(vCell.x%${COLUMNS},vCell.x/${COLUMNS}),x=ivec2(${COLUMNS}*s,0);
  vec2 g=clamp(uv*float(s),.5,float(s)-.5)-.5;
  ivec2 a=ivec2(g);
  vec2 t=g-vec2(a);
  ivec2 b=min(a+1,ivec2(s-1));
  ivec2 p=o+a,q=o+ivec2(b.x,a.y),r=o+ivec2(a.x,b.y),u=o+b;
  vec4 art=mix(mix(texelFetch(uMasks,p,0),texelFetch(uMasks,q,0),t.x),mix(texelFetch(uMasks,r,0),texelFetch(uMasks,u,0),t.x),t.y);
  bark=mix(mix(texelFetch(uMasks,p+x,0).r,texelFetch(uMasks,q+x,0).r,t.x),mix(texelFetch(uMasks,r+x,0).r,texelFetch(uMasks,u+x,0).r,t.x),t.y);
  return art;
}
void main(){
  if(uShadow==1){
    // Premultiplied over the ground (the layer's blend), thinning into the haze.
    float edge=max(0.,1.-dot(vUv,vUv)),a=edge*edge*uShadowInk.a*(1.-vFog);
    if(a<.004)discard;
    color=vec4(uShadowInk.rgb*a,a);
    return;
  }
  float bark;
  vec2 uv=vUv;
  if(any(notEqual(vFruitTilt,vec2(0.)))){
    // Leave the stem planted. Lean the upper canopy and raise one shoulder.
    float brush=smoothstep(.22,.62,1.-uv.y);
    uv+=brush*vFruitTilt*vec2(.055,.105*(uv.x-.5));
    if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;
  }
  vec4 t=sprite(uv,bark);
  // Partial coverage (crown edges, twigs) as a hashed stipple, not a hard cut at one half.
  if(t.a<.3+.4*fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))))discard;
  vec3 art=t.rgb/t.a;
  bark=clamp(bark/t.a,0.,1.);
  // Foliage: the art's strokes and hues around the tree's 2D crown colour.
  vec3 leaf=vCrown*min(art/vArtMean,vec3(3.));
  if(uPaper==1)leaf=paperTreeWash(leaf,uSheet);
  // Bark, fruit and bare wood as painted, the snow resting lightly on their lit upper parts.
  float lum=dot(art,vec3(.2126,.7152,.0722));
  vec3 wood=mix(art,uSnowColor*(.8+.2*lum),.35*vSnow*smoothstep(.3,.7,1.-vUv.y)*smoothstep(.25,.55,lum));
  vec3 c=mix(leaf,wood,bark);
  if(uNight==1)c*=vec3(.149,.196,.31);
  color=vec4(mix(c,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),vFog),1.);
}`;
