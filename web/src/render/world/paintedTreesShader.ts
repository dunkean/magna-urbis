/**
 * Every leafy tree is a volume of rounded masses (vegetation/drawnCrown.glsl), painted or inked as the style draws: the flat map
 * lays the same crown seen from above, so the tree that stands up is the one that lay there. The Painted map's firs keep their
 * pictures, one per elevation, whose view from above the flat map lays too. The rest (bare trees, palms, succulents) lies as
 * its overhead drawing, then stands as the side view of its specimen once the view is tilted enough to see one.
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
 * Shadow (uShadow 1, drawn first by treesLayer.ts drawSprites): the crown's own shape seen from above, beside the foot, as the
 * flat map lays it. No side silhouette: laid on the ground it read as a second, fallen tree.
 *
 * Variety: every tree leans and lifts its picture's crown by its own seed, so two neighbours of one brush, one of them mirrored, do not
 * meet as the halves of a mask. A tree that the camera all but touches dissolves: it would only hide the view behind a blur.
 */
import { DRAWN_CROWN_ALONE } from '../vegetation/drawnCrown';
import {
  PAINTED_VIEWS,
  VEGETATION_CROWN_COLUMNS,
  VEGETATION_CROWN_ROWS,
  VEGETATION_SPRITE_HEIGHT,
  VEGETATION_SPRITE_PLANS,
  VEGETATION_BILLBOARD_BASE,
  VEGETATION_BILLBOARD_CELL,
  VEGETATION_BILLBOARD_COLUMNS,
  VEGETATION_SPRITE_LEVELS,
  VEGETATION_SPRITE_META,
} from '../ground/modules/vegetationAtlas';
import paperTreeWash from '../ground/modules/paper/paperTreeWash.glsl?raw';
import { AUTUMN_LEAF, SPRING_LEAF } from '../cityGrove';

import { TREE_FADE_VS } from './treesFade';

const CELL = VEGETATION_BILLBOARD_CELL;
const COLUMNS = VEGETATION_BILLBOARD_COLUMNS;
/** The share of the cell under the root (the art's base row). */
const BASE = ((CELL - VEGETATION_BILLBOARD_BASE) / CELL).toFixed(4);
const VIEW_LAYOUT = PAINTED_VIEWS.map(({ x, cell, columns }) => `ivec3(${x},${cell},${columns})`).join(',');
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
out float vLight;
flat out float vView;        // share of the next elevation, -1 for a side view
flat out ivec2 vCell;        // specimen id, sprite level
flat out vec3 vCrown;        // the tree's 2D crown colour, as a mean over its crown
flat out vec3 vArtMean;      // the specimen's foliage art, as a mean
flat out float vSnow;
flat out vec2 vTilt;
flat out float vShown;       // below 1 for a tree at the camera
out vec2 vTop;               // the same picture turned as the flat map lays it
out vec3 vRay;               // from the eye, metres
flat out vec3 vEye;          // from the crown's middle
flat out vec4 vBody;         // crown radius, half its true height in radii, the rise of the view, the foot under the middle
flat out ivec3 vCrownKind;   // shape (-1: a picture), seed, lying
#define PAINTED_CANOPY
${TREE_FADE_VS}
${DRAWN_CROWN_ALONE}
const float BASE=${BASE};
// A point of the sheet (in cells, y south) in the overhead picture, turned and mirrored as the flat map lays it.
vec2 layFlat(vec2 at){
  float turn=6.2831853*fract(treeShape.z);
  vec2 p=vec2(at.x*cos(turn)+at.y*sin(turn),at.y*cos(turn)-at.x*sin(turn));
  return .5+(treeShape.y<0.?p.yx:p);
}
void main(){
  int v=gl_VertexID%6;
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
  // The crown's own number (paintedTreePlacement.ts): the flat map draws from the same.
  int seed=int(fract(abs(treeShape.w)*.15915494)*256.+.5)&255;
  // The pictures without a volume lie on the sheet until an upright one shows, one tree after the other.
  bool lying=treeShape.w>=0.&&uFacing.z>mix(.87,.80,fract(float(seed)*.618));
  float foliage=(int((treeColor.w<0.?-1.-treeColor.w:treeColor.w)+.5)&(1<<21))!=0?uTownSeason.x:uPaper>0?uSeason.x:mix(uSeason.x,1.,float((int(treeColor.w+.5)>>11)&255)/255.*(1.-uSeason.y));
  int bits=int((treeColor.w<0.?-1.-treeColor.w:treeColor.w)+.5);
  bool bare=(bits&4)!=0&&float((bits>>3)&255)/256.>=foliage;
  int id=int((bare?floor(treeShape.z):abs(treeShape.y)-1.)+.5);
  bool views=uPaper==0&&id>=4&&id<8&&texelFetch(uMasks,ivec2(${VEGETATION_SPRITE_META.x}+2,${VEGETATION_SPRITE_META.y + 3}),0).r>0.;
  int shape=treeShape.w<0.||views?-1:drawnShape(id);
  vCrownKind=ivec3(shape,seed,lying&&!views?1:0);
  vec3 beside=drawnShadow(uPaper);
  vec3 pos=uShadow==1?root+vec3((1.12*(2.*corner-1.)+beside.xy)*treeBase.w*grown,0.):root+(vec3(right,0.)*(corner.x-.5)+up*(corner.y-BASE))*side;
  if(uShadow==1){
    gl_Position=uProjection*vec4(pos,1.);
    // A flat spot on a slope sinks into it on one side: its depth is taken a little nearer to the eye.
    vec4 lifted=uProjection*vec4(pos+normalize(eye-pos)*min(1.2*treeBase.w*grown,.3*length(eye-pos)),1.);
    gl_Position.z=lifted.z/lifted.w*gl_Position.w;
    vUv=1.12*(2.*corner-1.);
    vBody=vec4(treeBase.w*grown,0.,0.,0.);
    vRay=pos;
    vec3 d=(pos-eye)/fogDistance;
    vFog=min(.62,1.-exp(-dot(d,d)*.11));
    return;
  }
  float depth=max(treeDepth(root),.5);
  // A tuft of grass is its blades: none of it stands in a view from above.
  vShown=treeShape.w<0.?1.-smoothstep(.80,.87,uFacing.z):1.-smoothstep(1.05,1.6,side/depth);
  if(vShown<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  float pixels=side*uFocal/depth;
  int pigment=bits&3,high=(bits>>11)&255,hue=(bits>>19)&3;
  bool sheds=(bits&4)!=0,town=(bits&(1<<21))!=0;
  // The fruit trees stand alone and lean the most.
  vTilt=treeShape.w<0.?vec2(0.):vec2(cos(5.*treeShape.w),sin(3.*treeShape.w))*((bits&(1<<22))!=0?1.25:1.);
  vec3 middle=root;
  if(views){
    // All four paintings have the same measured diameter in world space.
    // Zoom changes only the mip. While the foot is visible, pivot around
    // the root. When looking down, centre the canopy over that same root.
    float diameter=2.*treeBase.w*grown;
    int species=2+(leafy&1);
    float aspect=species==2?1.81:1.26;
    float h=diameter*aspect*uRelief.y;
    vec3 centre=root+vec3(0.,0.,.5*h);
    vec3 toEye=eye-centre;
    float elevation=clamp(toEye.z/max(.1,length(toEye)),0.,1.);
    float vertical=sqrt(max(0.,1.-elevation*elevation));
    float high=smoothstep(.42,.93,elevation);
    float height=mix(h,diameter,high);
    vec3 lift=vec3(vec2(right.y,-right.x)*elevation,vertical);
    centre=mix(root+.5*lift*height,centre,high);
    middle=centre;
    pos=centre+(vec3(right,0.)*(corner.x-.5)*diameter+lift*(corner.y-.5)*height)/.95;
    float stage=smoothstep(.18,.56,elevation)+smoothstep(.59,.83,elevation)+smoothstep(.84,.985,elevation);
    int row=min(2,int(stage));
    int frame=4*row+species;
    float blend=stage-float(row);
    vView=blend;
    vCell=ivec2(frame,clamp(int(floor(log2(160./max(height*uFocal/depth,1.))+.38)),0,${PAINTED_VIEWS.length - 1}));
    vUv=vec2(treeShape.y<0.?1.-corner.x:corner.x,1.-corner.y);
    vTop=layFlat(right*(corner.x-.5)+vec2(right.y,-right.x)*(corner.y-.5));
    vLight=1.;
  }else if(shape>=0){
    vec2 form=drawnForm(shape);
    float rad=max(.1,treeBase.w*grown),rise=max(.04,uRelief.y),halfway=form.y*rad*rise,foot=form.x*rad*rise;
    vec3 centre=root+vec3(0.,0.,foot);
    vEye=eye-centre;
    vec3 upv=normalize(cross(normalize(vEye),vec3(right,0.)));
    if(upv.z<0.)upv=-upv;
    float reach=1.12*(upv.z*halfway+length(upv.xy)*rad);
    pos=centre+vec3(right,0.)*(2.*corner.x-1.)*1.14*rad+upv*(corner.y>.5?reach:-max(reach,upv.z*foot+.1*rad));
    vRay=pos-eye;
    vBody=vec4(rad,form.y,rise,form.x);
    vView=-1.;vLight=0.;vCell=ivec2(id,0);vUv=corner;
    // In a view from above the crowns overlap as on the sheet, the southern one in front whatever its size.
    float above=smoothstep(.80,.97,uFacing.z);
    middle=mix(centre,root+vec3(0.,0.,6.+clamp((root.y-eye.y)*.02,-5.,5.)),above);
  }else if(lying){
    float half_=.5*treeShape.x*grown;
    pos=root+vec3((2.*corner-1.)*half_,0.);
    vUv=layFlat(corner-.5);
    vView=-1.;vLight=0.;
    int first=uPaper>0?8:4,levels=uPaper>0?4:5;
    vCell=ivec2(id,clamp(int(ceil(log2(2.*half_*uFocal/depth/float(first))-.25)),0,levels-1));
    middle=root;
  }else{
    vView=-1.;
    // At low pitch keep the sunlit part of a painted profile in range. Flat art stays untouched.
    vLight=uPaper==0?upright*(1.-smoothstep(.59,.87,uFacing.z)):0.;
    vCell=ivec2(id,clamp(int(floor(log2(${CELL}./max(pixels,1.))+(uPaper>0?.25:.5))),0,${VEGETATION_SPRITE_LEVELS.length - 1}));
    vUv=vec2(treeShape.y<0.?1.-corner.x:corner.x,1.-corner.y);
  }
  gl_Position=uProjection*vec4(pos,1.);
  // Each painting turns to its own tree, so two neighbours' planes would cross and cut a crown along a straight line: one depth per tree.
  if(views||shape>=0){
    vec4 body=uProjection*vec4(middle,1.);
    gl_Position.z=body.z/body.w*gl_Position.w;
  }
  else if(lying){
    vec4 lifted=uProjection*vec4(pos+normalize(eye-pos)*min(.8*treeBase.w*grown,.3*length(eye-pos)),1.);
    gl_Position.z=lifted.z/lifted.w*gl_Position.w;
  }
  float h=clamp(treeBase.z/uSnowTop,0.,1.)*15.;
  int k=int(h);
  vSnow=mix(uSnow[k],uSnow[min(k+1,15)],h-float(k));
  vec3 leaf;
  if(uPaper>0){
    // paperMark: the fill toned towards the ink by the mark's tone, its autumn and spring; paperMarkPaint: toward the ink on the
    // shaded half (0.4 x a mean shade of 0.5), the snow on the lit half.
    leaf=mix(uCrownTints[0],uCrownTints[1],.06+.32*float(high)/256.);
    if(sheds&&!bare)leaf=mix(mix(leaf,uFall[min(hue,2)],.6*uSeason.z),uSpring,.32*uSeason.w);
    if(shape<0&&!lying)leaf=mix(mix(leaf,uInk,.2),uSnowColor,.5*vSnow);
  }else if(town){
    leaf=treeColor.rgb;
    if(sheds&&!bare)leaf=mix(mix(leaf,vec3(${AUTUMN_LEAF.join(',')}),.35*uTownSeason.y),vec3(${SPRING_LEAF.join(',')}),.15*uTownSeason.z);
    if(shape<0)leaf=mix(leaf,uSnowColor,vSnow);
  }else{
    // paintLeafColor: the family tint by the pigment's factor, toward wood as the leaves turn; the crowns' snow.
    leaf=mix(treeColor.rgb*uCrownTints[pigment],uWood,(1.-foliage)*.32);
    if(shape<0)leaf=mix(leaf,uSnowColor,vSnow);
  }
  ivec2 meta=ivec2(${VEGETATION_SPRITE_META.x}+id,${VEGETATION_SPRITE_META.y});
  vCrown=leaf;
  vec2 weights=texelFetch(uMasks,meta+ivec2(0,1),0).rg;
  vCrown=shape>=0?drawnWash(uPaper,leaf,uInk):views?drawnWash(0,leaf,uInk):lying?leaf:leaf*weights.x+uInk*weights.y;
  if(views){
    ivec2 at=ivec2(${VEGETATION_SPRITE_META.x}+vCell.x,${VEGETATION_SPRITE_META.y + 3});
    vArtMean=vec3(max(.08,mix(texelFetch(uMasks,at,0).r,texelFetch(uMasks,at+ivec2(4,0),0).r,vView)));
  }else vArtMean=max(texelFetch(uMasks,meta,0).rgb,vec3(.02));
  vec3 d=(pos-eye)/fogDistance;
  vFog=min(.62,1.-exp(-dot(d,d)*.11));
}`;

export const PAINTED_TREE_FS = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
in float vFog;
in float vLight;
flat in float vView;
flat in ivec2 vCell;
flat in vec3 vCrown;
flat in vec3 vArtMean;
flat in float vSnow;
flat in vec2 vTilt;
flat in float vShown;
in vec2 vTop;
in vec3 vRay;
flat in vec3 vEye;
flat in vec4 vBody;
flat in ivec3 vCrownKind;
${DRAWN_CROWN_ALONE}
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
// Each tree's own drawing of its brush: the stem stays planted, the upper crown leans and one shoulder rises. Nothing moves at the border
// of the picture, which would cut the crown there.
vec2 treeUv(){
  float brush=smoothstep(.22,.62,1.-vUv.y);
  vec2 room=4.*vUv*(1.-vUv);
  return vUv+brush*vTilt*room*vec2(.075,.15*(vUv.x-.5))+brush*room.x*room.y*.03*vTilt.yx*sin(9.*vUv.yx+5.*vTilt);
}
// 1 once a texel of the picture covers several pixels: its soft edges then want a clean cut.
float enlargement(float side){
  vec2 st=vUv*side;
  return 1.-smoothstep(.22,.7,max(length(dFdx(st)),length(dFdy(st))));
}
// Enlarged foliage of a printed sheet: flat washes with clean borders, and the burin's lines in the shade of an engraving.
vec3 penTone(vec3 leaf,float tone,float enlarged){
  float level=4.*tone,soft=clamp(fwidth(level),.02,.5);
  float flat_=floor(level)+smoothstep(.5-soft,.5+soft,fract(level));
  leaf*=mix(1.,clamp(flat_/max(level,.5),.6,1.5),.75*enlarged);
  if(uPaper==2){
    float line=dot(vUv,vec2(61.,47.))+.35*sin(9.*vUv.x+5.*vUv.y),wide=fwidth(line);
    float depth=clamp(1.15-tone,0.,.62);
    leaf=mix(leaf,uInk,.62*smoothstep(wide,0.,abs(fract(line)-.5)-.42*depth)*step(.02,depth)*(1.-smoothstep(.16,.34,wide)));
  }
  return leaf;
}
vec4 atmosphere(vec3 c){
  if(uNight==1)c*=vec3(.149,.196,.31);
  return vec4(mix(c,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),vFog),1.);
}
// A pair of adjacent elevations share one root and one colour reference.
// Only the short transition between paintings needs a second filtered read.
const ivec3 VIEWS[${PAINTED_VIEWS.length}]=ivec3[${PAINTED_VIEWS.length}](${VIEW_LAYOUT});
vec4 elevationArt(int frame,vec2 at){
  ivec3 level=VIEWS[vCell.y];
  vec2 origin=vec2(level.x,${VEGETATION_SPRITE_HEIGHT}.)+float(level.y)*vec2(frame%level.z,frame/level.z);
  vec2 uv=origin+clamp(at*float(level.y),.5,float(level.y)-.5);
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
// The crown, or the stem under it.
bool drawnTree(out vec3 c){
  vec3 into=vec3(1.,1.,1./vBody.z)/vBody.x,d=normalize(vRay*into),eyeAt=vEye*into,o=eyeAt-d*dot(eyeAt,d);
  float pixel=max(length(dFdx(vRay)),length(dFdy(vRay)))/vBody.x;
  DrawnHit hit=drawnTrace(vCrownKind.x,vCrownKind.y,vBody.y,o,d,pixel);
  if(hit.cover>=.5){
    // The sheet's light stands behind a tree seen from the south: it comes round to the viewer as the view lowers, or every crown would
    // turn its hatched side.
    vec3 sun=normalize(DRAWN_SUN-d*(uPaper>0?.95:.3)*smoothstep(.99,.72,-d.z));
    c=drawnPaint(hit,uPaper,vCrownKind.y,vBody.y,vCrown,uInk,uSheet,vec4(uSnowColor,vSnow),sun,pixel,vBody.x);
    return true;
  }
  float flat_=length(d.xy),wide=max(.085,1.1*pixel);
  if(flat_<.05||vCrownKind.x==3)return false;
  float across=dot(o.xy,vec2(-d.y,d.x))/flat_,z=o.z-d.z*dot(o.xy,d.xy)/(flat_*flat_);
  if(abs(across)>wide||z<-vBody.w||z>0.)return false;
  c=mix(uPaper>0?mix(uInk,uSheet,.35):mix(uWood,vec3(.33,.26,.19),.6),uInk,smoothstep(.45,.9,abs(across)/wide)*(uPaper>0?1.:.25));
  return true;
}
// The overhead picture of a tree without a volume, as paperMarkPaint and paintAtlas lay it.
bool lyingTree(out vec3 c){
  if(any(lessThan(vUv,vec2(0.)))||any(greaterThanEqual(vUv,vec2(1.))))return false;
  int first=uPaper>0?8:4,cell=first<<vCell.y;
  ivec2 origin=ivec2(vCell.x%${VEGETATION_CROWN_COLUMNS}*cell,vCell.x/${VEGETATION_CROWN_COLUMNS}*cell+${VEGETATION_SPRITE_PLANS}+${VEGETATION_CROWN_ROWS}*first*((1<<vCell.y)-1));
  vec2 g=clamp(vUv*float(cell)-.5,0.,float(cell)-1.),t=fract(g);
  ivec2 a=origin+ivec2(g),b=min(a+1,origin+cell-1);
  vec4 s=mix(mix(texelFetch(uMasks,a,0),texelFetch(uMasks,ivec2(b.x,a.y),0),t.x),mix(texelFetch(uMasks,ivec2(a.x,b.y),0),texelFetch(uMasks,b,0),t.x),t.y);
  float cover=uPaper>0?s.g:s.a;
  if(cover<.45)return false;
  if(uPaper>0){
    bool bare=vCell.x>=13&&vCell.x<17;
    float shade=smoothstep(-.75,.8,2.2*(vUv.x+vUv.y-1.));
    c=bare?uInk:paperTreeWash(mix(mix(vCrown,uInk,.36+.2*shade)*clamp(1.+2.8*(.46-s.r/s.g),.27,1.45),uSnowColor,vSnow*(1.-shade)),uSheet);
  }else c=mix(vCrown*s.r/s.a,uInk,min(1.3*s.g/s.a,1.));
  return true;
}
void main(){
  if(uShadow==1){
    // Premultiplied over the ground (the layer's blend), thinning into the haze.
    float pixel=max(length(dFdx(vRay)),length(dFdy(vRay)))/vBody.x;
    float a=drawnAbove(max(0,vCrownKind.x),vCrownKind.y,vUv,pixel).cover*drawnShadow(uPaper).z*(vCrownKind.x<0?.35:1.)*uShadowInk.a*(1.-vFog);
    if(a<.004)discard;
    color=vec4(uShadowInk.rgb*a,a);
    return;
  }
  float stipple=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
  if(stipple>=vShown)discard;
  if(vCrownKind.x>=0||vCrownKind.z==1){
    vec3 c;
    if(!(vCrownKind.x>=0?drawnTree(c):lyingTree(c)))discard;
    color=atmosphere(c);
    return;
  }
  vec2 uv=treeUv();
  if(vView>=0.){
    float enlarged=enlargement(float(VIEWS[vCell.y].y));
    vec4 t=elevationArt(vCell.x,uv);
    // The last picture is the one the flat map lays, turned with the ground.
    if(vView>.001)t=mix(t,elevationArt(vCell.x+4,vCell.x>=8?vTop:uv),vView);
    if(t.a<mix(.32+.34*stipple,.5,enlarged))discard;
    vec3 art=t.rgb/t.a;
    float bark=smoothstep(.012,.085,art.r-art.g);
    float shade=clamp(art.g/vArtMean.g,.28,2.1);
    vec3 leaf=vCrown*shade+vec3(.11,.035,-.035)*max(0.,art.g-.52);
    color=atmosphere(mix(leaf,art*.84,bark));
    return;
  }
  float bark;
  vec4 t=sprite(uv,bark);
  // Partial coverage (crown edges, twigs) as a hashed stipple, not a hard cut at one half.
  float enlarged=enlargement(float(${CELL}>>vCell.y));
  if(t.a<mix(.3+.4*stipple,.5,enlarged))discard;
  vec3 art=t.rgb/t.a;
  bark=clamp(bark/t.a,0.,1.);
  // Foliage: the art's strokes and hues around the tree's 2D crown colour.
  vec3 leaf=vCrown*min(art/vArtMean,vec3(uPaper>0?1.7:3.));
  if(uPaper>0)leaf=paperTreeWash(penTone(leaf,dot(art/vArtMean,vec3(.3,.59,.11)),enlarged),uSheet);
  else leaf=mix(leaf,min(leaf*.94,1.34*vCrown),vLight);
  // Bark, fruit and bare wood as painted, the snow resting lightly on their lit upper parts.
  float lum=dot(art,vec3(.2126,.7152,.0722));
  vec3 wood=mix(art,uSnowColor*(.8+.2*lum),.35*vSnow*smoothstep(.3,.7,1.-vUv.y)*smoothstep(.25,.55,lum));
  vec3 c=mix(leaf,wood,bark);
  color=atmosphere(c);
}`;
