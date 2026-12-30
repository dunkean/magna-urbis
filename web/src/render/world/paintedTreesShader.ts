/**
 * Painted Map uses a set of views for its broadleaf and conifer families. Other trees and the
 * paper styles stand their plan brushes on a branching skeleton. A distant
 * crown becomes the specimen's side view. Both read one atlas, placement, season and streamed instance.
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
import { PAINTED_VIEWS, VEGETATION_SPRITE_HEIGHT, VEGETATION_BILLBOARD_BASE, VEGETATION_BILLBOARD_CELL, VEGETATION_BILLBOARD_COLUMNS, VEGETATION_BOUGH_LEVELS, VEGETATION_CROWN_COLUMNS, VEGETATION_SPRITE_LEVELS, VEGETATION_SPRITE_META } from '../ground/modules/vegetationAtlas';
import paperTreeWash from '../ground/modules/paper/paperTreeWash.glsl?raw';
import { AUTUMN_LEAF, SPRING_LEAF } from '../cityGrove';

import { TREE_FADE_VS } from './treesFade';
import { BRUSH_FORM_VS } from './paintedTreeForm';

const CELL = VEGETATION_BILLBOARD_CELL;
const COLUMNS = VEGETATION_BILLBOARD_COLUMNS;
/** The share of the cell under the root (the art's base row). */
const BASE = ((CELL - VEGETATION_BILLBOARD_BASE) / CELL).toFixed(4);
const VIEW_LAYOUT = PAINTED_VIEWS.map(({ x, cell, columns }) => `ivec3(${x},${cell},${columns})`).join(',');
const ORIGINS = VEGETATION_SPRITE_LEVELS.map(({ x, y }) => `ivec2(${x},${y})`).join(',');
const BOUGH_ORIGINS = VEGETATION_BOUGH_LEVELS.map(({ x, y }) => `ivec2(${x},${y})`).join(',');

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
uniform int uBoughCount;
uniform vec2 uBoughRange;
out vec2 vUv;
out float vFog;
out float vLight;
flat out vec2 vBough; // x: negative for views, 0 profile, 1 wood, 2 foliage. y: view blend or spatial share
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
${BRUSH_FORM_VS}
void main(){
  int v=gl_VertexID%6;
  int part=gl_VertexID/6-1;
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
  float upright=step(0.,treeShape.w);
  float overlap=upright*smoothstep(3.,6.,treeBase.w)*(1.-smoothstep(.34,.72,uFacing.z));
  grown*=1.-(uPaper>0?.11:.055)*overlap;
  side*=grown;
  vec2 right=normalize(uFacing.xy+vec2(1e-6,0.));
  // At the handover an upright side projects to only sin(35°) of its height. Incline the brush
  // towards the screen plane around its fixed foot, then straighten it as the camera lowers.
  float lean=.30*upright*smoothstep(.70,.85,uFacing.z);
  vec3 up=vec3(vec2(right.y,-right.x)*lean,uRelief.y);
  vec3 pos=uShadow==1?root+vec3((2.*corner-1.+.25*AWAY)*treeBase.w*grown,0.):root+(vec3(right,0.)*(corner.x-.5)+up*(corner.y-BASE))*side;
  if(uShadow==1){
    gl_Position=uProjection*vec4(pos,1.);
    vUv=2.*corner-1.;
    vec3 d=(pos-eye)/fogDistance;
    vFog=min(.62,1.-exp(-dot(d,d)*.11));
    return;
  }
  float depth=max(treeDepth(root),.5);
  float pixels=side*uFocal/depth;
  int bits=int((treeColor.w<0.?-1.-treeColor.w:treeColor.w)+.5),pigment=bits&3,high=(bits>>11)&255,hue=(bits>>19)&3;
  bool sheds=(bits&4)!=0,town=(bits&(1<<21))!=0;
  vFruitTilt=(bits&(1<<22))!=0 ? vec2(cos(treeShape.w),sin(treeShape.w)) : vec2(0.);
  float draw=float((bits>>3)&255)/256.;
  // stand.glsl forestEnvironment's foliage, then the leaf fall of the 2D pick: a shedding tree gives way to its bare specimen.
  float foliage=town?uTownSeason.x:uPaper>0?uSeason.x:mix(uSeason.x,1.,float(high)/255.*(1.-uSeason.y));
  bool bare=sheds&&draw>=foliage;
  int id=int((bare?floor(treeShape.z):abs(treeShape.y)-1.)+.5);
  bool views=uPaper==0&&leafy<8&&!bare&&textureSize(uMasks,0).y>${VEGETATION_SPRITE_HEIGHT};
  float amount=0.;
  if(!views&&gl_InstanceID<uBoughCount&&upright>0.&&!(leafy>=21&&leafy<=23)&&!(leafy>=44&&leafy<=45)){
    // Independent phases stop a row of equally tall trees changing together during a zoom.
    float shift=fract(treeShape.w*.15915494);
    float range=mix(uBoughRange.x,uBoughRange.y,shift*.74);
    amount=smoothstep(21.+21.*shift,29.+21.*shift,pixels)*(1.-smoothstep(range,range+.26*(uBoughRange.y-uBoughRange.x),depth));
  }
  if((part>=0&&amount<=0.)||(part<0&&amount>=1.)){gl_Position=vec4(2.,2.,2.,1.);return;}
  if(views){
    // All four paintings have the same measured diameter in world space.
    // Zoom changes only the mip. While the foot is visible, pivot around
    // the root. When looking down, centre the canopy over that same root.
    float diameter=treeShape.x*grown*texelFetch(uMasks,ivec2(${VEGETATION_SPRITE_META.x}+leafy,${VEGETATION_SPRITE_META.y + 2}),0).b;
    int species=(leafy<4?0:2)+(leafy&1);
    float aspect=species==0?1.05:species==1?1.32:species==2?1.81:1.26;
    float h=diameter*aspect;
    vec3 centre=root+vec3(0.,0.,.5*h);
    vec3 toEye=eye-centre;
    float elevation=clamp(toEye.z/max(.1,length(toEye)),0.,1.);
    float vertical=sqrt(max(0.,1.-elevation*elevation));
    float high=smoothstep(.42,.93,elevation);
    float height=mix(h,diameter,high);
    vec3 lift=vec3(vec2(right.y,-right.x)*elevation,vertical);
    centre=mix(root+.5*lift*height,centre,high);
    pos=centre+(vec3(right,0.)*(corner.x-.5)*diameter+lift*(corner.y-.5)*height)/.95;
    float stage=smoothstep(.18,.56,elevation)+smoothstep(.59,.83,elevation)+smoothstep(.84,.985,elevation);
    int row=min(2,int(stage));
    int frame=4*row+species;
    float blend=stage-float(row);
    vBough=vec2(-1.,blend);
    vCell=ivec2(frame,clamp(int(floor(log2(160./max(height*uFocal/depth,1.))+.38)),0,${PAINTED_VIEWS.length - 1}));
    vUv=vec2(treeShape.y<0.?1.-corner.x:corner.x,1.-corner.y);
    vLight=1.;
  }else if(part>=0){
    vec3 measure=texelFetch(uMasks,ivec2(${VEGETATION_SPRITE_META.x}+leafy,${VEGETATION_SPRITE_META.y + 2}),0).rgb;
    vec3 brush;
    float material;
    pos=root+branchVertex(part,corner,root,side,measure,leafy,bare||(id>=13&&id<=16),depth,brush,material);
    vBough=vec2(material,amount);
    vUv=brush.xy;
    vLight=brush.z;
    // A different patch of the specimen's brush on each fork, unchanged across its folds.
    vFruitTilt=fract(vec2(.716,.397)*(treeShape.w+float((part-CROWNS)/3)));
    if(material>1.5&&treeShape.y<0.)vUv.x=1.-vUv.x;
    float brushPixels=pixels*max(.22,measure.x)*.59;
    vCell=ivec2(id,clamp(int(floor(log2(64./max(brushPixels,1.))+.4)),0,${VEGETATION_BOUGH_LEVELS.length - 1}));
  }else{
    vBough=vec2(0.,amount);
    // At low pitch keep the sunlit part of a distant painted profile
    // inside the same range as a folded brush. Flat art stays untouched.
    vLight=uPaper==0?upright*(1.-smoothstep(.59,.87,uFacing.z)):0.;
    vCell=ivec2(id,clamp(int(floor(log2(${CELL}./max(pixels,1.))+(uPaper>0?.25:.5))),0,${VEGETATION_SPRITE_LEVELS.length - 1}));
    vUv=vec2(treeShape.y<0.?1.-corner.x:corner.x,1.-corner.y);
  }
  gl_Position=uProjection*vec4(pos,1.);
  float h=clamp(treeBase.z/uSnowTop,0.,1.)*15.;
  int k=int(h);
  vSnow=mix(uSnow[k],uSnow[min(k+1,15)],h-float(k));
  vec3 leaf;
  if(uPaper>0){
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
  vCrown=leaf;
  vArtMean=vec3(1.);
  if(part<0||uPaper>0){
    vec2 weights=texelFetch(uMasks,meta+ivec2(0,1),0).rg;
    vCrown=leaf*weights.x+uInk*weights.y;
    if(views){
      ivec2 at=ivec2(${VEGETATION_SPRITE_META.x}+vCell.x,${VEGETATION_SPRITE_META.y + 3});
      vArtMean=vec3(max(.08,mix(texelFetch(uMasks,at,0).r,texelFetch(uMasks,at+ivec2(4,0),0).r,vBough.y)));
    }else if(part<0)vArtMean=max(texelFetch(uMasks,meta,0).rgb,vec3(.02));
  }
  vec3 d=(pos-eye)/fogDistance;
  vFog=min(.62,1.-exp(-dot(d,d)*.11));
}`;

export const PAINTED_TREE_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
in float vFog;
in float vLight;
flat in vec2 vBough;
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
uniform vec3 uInk;
uniform vec3 uWood;
uniform int uShadow;
uniform vec4 uShadowInk;     // shadow colour, strength
${paperTreeWash}
out vec4 color;
const ivec2 ORIGIN[${VEGETATION_SPRITE_LEVELS.length}]=ivec2[${VEGETATION_SPRITE_LEVELS.length}](${ORIGINS});
const ivec2 BOUGH_ORIGIN[${VEGETATION_BOUGH_LEVELS.length}]=ivec2[${VEGETATION_BOUGH_LEVELS.length}](${BOUGH_ORIGINS});
// The atlas' original canopy brushes, bilinear within one specimen, at 64/32/16 texels.
vec4 crownStroke(vec2 uv){
  int s=64>>vCell.y;
  ivec2 cell=ivec2(vCell.x%${VEGETATION_CROWN_COLUMNS},vCell.x/${VEGETATION_CROWN_COLUMNS});
  ivec2 o=BOUGH_ORIGIN[vCell.y]+s*cell;
  vec2 g=clamp(uv*float(s),.5,float(s)-.5)-.5;
  ivec2 a=ivec2(g),b=min(a+1,ivec2(s-1));
  vec2 t=g-vec2(a);
  vec4 p=texelFetch(uMasks,o+a,0),q=texelFetch(uMasks,o+ivec2(b.x,a.y),0);
  vec4 r=texelFetch(uMasks,o+ivec2(a.x,b.y),0),u=texelFetch(uMasks,o+b,0);
  return mix(mix(p,q,t.x),mix(r,u,t.x),t.y);
}
vec3 penWood(){
  // Ink contours and two broken, longitudinal strokes. Suppress grain on subpixel twigs.
  float x=vUv.x+.018*sin(19.*vUv.y);
  float grain=sin(31.*x+sin(8.*vUv.y))*(1.-smoothstep(.055,.18,fwidth(x)));
  float rim=smoothstep(.33,.51,abs(fract(x)-.5))*(1.-smoothstep(.18,.58,fwidth(x)));
  vec3 bark=uPaper>0?mix(uWood,uInk,.46):mix(vec3(.48,.325,.215),uInk,.38);
  return mix(bark*(vLight+.09*grain),uInk,.58*rim);
}
vec3 brushColour(){
  // Fine marks follow the folds in the same UV chart as the painted silhouette.
  // Filter them out once a mark no longer has a couple of screen pixels.
  float span=max(fwidth(vUv).x,fwidth(vUv).y);
  float close=1.-smoothstep(.006,.026,span);
  vec2 uv=vUv;
  float tooth=0.;
  if(close>0.){
    vec2 inset=abs(fract(vUv*2.7+vFruitTilt)-.5);
    vec4 detail=crownStroke(.17+1.32*inset);
    tooth=close*(uPaper>0?.37-detail.x:detail.x-.7-.5*detail.y);
    uv+=.029*tooth*vec2(.73,1.);
  }
  vec4 t=crownStroke(uv);
  float cover=uPaper>0?max(t.y,t.w):t.w;
  if(cover<.49-.095*tooth)discard;
  vec3 pigment;
  if(uPaper>0){
    float ink=t.x/max(t.y,.02);
    pigment=vCrown*clamp(1.+1.47*(.385-ink),.46,1.29);
    // Fine, broken burin strokes on the shaded planes of the engraving. They stay
    // anchored to a branch and disappear once the line spacing is below two pixels.
    if(uPaper==2){
      float line=dot(vUv,vec2(19.,13.))+.16*sin(16.*vUv.y)+.11*tooth;
      float hatch=(1.-smoothstep(.04,.18,abs(fract(line)-.5)))*(1.-smoothstep(.23,.5,fwidth(line)));
      pigment=mix(pigment,uInk,.58*hatch*smoothstep(.08,.38,1.18-vLight));
    }
    pigment=paperTreeWash(pigment,uSheet);
  }else{
    pigment=mix(vCrown*(.15+.89*t.x),uInk,min(.8,.87*t.y/cover));
  }
  float light=clamp(vLight+.235*tooth,.57,1.24);
  return mix(pigment*light,uSnowColor,.52*vSnow*smoothstep(.87,1.21,light));
}
vec4 atmosphere(vec3 c){
  if(uNight==1)c*=vec3(.149,.196,.31);
  return vec4(mix(c,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),vFog),1.);
}
// A pair of adjacent elevations share one root and one colour reference.
// Only the short transition between paintings needs a second filtered read.
const ivec3 VIEWS[${PAINTED_VIEWS.length}]=ivec3[${PAINTED_VIEWS.length}](${VIEW_LAYOUT});
vec4 elevationArt(int frame){
  ivec3 level=VIEWS[vCell.y];
  vec2 origin=vec2(level.x,${VEGETATION_SPRITE_HEIGHT}.)+float(level.y)*vec2(frame%level.z,frame/level.z);
  vec2 uv=origin+clamp(vUv*float(level.y),.5,float(level.y)-.5);
  return textureLod(uMasks,uv/vec2(textureSize(uMasks,0)),0.);
}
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
  // Complementary coverage during a handover. The silhouette and the sculpture
  // cannot both cover a pixel. At either endpoint only one reaches rasterization.
  float stipple=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
  if(vBough.x<0.){
    vec4 t=elevationArt(vCell.x);
    if(vBough.y>.001)t=mix(t,elevationArt(vCell.x+4),vBough.y);
    if(t.a<.32+.34*stipple)discard;
    vec3 art=t.rgb/t.a;
    float bark=smoothstep(.012,.085,art.r-art.g);
    float shade=clamp(art.g/vArtMean.g,.28,2.1);
    vec3 leaf=vCrown*shade+vec3(.11,.035,-.035)*max(0.,art.g-.52);
    color=atmosphere(mix(leaf,art*.84,bark));
    return;
  }
  if(vBough.y>0.&&vBough.y<1.){
    // Use uncorrelated coverage across the two silhouettes. Multiplying the
    // contour's regular stipple would draw a diagonal mesh across the forest.
    vec3 hash=fract(floor(gl_FragCoord.xyx)*vec3(.1031,.1030,.0973));
    hash+=dot(hash,hash.yzx+33.33);
    if((fract((hash.x+hash.y)*hash.z)<vBough.y)!=(vBough.x>.5))discard;
  }
  if(vBough.x>.5){
    color=atmosphere(vBough.x<1.5?penWood():brushColour());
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
  if(t.a<.3+.4*stipple)discard;
  vec3 art=t.rgb/t.a;
  bark=clamp(bark/t.a,0.,1.);
  // Foliage: the art's strokes and hues around the tree's 2D crown colour.
  vec3 leaf=vCrown*min(art/vArtMean,vec3(3.));
  if(uPaper>0)leaf=paperTreeWash(leaf,uSheet);
  else leaf=mix(leaf,min(leaf*.94,1.34*vCrown),vLight);
  // Bark, fruit and bare wood as painted, the snow resting lightly on their lit upper parts.
  float lum=dot(art,vec3(.2126,.7152,.0722));
  vec3 wood=mix(art,uSnowColor*(.8+.2*lum),.35*vSnow*smoothstep(.3,.7,1.-vUv.y)*smoothstep(.25,.55,lum));
  vec3 c=mix(leaf,wood,bark);
  color=atmosphere(c);
}`;
