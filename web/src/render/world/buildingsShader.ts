import { CLOSE_LIGHT_GLSL } from '../closeLighting';
import { GRAIN_HASH_GLSL } from '../forecourt';
import { CLOSE_MATERIAL_GLSL, CLOSE_MATERIAL_STATE } from '../closeSurface';
/**
 * GLSL of town buildings, for the two views that draw them: the shading shared by both (base occlusion, night,
 * underdark, the procedural grain of covers and walls, and daylight), and the program of the tilted
 * world view (buildingsLayer.ts, V2). The building preview uses the same lighting and material snippets.
 *
 * World program: a vertex is (block-local x, height above its seat, block-local y) with the seat, the terrain height
 * under the building as TerrainHeights gives it at full relief (buildingsMesh.ts, worldSeat in buildingsLayer.ts).
 * Seat and height rise with the relief (`uRise`), so the volumes stand on the drawn terrain at every pitch and lie
 * flat at a pitch of 0 (roofs seen from above, never hidden: volumes.ts). A roof face of a town the top view draws
 * comes painted with its pan's colour there, light and ambience included, and takes the top view's grain marks
 * (COVER_GRAIN_GLSL), so tilting keeps the town's look; other faces take the roof light of the 2D plan (buildingLight,
 * roofPlaneLight.ts) and the procedural grain. Haze as the draped ground. The paint of a face (colour, snow, class and
 * grain gain) is read from the look table by its colour slot (buildingsLookTable.ts), one texel fetch per vertex.
 */
import { MOONLIGHT_GLSL } from '../materialLook';
import { ROOF_PLANE_LIGHT_GLSL } from '../roofPlaneLight';
import { PLAIN_WEAR } from '../houseWear';
import { WALL_WEAR_GLSL } from './wallWear';
import { HOUSE_WEAR_GLSL, WEAR_DECODE_GLSL } from './houseWearShader';
import { COVER_GRAIN_GLSL } from '../buildingMaterials';
import { HOUSE_SURFACE_GLSL, HOUSE_TILE_LAYERS } from '../houseSurfaceTexture';
import { LEAF_SHARE } from '../houseFrontPaint';
import { HOUSE_PLAN_LIFT } from './houseSun';
import { BURIED_SHARE } from './buildingsMesh';
import { STREET_SURFACE_GLSL } from './streetSurface';
import { STUDIO_TONE_GLSL } from '../studioTone';

// Walls darken towards their foot (cheap ambient occlusion over the first 2.4 m); roofs and ground-less
// works (city walls, bridges: facadePosition.y = -10000) are left as they are.
export const BUILDING_NIGHT_GLSL = `
float baseOcclusion(vec3 normal,vec3 p){
  if(abs(normalize(normal).y)>.5||p.y<-1000.)return 1.;
  return mix(.88,1.,smoothstep(0.,1.1,p.y));
}
uniform int uNight;
${MOONLIGHT_GLSL}
${ROOF_PLANE_LIGHT_GLSL}
// Night: moonlight on every face; the mesh's own lit windows and doors (LIT_CLASS faces, p on the facade in metres)
// glow until they are no longer resolved (from .6 to 1.8 m per pixel). glow (0 to 1) is the light that falls on a wall
// around its lit door or window (wallGlow), over the wall's own colour.
vec3 buildingNight(vec3 color,vec3 p,bool lit,float glow){
  if(uNight==0)return color;
  vec3 moon=moonlight(color);
  if(uNight==2)return moon;
  float far=smoothstep(.6,1.8,length(fwidth(p)));
  if(lit)return mix(moon,vec3(1.,.66,.28),.95-.6*far);
  return moon+vec3(1.,.58,.24)*glow*(.7*color+.08);
}
// Underdark: no sky. The town's own lanterns light it (warm, dimmed by the darkness), its lit openings glow, and
// far buildings dissolve into the cave's darkness like the ground. uCave: on, light, fog start and end (m); uCaveEye: x, z, height.
uniform vec4 uCave; uniform vec3 uCaveEye;
vec3 buildingCave(vec3 color,vec3 p,bool lit,vec3 N){
  if(uCave.x<.5)return color;
  // No sky: roofs (faces turned up) get only the lanterns' side light, darker than the walls.
  color*=vec3(1.,.84,.66)*uCave.y*mix(1.,.5,smoothstep(.45,.8,normalize(N).y));
  if(lit&&uCave.x<1.5)color=mix(color,vec3(1.,.64,.28),.9*(1.-smoothstep(.45,1.2,length(fwidth(p)))));
  vec2 d=p.xz-uCaveEye.xy;
  return mix(color,vec3(.005,.005,.007),smoothstep(uCave.z,uCave.w,sqrt(dot(d,d)+uCaveEye.z*uCaveEye.z)));
}
`;
/** Procedural grain of roof covers and wall materials for the flat-colour program: only the material's own units
 * (course and column joints, the tone of each tile / slab / board / stone, fibres, clumps or stains at that scale), as
 * factors around 1 (zero mean) whose sum stays within about ±10 %, so a building keeps its flat colour and its own
 * light and shade. `cls` is the material class of the face (ROOF_CLASS, WALL_CLASS), `p` its position in metres
 * (x, height, z; sector-local), `fp` the metres one pixel covers on it: every unit term fades out before its unit
 * reaches about four pixels, and the weathering of the material takes over at the scale of the pixel (speckle for
 * fired clay and stone, streaks down the slope for straw, reed and shingles, along the boards for timber), so every
 * material keeps a grain of its own until a metre per pixel. */
export const BUILDING_GRAIN_GLSL = `
${GRAIN_HASH_GLSL}
float grainNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(grainHash(i),grainHash(i+vec2(1.,0.)),f.x),mix(grainHash(i+vec2(0.,1.)),grainHash(i+vec2(1.,1.)),f.x),f.y)*2.-1.;
}
float grainKeep(float wavelength,float fp){return 1.-smoothstep(.12,.3,fp/wavelength);}
// Dark band over the last share w of a cell, minus its mean.
float grainJoint(float f,float w){return smoothstep(1.-w,.98,f)-(.01+.5*w);}
vec3 materialGrain(vec3 color,float cls,vec3 N,vec3 p,float fp){
  // Past a metre per pixel no unit is resolved: far buildings pay nothing.
  if(cls<.5||fp>1.)return color;
  // Face coordinates in metres: x along the ridge or the wall; y down the slope of a pitched or flat face, up a
  // vertical one (walls, gables, the foot of a dome).
  float h=length(N.xz);
  vec2 d=vec2(1.,0.);
  if(h>.02)d=N.xz/h;
  vec2 q=vec2(dot(p.xz,vec2(-d.y,d.x)),p.y);
  if(N.y>.3)q.y=dot(p.xz,d)/N.y;
  // cw: one unit along and across the courses (m), then the width of the course and column joints as a share of it;
  // k: course joint, column joint, unit tone, soft term; run: scale (m) of the soft term along x and y; bond: shift of
  // every other course (broken bond), none where ribs, canes, seams or posts run through.
  int c=int(cls+.5);
  // A framed house stands on a plastered ground floor: its posts and braces begin at the storey above.
  if(c==20&&q.y<2.8)c=19;
  vec4 cw=vec4(.2,.4,.2,.12),k=vec4(.035,.012,.035,0.);vec2 run=vec2(1.);float bond=.5;                          // plain clay tiles: courses
  if(c==2){bond=0.;cw=vec4(.2,.4,.15,.35);k=vec4(.012,.035,.035,0.);}                                       // half-round tiles: ribs
  else if(c==3){bond=0.;cw=vec4(.2,.4,.12,.35);k=vec4(.006,.04,.012,0.);}                                   // glazed tiles: even ribs
  else if(c==4){cw=vec4(.25,.22,.15,.1);k=vec4(.03,.012,.02,0.);}                                   // slates
  else if(c==5){cw=vec4(.55,.4,.15,.1);k=vec4(.04,.03,.04,0.);}                                     // stone slabs, dressed courses
  else if(c==6){cw=vec4(.7,.7,.07,.07);k=vec4(.035,.035,.03,0.);}                                   // paved terrace
  else if(c==7){cw=vec4(.08,1.5,.12,.3);k=vec4(.02,0.,.03,.03);run=vec2(.12,1.2);}                  // straw thatch: strands, ledges
  else if(c==8){cw=vec4(.05,2.,.1,.3);k=vec4(.006,0.,.02,.015);run=vec2(.08,1.6);}                  // reed: fine, smooth
  else if(c==9){cw=vec4(.35,.8,.3,.2);k=vec4(.05,.012,.03,.02);run=vec2(.1,.5);}                    // palm fronds: shaggy rows
  else if(c==10){cw=vec4(.4,.4,.1,.1);k=vec4(0.,0.,0.,.05);run=vec2(.3);}                           // turf: clumps
  else if(c==11){cw=vec4(.14,.3,.2,.12);k=vec4(.035,.012,.04,0.);}                                  // shingles
  else if(c==12){cw=vec4(1.4,.8,.08,.06);k=vec4(.035,.03,.03,.012);run=vec2(.5,.07);}               // bark sheets
  else if(c==13){bond=0.;cw=vec4(.1,2.2,.05,.35);k=vec4(.012,.04,.02,0.);}                                  // split bamboo canes
  else if(c==14){cw=vec4(.9,.9,.1,.1);k=vec4(0.,0.,0.,.045);run=vec2(.5);}                          // earthen terrace: stains
  else if(c==15){cw=vec4(.9,.9,.1,.1);k=vec4(0.,0.,0.,.02);run=vec2(.6);}                           // lime, plaster domes
  else if(c==16){bond=0.;cw=vec4(.6,2.4,.03,.08);k=vec4(.02,.05,.012,0.);}                                  // lead, copper: seams, laps
  else if(c==17){bond=0.;cw=vec4(1.5,.8,.08,.05);k=vec4(.03,.025,0.,.012);run=vec2(.4);}                    // felt: strips, girth ropes
  else if(c==18){cw=vec4(1.4,1.3,.05,.05);k=vec4(.03,.03,.03,0.);}                                  // stitched hides
  else if(c==19){cw=vec4(.9,.9,.1,.1);k=vec4(0.,0.,0.,.025);run=vec2(.3,2.2);}                      // plaster wall: rain streaks
  else if(c==20){bond=0.;cw=vec4(1.2,2.8,.06,.11);k=vec4(.05,.05,0.,.012);run=vec2(.3,2.2);}                // timber frame: posts, rails
  else if(c==21){cw=vec4(2.4,.25,.18,.04);k=vec4(.035,.012,.03,.01);run=vec2(1.2,.06);}             // boards, logs
  else if(c==22){cw=vec4(.22,.075,.2,.1);k=vec4(.025,.01,.035,0.);}                                 // brick
  else if(c==23){cw=vec4(.5,.3,.15,.1);k=vec4(.04,.02,.04,0.);}                                     // stone courses
  else if(c==24){cw=vec4(.4,.14,.2,.1);k=vec4(.015,0.,.012,.03);run=vec2(.35,2.2);}                 // adobe, rammed earth: eroded
  else if(c==25){cw=vec4(.5,.9,.1,.1);k=vec4(0.,.012,.02,.03);run=vec2(.4);}                        // wattle and daub
  else if(c==26){bond=0.;cw=vec4(.1,2.2,.05,.35);k=vec4(.012,.04,.02,0.);}                                  // bamboo wall: upright canes
  else if(c==27){cw=vec4(.4,.3,.15,.1);k=vec4(.015,.01,.03,.02);run=vec2(.5);}                      // coral rag under lime
  else if(c==29){cw=vec4(.9,.45,.06,.05);k=vec4(.03,.02,.025,0.);}                                   // ashlar: large dressed courses
  else if(c==30){bond=0.;cw=vec4(1.2,2.6,.03,.03);k=vec4(.012,.012,.01,.03);run=vec2(.5,2.2);}       // concrete: formwork panels, stains
  else if(c==31){bond=0.;cw=vec4(1.5,3.2,.05,.06);k=vec4(.05,.05,.012,0.);}                          // glass: mullion grid
  // Weathering once the units are no longer resolved: w.x its strength, w.yz its stretch along and down the face.
  vec3 w=vec3(.035,1.,1.);                                                                               // fired clay, stone, earth, hides: speckle
  if(c==3||c==16||c==17)w=vec3(.014,1.,2.5);                                                             // glazed tiles, metal, felt: even
  else if(c==4||c==15||c==19||c==22)w=vec3(.02,1.,1.);                                                   // slate, lime, plaster, brick: little
  else if(c==7||c==9||c==11||c==24)w=vec3(.035,.4,2.5);                                                  // straw, fronds, shingles, eroded earth: streaks down
  else if(c==8||c==13||c==26)w=vec3(.02,.3,3.);                                                          // reed, canes: fine streaks down
  else if(c==10)w=vec3(.05,1.,1.);                                                                       // turf: clumps
  else if(c==12||c==21)w=vec3(.03,2.5,.4);                                                               // bark sheets, boards, logs: along
  else if(c==29)w=vec3(.02,1.,1.);                                                                       // ashlar: little
  else if(c==31)w=vec3(.008,1.,1.);                                                                      // glass: smooth
  // Course drift is continuous over a whole face. Keep the bed, ends and
  // individual stone tints on this one grid, including at the broken bond.
  bool masonry=c==22||c==23||c==27||c==29;
  float close=1.-smoothstep(.025,.105,fp);
  if(masonry&&close>0.){
    float rough=c==23||c==27?1.:.16;
    q+=close*rough*vec2(.054*grainNoise(q*vec2(1.7,3.8)),.016*grainNoise(q*2.7+11.));
  }
  float row=floor(q.y/cw.y);
  vec2 u=vec2(q.x/cw.x+bond*mod(row,2.),q.y/cw.y),f=fract(u);
  float keepRow=grainKeep(cw.y,fp),keepColumn=grainKeep(cw.x,fp),keepUnit=min(keepRow,keepColumn);
  float g=-k.x*grainJoint(f.y,cw.z)*keepRow-k.y*grainJoint(f.x,cw.w)*keepColumn;
  // Each noise takes four sine hashes. Skip only terms with zero weight after filtering.
  if(k.z*keepUnit>0.)g+=k.z*(grainHash(floor(u)+cls*17.)*2.-1.)*keepUnit;
  float keepSoft=grainKeep(min(run.x,run.y),fp);
  if(k.w*keepSoft>0.)g+=k.w*grainNoise(q/run+cls)*keepSoft;
  // Two octaves around six pixels, cross-faded: the tone of groups of units, as fine as the pixel at every distance.
  float weather=w.x*(1.-keepUnit)*(1.-smoothstep(.5,1.,fp));
  if(weather>0.){
    float level=log2(max(fp,.002)*6.),lo=floor(level);vec2 s=q/w.yz;
    g+=weather*mix(grainNoise(s*exp2(-lo)+cls*3.7),grainNoise(s*exp2(-lo-1.)+cls*9.1),level-lo);
  }
  // From the street, the joints of masonry and boards are plain to see, and the posts, rails and braces of a frame are dark.
  if((c>20&&c<24)||c==29)g*=1.+.9*(1.-smoothstep(.03,.15,fp));
  if(masonry&&close>0.&&keepUnit>0.){
    // Recessed mortar with an irregular arris. A cut at the top of a stone
    // exposes a sunward bevel, the underside remains in ambient shade.
    bool rough=c==23||c==27;
    float keepChip=grainKeep(.065,fp),chip=0.;
    if(keepChip>0.)chip=max(0.,grainNoise(q*19.)-.24)*keepChip;
    float radius=(c==22?.005:rough?.012:.007)+chip*(rough?.024:.008);
    vec2 edge=min(f,1.-f)*cw.xy;
    float dist=min(edge.x,edge.y),aa=max(.002,.38*fp);
    float joint=1.-smoothstep(radius-aa,radius+aa,dist);
    float lip=1.-smoothstep(0.,(rough?.017:.008)+aa,abs(dist-radius));
    vec3 sun=roofSunDirection();
    float side=edge.x<edge.y?dot(sun.xz,vec2(-d.y,d.x))*sign(f.x-.5):sun.y*sign(f.y-.5);
    float strength=close*keepUnit;
    g+=strength*(.12*side*lip-.22*joint+.013);
    // A trace of lime desaturates the joint between fired bricks.
    if(c==22)color=mix(color,vec3(dot(color,vec3(.3,.59,.11))),.52*strength*joint);
  }
  if(c==20&&fp<.5){
    // Braces come in mirrored pairs of bays, alike along a storey: one drawn at random in each bay read as a scribble.
    float brace=grainHash(vec2(floor(u.x*.125),row)+3.3),mirrored=mod(u.x,2.)<1.?f.x:1.-f.x;
    float slant=brace<.25?abs(mirrored-f.y):brace<.5?abs(1.-mirrored-f.y):1.;
    vec3 far=abs(vec3(f.x<.5?f.x:1.-f.x,f.y<.5?f.y:1.-f.y,slant))*vec3(cw.xy,.85*cw.x);
    vec3 beam=1.-smoothstep(vec3(.07)-.5*fp,vec3(.07)+.5*fp,far);
    color=mix(color,color*vec3(.47,.4,.34),.85*max(beam.x,max(beam.y,beam.z))*(1.-smoothstep(.12,.45,fp)));
  }
  return color*(1.+g);
}
`;
/** The joinery of a plain opening (buildingsMesh.ts `opening`), which is one rectangle: q runs from 0 to 1 over it, and past
 * both ends over open shutters. `paint` is the door's or the shutters' colour, or the frame's. rgb, then the share of glass. */
export const OPENING_GLSL = `
// The two tones of a drawn style (cityPalette.ts joineryTones) and the share of them.
uniform vec4 uJoineryInk; uniform vec3 uJoineryPaper;
float openingSpan(float x,float lo,float hi,float w){return smoothstep(lo-w,lo+w,x)*(1.-smoothstep(hi-w,hi+w,x));}
vec4 openingFront(vec3 paint,vec2 q,float style){
  vec2 w=max(.6*fwidth(q),vec2(.002));
  float bars=mod(floor(style*.5),4.),tone=mod(floor(style*.125),4.);
  vec3 dressed=tone<.5?vec3(.80,.75,.65):tone<1.5?vec3(.40,.31,.23):tone<2.5?vec3(.66,.61,.53):vec3(.55,.43,.31);
  if(mod(style,2.)>.5){
    // A leaf of planks with its two ledges, inside the frame.
    float at=q.x*5.,seam=openingSpan(abs(fract(at)-.5),-1.,.44,2.*w.x);
    vec3 leaf=paint*mix(1.,mix(.62,1.,seam),1.-smoothstep(.05,.2,w.x))*(.93+.14*grainHash(vec2(floor(at),style)));
    if(bars<2.)leaf*=1.-.22*max(openingSpan(q.y,.2,.27,w.y),openingSpan(q.y,.68,.75,w.y));
    return vec4(mix(dressed,leaf,openingSpan(q.x,.09,.91,w.x)*openingSpan(q.y,-1.,.945,w.y)),1.);
  }
  bool leaves=style>31.5;
  vec3 frame=leaves?dressed:paint;
  // Deep glass: the sky towards its head, the shade of the lintel over it.
  vec3 glass=mix(vec3(.15,.175,.19),vec3(.36,.42,.46),q.y*q.y)*mix(1.,.6,smoothstep(.78,.93,q.y));
  float cross_=bars<1.5?openingSpan(q.x,.475,.525,w.x):bars<2.5?max(openingSpan(q.x,.33,.37,w.x),openingSpan(q.x,.63,.67,w.x)):0.;
  float rail=bars<.5?openingSpan(q.y,.6,.64,w.y):bars>1.5?max(openingSpan(q.y,.35,.385,w.y),openingSpan(q.y,.645,.68,w.y)):0.;
  float pane=openingSpan(q.x,.1,.9,w.x)*openingSpan(q.y,.085,.925,w.y)*(1.-max(cross_,rail));
  vec3 rgb=mix(frame,glass,pane);
  if(leaves){
    float side=max(1.-smoothstep(-w.x,w.x,q.x),smoothstep(1.-w.x,1.+w.x,q.x));
    float slat=mix(1.,mix(.8,1.06,openingSpan(fract(q.y*9.),.2,1.,9.*w.y)),1.-smoothstep(.02,.06,w.y));
    vec3 leaf=paint*slat*mix(.7,1.,openingSpan(q.y,.03,.97,w.y));
    rgb=mix(rgb,leaf,side);pane*=1.-side;
  }
  return vec4(rgb,pane);
}
`;
/** What a flat-coloured face carries on the integer part of its channels (buildingsMesh.ts): `extra` x 1 to 15, its snow;
 * 16 to 31, its night light, with the place of the lit opening in y (along the wall) and z (height), in half metres. A
 * crafted face has no such channels (its colour is packed). */
export const FACE_EXTRA_GLSL = `
  extra=vec3(0.);
  if(houseLayer<.5){extra=floor(base*.5);base-=2.*extra;}`;
/** Snow of a roof face, over its cover. The mantle is one noise of the plan (5 m and 2.4 m, in metres of the block): it
 * runs on over ridges and hips, stays on its roof however the camera moves, and leaves the resolved scales before they
 * alias. The share the face holds (roofSnow.ts: whole on flat, shaded and cold roofs, thin on steep, sunlit and heated
 * ones) is bent by it, so a deep mantle only thins in places and a thin one breaks into patches. Needs BUILDING_GRAIN_GLSL. */
export const ROOF_SNOW_GLSL = `
// Light of the lit opening of a wall: a pool around it, widened with the pixel so a far one does not sparkle.
float wallGlow(vec3 extra,vec3 N,vec3 p,float height,float fp){
  if(extra.x<15.5||uNight!=1)return 0.;
  float h=length(N.xz);
  if(h<.1)return 0.;
  float along=mod(dot(p.xz,vec2(-N.z,N.x)/h)-.5*extra.y+15.75,32.)-16.;
  float rise=height-.5*extra.z,reach=1.5+min(fp,2.5);
  return (extra.x-16.)/15.*1.6*exp(-(along*along+rise*rise)/(reach*reach));
}
// Storeys of a modern town. A wall of level 11 or 12 is a house's, lit from afar; from 13 up it is a tall building's, whose
// windows are drawn here at any distance (the mesh leaves them out): bays and window shape are one draw per building (extra.y).
vec2 storeyBays(vec3 extra,float cls){return cls>30.5?vec2(1.7,3.2):vec2(2.5+.45*mod(floor(extra.y*.25),4.),3.2);}
vec2 storeyPane(vec3 extra,float cls,float height){
  if(cls>30.5)return vec2(.46,.44);
  if(height<3.2)return vec2(.42,.36);
  float shape=mod(extra.y,4.);
  return shape<1.?vec2(.51,.24):shape<2.?vec2(.2,.32):vec2(.3,.28);
}
vec2 storeyRoom(vec3 extra,float cls,vec3 N,vec3 p,float height){return vec2(dot(p.xz,vec2(-N.z,N.x)/length(N.xz)),height)/storeyBays(extra,cls);}
// 1 in a pane, its mean once the panes are under the pixel (z: how much they are resolved).
vec2 storeyShare(vec3 extra,float cls,vec2 room,float height,float fp){
  vec2 half_=storeyPane(extra,cls,height),soft_=max(vec2(.02),.6*fp/storeyBays(extra,cls)),f=abs(fract(room)-.5);
  vec2 inside=1.-smoothstep(half_-soft_*.5,half_+soft_*.5,f);
  float fine=1.-smoothstep(.9,2.4,fp);
  return vec2(mix(min(1.,4.*half_.x*half_.y),inside.x*inside.y,fine),fine);
}
vec3 storeyWindows(vec3 rgb,vec3 extra,float cls,vec3 N,vec3 p,float height,float fp){
  if(extra.x<28.5||length(N.xz)<.3)return rgb;
  vec2 room=storeyRoom(extra,cls,N,p,height),share=storeyShare(extra,cls,room,height,fp);
  float sky=mix(.45,grainHash(floor(room)+3.5),share.y);
  return mix(rgb,mix(vec3(.2,.26,.32),vec3(.5,.6,.67),.65*sky*sky),share.x*(cls>30.5?.55:.82));
}
// The same rooms at night: few are lit, more in some buildings and on some storeys. They fade before they are too small to
// be told apart, and leave an even glow without any grain: one strength and one tone for each side of a building, brighter
// at the street, so its volume reads from afar.
vec3 cityWindows(vec3 extra,float cls,vec3 N,vec3 p,float height,float fp){
  if(extra.x<26.5||uNight!=1||length(N.xz)<.3)return vec3(0.);
  float shown=extra.x>28.5?1.:smoothstep(.3,1.,fp);
  if(shown<=0.)return vec3(0.);
  vec2 room=storeyRoom(extra,cls,N,p,height),pane=storeyPane(extra,cls,10.);
  float people=grainHash(floor(extra.yx)+7.3),busy=mix(.07,.36,people*people),near=1.-smoothstep(.9,2.4,fp);
  vec3 warm=vec3(1.,.74,.42),cool=vec3(.78,.9,1.),light=mix(warm,cool,.25*step(.66,fract(people*17.)));
  light*=busy*min(1.,4.*pane.x*pane.y)*mix(1.3,3.4,smoothstep(4.,14.,fp))*mix(1.9,.45,smoothstep(0.,45.,height));
  if(near>0.){
    float draw=grainHash(floor(room)+.5),storey=.3+1.4*grainHash(vec2(floor(room.y),floor(extra.y))+1.7);
    vec3 lit=storeyShare(extra,cls,room,height,fp).x*step(1.-busy*storey,draw)*(.6+.4*fract(draw*31.))*mix(warm,cool,step(.62,fract(draw*7.13)));
    light=mix(light,lit,near);
  }
  return shown*(.72+.28*dot(normalize(N.xz),vec2(.8,.6)))*(.7+.06*(extra.x-26.))*light;
}
// Moonlit snow of a roof: lighter than the ground's, its facets apart by the light of the relief (north-west), a flat
// roof at 1.
float moonFacet(vec3 N){return 1.22*(.5+.8*max(dot(N,roofSunDirection()),0.));}
// The town palette's snow grade (cityBuildingPalette.ts roofSnowGrade): painted towns take their ground's softened snow.
// Unset (0) in a pass that knows no palette: Satellite's snow.
uniform vec3 uSnowGrade;
// rgb: the snow's own colour (shaded faces take the blue of the sky); a: its cover.
vec4 roofSnow(float extra,vec3 N,vec3 p,float fp){
  float drift=0.;
  if(fp<1.6)drift=.75*grainKeep(5.2,fp)*grainNoise(p.xz/5.2);
  if(fp<.72)drift+=.4*grainKeep(2.4,fp)*grainNoise(p.xz/2.4+17.3);
  float shade=clamp(uRoofSun.w>0.?(1.-buildingLight(N))*1.8:(N.x+N.z)*.72,0.,1.);
  vec3 grade=any(greaterThan(uSnowGrade,vec3(0.)))?uSnowGrade:vec3(1.);
  return vec4((vec3(.955,.965,.97)-shade*vec3(.18,.14,.09))*grade*(uNight==0?1.:moonFacet(N))*(1.+.12*drift),mix(.48*smoothstep(0.,.6,extra/15.),1.,smoothstep(.3,.66,extra/15.+.64*drift)));
}
`;
/** V1 roof edges, antialiased in pixels. The caller selects V1 with a uniform branch. */
export const ROOF_INK_GLSL = `
float roofInk(vec3 edge, vec3 gx, vec3 gy, float dpr, vec3 widthPx, float alpha, vec2 fade){
  vec3 ex=dFdx(edge),ey=dFdy(edge);
  vec3 edgePixel=sqrt(ex*ex+ey*ey);
  vec3 reach=widthPx*dpr;
  if(all(greaterThanEqual(edge,edgePixel*(reach+.5))))return 0.;
  vec3 d=edge/max(edgePixel,vec3(1.e-6));
  float mpp=sqrt(max(dot(gx.xz,gx.xz),dot(gy.xz,gy.xz)))*dpr;
  vec3 ink=1.-smoothstep(max(vec3(0.),reach-.5),reach+.5,d);
  return max(ink.x,max(ink.y,ink.z))*alpha*(1.-smoothstep(fade.x,fade.y,mpp));
}
`;
export const WORLD_BUILDING_VS = `#version 300 es
precision highp float;
precision highp int;
// Block-local x, height above the seat (m), block-local y; the normal in the 3D view's frame (x, up, y south) with the
// codes no look changes on its length (32: lit window, 33 and 34: side and top of a lot boundary strip, the side it lies
// on instead; 1024 x the crafted drawing layer); the colour slot (buildingsMesh.ts header); the terrain height under the
// building, metres as drawn at full relief.
layout(location=0) in vec4 vertex;
layout(location=1) in vec4 normalOrEnds;
layout(location=2) in vec4 paintOrHeights;
layout(location=4) in vec4 seatOrUv;
layout(location=5) in vec4 panel;
// The look table of the style on screen (buildingsLookTable.ts): per slot the colour, then snow + 16 x face code.
uniform highp sampler2D uLook;
// The selected building (buildingsLayer.ts highlight) and those hidden while they are shown open (conceal): their slots
// marked in a mask laid out as the look table, read only while there is one.
uniform highp sampler2D uSelection;
uniform bool uSelected;
uniform mat4 uProjection;
// Block origin relative to the target (x, y) and minus the target's height.
uniform vec4 uBlock; // w: local ground luma, or -1 without a sample
uniform vec3 uHouseInset; // world target x/y and whether the look table carries the inset
uniform vec4 uRoofSun;
uniform vec2 uPlanRoof; // plan strength and street-scale material simplification
flat out float planGrainFade;
uniform float uRise,uStand,uSeatScale;
uniform bool uTop;
uniform float uRoofInkDpr;
uniform vec3 uHouseShadow; // map x/y displacement and opacity
uniform bool uAuthoredRoofs;
// Lot boundary strips: CSS pixels per metre at a depth of one metre, pixels per metre between which they rise from the ground.
uniform vec3 uYard;
// Eye relative to the target.
uniform vec3 uEye;
out vec3 n; out vec3 base; out vec3 facadePosition; out vec3 grainPosition; flat out float materialClass; flat out float townGain; out float vDistance;
flat out float flatCoverDirection;
flat out float finishProfile; flat out float houseLayer; flat out vec3 extra;
out vec3 houseUv;
out vec3 roofEdge;
flat out int roofSeams;
out vec3 toCamera;
flat out vec2 houseAge;${WEAR_DECODE_GLSL}
void main(){
  vec3 position=vertex.xyz,normal=normalOrEnds.xyz,albedo=paintOrHeights.xyz;
  float seat=seatOrUv.x;
  // Ordinary positions have the implicit w=1. The shared facade strip has w=0 and
  // selects exact endpoints, elevations and paint channels from the instance.
  if(vertex.w==0.){
    vec2 corner=panel.z>0.?vertex.yx:vertex.xy;
    bool end=corner.x>0.,high=corner.y>0.;
    position.xz=end?normalOrEnds.zw:normalOrEnds.xy;
    position.y=high?paintOrHeights.y:paintOrHeights.x;
    normal=vec3(paintOrHeights.z,0.,paintOrHeights.w);
    albedo=vec3(end?seatOrUv.z:seatOrUv.x,high?seatOrUv.w:seatOrUv.y,panel.y);
    seat=panel.x;
  }
  seat*=uSeatScale;
  n=normalize(normal);
  float code=floor((length(normal)-1.)*32.+.5);
  houseLayer=floor(code/1024.);code-=houseLayer*1024.;
  finishProfile=floor(max(0.,houseLayer-1.)/512.);
  houseLayer-=finishProfile*512.;
  bool swatch=houseLayer>.5;
  houseUv=vec3(albedo.xy,albedo.z<0.?albedo.y:100.);
  // The face's paint in the look on screen: a crafted face holds its slot on z (negative under the eaves), any other on x.
  vec3 a=abs(albedo);
  float packedSlot=swatch?(albedo.z<0.?-albedo.z-1.:albedo.z):a.x;
  int slot=int(packedSlot);
  ivec2 address=ivec2(slot&1023,slot>>10);
  vec4 ink=texelFetch(uLook,address,0);
  if(ink.a<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  houseAge=takeWear(ink.a);
  if(uTop)houseAge.x=-1.;
  // 16384 over the code: the look leaves this face's edges bare (buildingsMesh.ts BARE_EDGES).
  bool bare=ink.a>=16384.;
  if(bare)ink.a-=16384.;
  // Inspect the sign bits directly so zero channels can carry a negative zero. Crafted faces use the slot fraction.
  int inkSides=int(fract(packedSlot)*8.);
  roofEdge=uRoofInkDpr<=0.||bare?vec3(1.):swatch?vec3(equal(ivec3(inkSides)&ivec3(1,2,4),ivec3(0))):vec3(greaterThanEqual(floatBitsToInt(albedo),ivec3(0)));
  flatCoverDirection=swatch?0.:a.z;
  base=ink.rgb;
  // The selection's red (selectionOverlay.ts) over the faces of the selected building.
  if(uSelected){
    float mark=texelFetch(uSelection,ivec2(slot&1023,slot>>10),0).r;
    if(mark>.75)base=mix(base,vec3(.9,.17,.21),.55);
    else if(mark>.25){gl_Position=vec4(2.,2.,2.,1.);return;}
  }
  // The table's code (buildingsMesh.ts faceCode: the material class, plus 64 x the grain gain in sixteenths of a face the
  // town look painted) unless the face has its own. Block-local metres keep the grain's hashes exact.
  float lookCode=floor(ink.a/16.);
  // Lot masonry, boards and wattle carry a grain class directly. House
  // classes come from the look table below.
  // Explicit class 17 on a yard face denotes foliage. Decode before
  // fetching roof classes from the look table, which also uses 17.
  bool hedge=!swatch&&code==17.;
  if(hedge)code=0.;
  bool lotGrain=!swatch&&code>20.5&&code<25.5;
  if(code<.5)code=lookCode;
  // extra: the snow (1 to 15) of the table, or the night light of a wall (16 to 31) with the place of its lit opening.
  float glow=mod(a.y,32.);
  extra=!swatch&&glow>15.5?vec3(glow,floor(a.y/32.),a.z):vec3(ink.a-16.*lookCode,0.,0.);
  if(swatch&&extra.x>.5)houseLayer=0.;
  // A plain opening: its style and its place on the rectangle (buildingsMesh.ts, opening), in the looks that draw it.
  bool opening=!swatch&&glow<15.5&&a.z>63.5;
  if(opening){
    float style=a.z-64.,leaf=style>31.5?${LEAF_SHARE.toFixed(3)}:0.;
    extra=vec3(0.,0.,lookCode>.5?a.z:0.);
    houseUv=vec3(fract(a.x)>.25?1.+leaf:-leaf,a.y-1.,100.);
    flatCoverDirection=0.;
    if(code<31.5)code=0.;
  }
  float painted=floor(code/64.);
  materialClass=code-64.*painted;townGain=painted/15.;
  bool roof=materialClass>=35.;
  // Negative seam codes use the plain outline. -2 identifies a textured
  // roof so that plan lighting never changes wall finishes or the grove.
  roofSeams=roof?(swatch?-2:(int(a.y)&7)):-1;
  if(roof)materialClass-=35.;
  if(roof&&uAuthoredRoofs)townGain=max(townGain,.001);
  vec3 place=position;
  if(uHouseInset.z>0.){
    vec3 inset=texelFetch(uLook,address+ivec2(1024,0),0).xyz;
    place.xz+=(inset.xy-(uHouseInset.xy+uBlock.xy+place.xz))*inset.z;
  }
  if(uHouseShadow.z>0.){
    vec2 p=uBlock.xy+place.xz+uHouseShadow.xy*clamp(.83+.024*place.y,.83,1.14);
    gl_Position=roof&&n.y>.05?uProjection*vec4(p,(seat+.18)*uRise+uBlock.z,1.):vec4(2.,2.,2.,1.);
    if(uTop&&roof&&n.y>.05)gl_Position.z=clamp(-seat*.00001,-.95,.95);
    return;
  }
  planGrainFade=hedge?-2.:lotGrain?-1.:0.;
  if(roof&&n.y>.05&&uPlanRoof.x>0.){
    // A gently sloped luma adjustment keeps the order of light and dark pans.
    float luma=dot(base,vec3(.30,.59,.11));
    float nearGround=uBlock.w<0.?0.:1.-smoothstep(0.,.24,abs(luma-uBlock.w));
    // Favour a dark mass on a pale ground at equal luma, a pale one on dark ground.
    float split=mix(-.035,.035,smoothstep(.23,.43,uBlock.w));
    float shift=mix(-.09,.09,smoothstep(split-.035,split+.035,luma-uBlock.w))*nearGround;
    float pan=uRoofSun.w>0.?(uRoofSun.w-1.)*dot(n.xz,uRoofSun.xz):dot(n.xz,vec2(-.89,-.46));
    base=clamp(base*(1.+.23*uPlanRoof.x*pan)+uPlanRoof.x*shift,0.,1.);
    planGrainFade=.55*uPlanRoof.x*uPlanRoof.y;
  }
  if(materialClass>32.5){
    // Let distant parcel lines fall below a pixel, then sink before the block is left out.
    float pixels=uYard.x/max((uProjection*vec4(uBlock.xy+place.xz,seat*uRise+place.y*uStand+uBlock.z,1.)).w,1.);
    float stand=smoothstep(uYard.y,uYard.z,pixels);
    place.xz+=n.xz*(stand*clamp(.22/pixels-.1,0.,.42));
    place.y*=stand;
    n=materialClass>33.5?vec3(0.,1.,0.):n;
    materialClass=0.;
  }
  grainPosition=place;facadePosition=place;
  if(position.y<0.&&position.y>-.03)grainPosition.y/=${BURIED_SHARE};
  vec3 world=vec3(uBlock.xy+place.xz,seat*uRise+place.y*uStand+uBlock.z);
  vDistance=length(world-uEye);
  toCamera=(uEye-world).xzy;
  gl_Position=uProjection*vec4(world,1.);
  // Orthographic plan pixels ignore height; the depth buffer still chooses the uppermost roof.
  if(uTop) gl_Position.z=clamp(-(seat+place.y)*.00001,-.95,.95);
  // Lying flat among standing trees (treesLayer.ts LEAST_STAND), a gate's roof, its vault and the wall walk would share one depth: it is read as if they stood a little.
  else if(uStand<${HOUSE_PLAN_LIFT}){
    vec4 lifted=uProjection*vec4(world.xy,world.z+place.y*(${HOUSE_PLAN_LIFT}-uStand),1.);
    gl_Position.z=lifted.z/lifted.w*gl_Position.w;
  }
}`;

// Fallback for distant houses and low incidence. All distances in metres
// except joinery, which already carries its own normalised aperture chart.
const nearLight = (studio: boolean): string => `
float daylightGain(){
  ${studio ? 'if(uStudio.x>0.)return 1.;' : ''}
  return uRoofSun.w>0. ? clamp(uRoofSun.w-1.,0.,1.) : 1.;
}
vec3 nearDaylight(vec3 face,vec3 detail,float incidence,float fp){
  float gain=daylightGain();
  // Subtle cool sky on raised faces, warm reflected ground light below.
  float up=clamp(.5+.5*detail.y,0.,1.);
  vec3 fill=mix(vec3(1.055,.99,.915),vec3(.975,1.005,1.05),up);
  float occlusion=0.;
  float shade=0.;
  // The mesh tags wall charts beneath actual eaves. Ignore gables, bare
  // parapets, roofs and untagged faces. Use a nominal 30 cm projection.
  float depth=houseUv.z;
  if(depth>=0. && depth<1.6 && abs(face.y)<.5){
    occlusion=.115*(1.-smoothstep(.0,.54,depth));
    float reach=min(1.32,.30*max(light.y,0.)/max(.18,incidence));
    float width=.055+1.6*fp;
    shade=.27*smoothstep(.02,.38,incidence)*smoothstep(.0,.15,light.y)
              *(1.-smoothstep(reach-width,reach+width,depth));
  }
  return mix(vec3(1.),fill*(1.-occlusion-shade),gain);
}
float openingShade(vec2 q,vec3 face,float fp,float weight){
  // Panels outside the jambs are shutters. Only shade the recess.
  if(q.x<=.0 || q.x>=1.)return 1.;
  vec3 sun=roofSunDirection();
  float side=dot(sun,vec3(-face.z,0.,face.x));
  float jamb=side>0.?1.-q.x:q.x;
  float edge=min(1.-q.y,min(q.x,1.-q.x));
  float width=.025+fp;
  float ao=1.-smoothstep(.0,.135+width,edge);
  float shadow=1.-smoothstep(-width,width,min(jamb-.12*abs(side),1.-q.y-.14*max(sun.y,0.)));
  return 1.-weight*daylightGain()*(.13*ao+.18*shadow*smoothstep(.02,.42,dot(face,sun)));
}
`;

// The shared fragment also links against a vertex stage without the
// inspection camera. Only the building layer can request the close variant.
// `studio`: with the optional studio lighting (studioLight.ts), whose strength is uStudio.x.
const buildingFragment = (inspection: boolean, studio = false): string => `#version 300 es
precision highp float;
precision highp int;
in vec3 n; in vec3 base; in vec3 facadePosition; in vec3 grainPosition; flat in float materialClass; flat in float townGain; in float vDistance;
flat in float flatCoverDirection;
flat in float finishProfile; flat in float houseLayer; flat in vec3 extra;
in vec3 houseUv;
flat in float planGrainFade;
in vec3 roofEdge; flat in int roofSeams;
uniform float uRoofInkDpr; uniform vec4 uRoofInk; uniform vec3 uRoofInkWidth;
uniform vec3 uHouseShadow;
flat in vec2 houseAge;
// Haze distance (m) and share; haze colour.
uniform vec2 uAir;
uniform vec3 uHaze;
out vec4 color;
${BUILDING_NIGHT_GLSL}
${BUILDING_GRAIN_GLSL}
${WALL_WEAR_GLSL}
${HOUSE_WEAR_GLSL}
${OPENING_GLSL}
${ROOF_SNOW_GLSL}
${COVER_GRAIN_GLSL}
${
  inspection
    ? `
#define HOUSE_CLOSE_INSPECTION
in vec3 toCamera;
uniform highp sampler2D uSunDepth;
uniform mat4 uSunClip;
uniform mat4 uProjection;
uniform vec2 uScreenSize;
uniform vec3 uEye;
uniform vec2 uDepthGain; // sunlight, ambient occlusion
uniform bool uTop;
uniform vec4 uEffects;
float localSun(vec3 normal){
  vec3 world=uEye-toCamera.xzy;
  vec3 q=(uSunClip*vec4(world+normal.xzy*.035,1.)).xyz*.5+.5;
  float edge=max(abs(q.x-.5),abs(q.y-.5));
  if(edge>=.495 || q.z<=0. || q.z>=1.)return 1.;
  // The light map only spans the nearby streets. Fade the edge and
  // filter the depth comparisons, never the depths themselves.
  vec2 texels=vec2(textureSize(uSunDepth,0));
  vec2 p=q.xy*texels-.5, f=fract(p);
  ivec2 uv=ivec2(floor(p));
  float z=q.z-.00015;
  vec4 lit=step(vec4(z),vec4(texelFetch(uSunDepth,uv,0).r,
      texelFetch(uSunDepth,uv+ivec2(1,0),0).r,
      texelFetch(uSunDepth,uv+ivec2(0,1),0).r,
      texelFetch(uSunDepth,uv+ivec2(1,1),0).r));
  float blocked=1.-mix(mix(lit.x,lit.y,f.x),mix(lit.z,lit.w,f.x),f.y);
  return 1.-blocked*(1.-smoothstep(.38,.495,edge));
}
vec3 eye, light;
bool premium=false, ultra=false, modernStudio=false, medina=false;
float exposure=.38;
${CLOSE_MATERIAL_STATE}
`
    : ''
}
${HOUSE_SURFACE_GLSL}
${STREET_SURFACE_GLSL}
${inspection ? CLOSE_MATERIAL_GLSL + CLOSE_LIGHT_GLSL + (studio ? STUDIO_TONE_GLSL + 'uniform vec4 uStudio;' : '') + nearLight(studio) : ''}
${ROOF_INK_GLSL}
// One leaf in a jittered cell. The two sides of the midrib face different ways.
// Block-local coordinates stay fixed on a hedge when the eye turns.
float hedgeLeaf(vec2 coord,float footprint){
  vec3 seed=fract(floor(coord).xyx*vec3(.1031,.11369,.13787));
  seed+=dot(seed,seed.yzx+19.19);
  vec3 r=fract((seed.xxy+seed.yzz)*seed.zyx);
  vec2 q=fract(coord)-.5-.29*(r.xy-.5);
  vec2 axis=normalize(vec2(r.z-.5,.035+.3*r.x));
  vec2 local=vec2(dot(q,axis),dot(q,vec2(axis.y,-axis.x)));
  vec2 d=local*vec2(2.4+.88*r.y,4.2+1.9*r.x);
  float aa=clamp(footprint*4.,.065,.8);
  float blade=1.-smoothstep(.85-aa,1.+aa,dot(d,d)+.47*abs(d.x));
  float fold=smoothstep(-aa,aa,d.y);
  // Neighbouring leaves can catch light or face into the bush. A bright
  // centre in every cell reads as rows of dots on a long side.
  return blade*(.74*r.z+.28*fold+.16*d.x-.44);
}
vec3 hedgeFoliage(vec3 paint,vec3 p,vec3 normal,float fp){
  // Two oblique cuts through the same bush avoid a change of projection at
  // the shoulders. Vary broad clumps first, then resolve overlapping leaves.
  vec2 a=vec2(.83*p.x+.56*p.z,p.y+.27*p.z);
  vec2 b=vec2(.83*p.z-.56*p.x,p.y-.33*p.x);
  float crown=grainNoise(a*3.3)+.72*grainNoise(b*5.2);
  float keepBuds=grainKeep(.105,fp),buds=0.;
  if(keepBuds>0.)buds=grainNoise((a+b)*7.3)*keepBuds;
  float light=.98+.25*crown+.28*buds;
  float warm=.06*crown+.04*buds;
  if(fp<.033){
    float keep=1.-smoothstep(.008,.033,fp);
    // Fade a projection as it turns edge-on. Its elongated specks used
    // to read as bright parallel streaks down the sides of long hedges.
    float wa=abs(dot(normal,vec3(-.56,-.224,.83))),wb=abs(dot(normal,vec3(-.83,-.274,-.56)));
    vec2 bend=vec2(.62*buds+.36*crown,.55*crown-.31*buds);
    vec2 q=a*12.7+bend,r=b*13.3-bend.yx;
    mat2 turn=mat2(.8,.6,-.6,.8);
    float leaf=hedgeLeaf(q,fp*12.7)+.8*hedgeLeaf(turn*q*1.41+4.3,fp*18.);
    float fine=hedgeLeaf(r,fp*13.3)+.8*hedgeLeaf(turn*r*1.47+11.,fp*19.5);
    float spray=mix(leaf,fine,wb/max(wa+wb,.0000001));
    light+=keep*(.85*spray+.19*grainNoise((a-b)*19.+bend));
    warm+=keep*.09*spray;
  }
  // Cooler recessed twigs, warm tips and a darker root zone.
  return paint*vec3(.92+warm,1.+.23*warm,1.09-.72*warm)*light*mix(.84,1.,smoothstep(.04,.94,p.y));
}
void main(){
  ${inspection ? 'if(uHouseShadow.z<0.){color=vec4(0.);return;}' : ''}
  if(uHouseShadow.z>0.){
    color=vec4(uHouseShadow.z*vec3(.13,.11,.08),uHouseShadow.z);
    return;
  }
  vec3 N=normalize(n);
  vec3 gx=dFdx(grainPosition),gy=dFdy(grainPosition);
  float fp=length(abs(gx)+abs(gy));
  // Class 32 marks a lit window (no grain of its own).
  bool lit=materialClass>31.5;float cls=lit?0.:materialClass;
  bool front=houseLayer<.5&&extra.z>63.5&&extra.x<.5;
  vec3 rgb;
  // The crafted drawing of a face, once its layer is loaded. Before that, and in the details without drawings, the plain
  // grain takes the same chart: its courses lie where the drawing's do.
  bool drawn=houseLayer>.5&&mod(houseLayer-1.,${HOUSE_TILE_LAYERS}.)<uHouseSurfaceReady;
  vec2 chartStep=abs(dFdx(houseUv.xy))+abs(dFdy(houseUv.xy));
  ${
    inspection
      ? `
  float litSun=uDepthGain.x>0. && vDistance<185. ? mix(1.,localSun(N),uDepthGain.x) : 1.;
  float ambient=1., studio=0.;
  if(uDepthGain.y>0. && fp<.115 && vDistance<160.){
    float w=(1.-smoothstep(.062,.115,fp))*(1.-smoothstep(80.,160.,vDistance));
    ambient=mix(1.,ambientVisibility(N.xzy,-toCamera.xzy,uProjection,gl_FragCoord.xy/uScreenSize),w*uDepthGain.y);
  }`
      : ''
  }
  ${
    studio
      ? `vec3 studioLight=vec3(1.),studioGleam=vec3(0.);
  bool studioModern=false;
  if(uStudio.x>0.){
    // Every face takes the sun and the sky; a close material below brings its own relief and gloss.
    float fashion=mod(finishProfile,4.);
    if(houseLayer>.5&&fashion==2.)studioModern=true;
    if(cls>29.5)studioModern=true;
    if(cls==16.)studioModern=true;
    vec3 none;
    lightAmounts(N,vec3(0.,1.,0.),roofSunDirection(),dot(N,roofSunDirection()),litSun,ambient,0.,1.,false,studioModern,0.,studioLight,none);
  }`
      : ''
  }
  if(planGrainFade< -1.5&&fp<.14)rgb=hedgeFoliage(base,grainPosition,N,fp);
  else ${
    inspection
      ? `
  // Keep the map's own daylight, weather, shadows and fog. Stop paying for
  // inspection below the point where individual courses cease to resolve.
  if(!uTop && drawn && fp<.16 && vDistance<290. && uCave.x<.5){
    float weight=(1.-smoothstep(.08,.16,fp))*(1.-smoothstep(160.,290.,vDistance));
    premium=true; ultra=uEffects.y>.5 && weight>.5;
    float tradition=mod(finishProfile,4.);
    medina=uEffects.w>.5 && tradition==1.;
    exposure=uEffects.z<.5 ? -2. : (finishProfile>=4. ? .94 : .38);
    light=normalize(roofSunDirection());
    eye=grainPosition+toCamera;
    reliefNormal=N;
    // Apart from the flag, as in closeSurface.
    bool panel=cls==16. || cls==30. || cls==31.;
    modernStudio=uEffects.w>.5 && (tradition==2. || panel);
    vec3 surface=closeSurface(base,houseLayer,N,grainPosition,houseUv,int(cls+.5),fp);
    if(uEffects.y<.5){reliefNormal=N;cavity=1.;}
    float incidence=dot(light,N),bump=dot(light,reliefNormal);
    float relief=clamp(1.+.45*(bump-incidence),.6,1.35);
    vec3 rich=pow(max(surface,vec3(0.)),vec3(1./2.2))*cavity*relief;
    if(uNight==0 && uEffects.x>.5${studio ? ' && uStudio.x<=0.' : ''}){
      rich*=nearDaylight(N,reliefNormal,incidence,fp);
      // The map keeps its sun angle, sky strength and haze. The BRDF,
      // material cavities, reflected light and highlights match HouseView.
      studio=weight*daylightGain();
      vec3 inspected=inspectionLight(surface,reliefNormal,normalize(toCamera),light,litSun,max(0.,bump),ambient,vec2(0.),cls==16.,grainPosition);
      rich=mix(rich,pow(inspected,vec3(1./2.2)),daylightGain());
    }
${
  studio
    ? `    if(uStudio.x>0.){
      // Pigment alone here: light and tone curve come once, at the end.
      vec3 near,shine;
      lightAmounts(reliefNormal,normalize(toCamera),light,bump,litSun,ambient,gloss,cavity,cls==16.,modernStudio,.09*wearNoise(grainPosition.xy*4.),near,shine);
      studioLight=mix(studioLight,near,weight);
      studioGleam=shine*weight;
      rich=pow(max(surface,vec3(0.)),vec3(1./2.2));
    }
`
    : ''
}    rgb=rich;
    if(weight<1.){
      ultra=false; premium=false;
      rgb=mix(craftedSurface(base,houseLayer,N,grainPosition,houseUv,cls,fp),rich,weight);
    }
  }else`
      : ''
  }
  if(drawn)rgb=craftedSurface(base,houseLayer,N,grainPosition,houseUv,cls,fp);
  else if(houseLayer>.5&&cls>.5&&townGain<=0.)rgb=materialGrain(base,cls,vec3(0.,0.,1.),vec3(-(cls==21.?houseUv.yx:houseUv.xy),0.),length(chartStep));
  else if(townGain>0.&&cls>.5&&cls<18.5)rgb=coverGrainMarks(base,cls,N,grainPosition,townGain,flatCoverDirection);
  else rgb=materialGrain(base,cls,N,grainPosition,fp);
  if(planGrainFade> -1.5 && !drawn && !front && fp<.14 && cls>.5 && cls<30.5) rgb=streetSurface(rgb,base,int(cls+.5),N,grainPosition,fp,false,townGain,flatCoverDirection);
  // In a straight-down view the close swatch replaces the pan colour
  // without the sky fill of the inspection pass. Keep the pigment and
  // soften deep joints before snow and ink. Fade out as the map tilts.
  if(roofSeams==-2 && houseLayer>.5 && N.y>.05 && uAir.y<1. && uNight==0 && uCave.x<.5){
    float resolved=(1.-smoothstep(.18,.48,fp))*(1.-uAir.y);
    vec3 fill=.34*base*(1.-base);
    rgb+=resolved*(fill+.48*max(base-rgb,vec3(0.)));
  }
  rgb=mix(rgb,base,planGrainFade<0.?smoothstep(.035,.14,fp):planGrainFade);
  // A drawn style keeps its walls clean, and Low its walls plain.
  if(townGain<=0.&&planGrainFade>=0.&&!front&&houseAge.y<${PLAIN_WEAR - 0.5}&&uJoineryInk.a<.5&&uCave.x<.5)rgb=wallWear(rgb,cls,N,grainPosition,facadePosition.y,fp);
  // Its age, where the style does not draw in ink; lying flat, the map keeps its plain roofs.
  if(houseAge.x>=0.&&uJoineryInk.a<.5&&fp<2.5)rgb=mix(rgb,houseWeathering(rgb,base,cls,N,grainPosition,houseUv.z<0.?100.:houseUv.z,fp,houseAge),uAir.y*(1.-smoothstep(1.2,2.5,fp)));
  if(front){vec4 opening=openingFront(base,houseUv.xy,extra.z-64.);rgb=mix(opening.rgb,mix(uJoineryInk.rgb,uJoineryPaper,min(1.,1.15*dot(opening.rgb,vec3(.3,.59,.11)))),uJoineryInk.a);lit=lit&&opening.a>.5;}
  ${
    inspection
      ? `
  if(!uTop && uEffects.x>.5 && front && uNight==0 && uCave.x<.5 && fp<.16 && vDistance<290.){
    float closeWeight=(1.-smoothstep(.08,.16,fp))*(1.-smoothstep(160.,290.,vDistance));
    rgb*=openingShade(houseUv.xy,N,fp,closeWeight);
  }`
      : ''
  }
  if(uCave.x<.5)rgb=storeyWindows(rgb,extra,cls,N,grainPosition,facadePosition.y,fp);
  // Snow over the cover, in the light the cover is in: a face the town look painted carries its night already.
  if(extra.x>.5&&extra.x<15.5&&uCave.x<.5){
    vec4 snow=roofSnow(extra.x,N,grainPosition,fp);
    rgb=mix(rgb,townGain>0.&&uNight!=0?moonlight(snow.rgb):snow.rgb,snow.a);
  }
${studio ? '  vec3 pigment=rgb;\n' : ''}  // The town look already includes slope light and ambience on faces it paints.
  if(townGain<=0.&&uCave.x>.5){
    // Underdark: no sky. The town's lanterns light the walls (warm, dimmed by the darkness), roofs get their side
    // light only, and the lit openings glow while they are resolved.
    rgb*=baseOcclusion(n,facadePosition)*vec3(1.,.84,.66)*uCave.y*mix(1.,.5,smoothstep(.45,.8,N.y));
    if(lit&&uCave.x<1.5)rgb=mix(rgb,vec3(1.,.64,.28),.9*(1.-smoothstep(.45,1.2,length(fwidth(facadePosition)))));
  }else if(townGain<=0.){
    float light=buildingLight(N);
    if(planGrainFade< -1.5)light=mix(light,.87,.62*(1.-smoothstep(.035,.14,fp)));
    ${inspection ? 'light=mix(light,1.,studio);' : ''}
    rgb=buildingNight(rgb*light*baseOcclusion(n,facadePosition),facadePosition,lit,wallGlow(extra,N,grainPosition,facadePosition.y,fp))+cityWindows(extra,cls,N,grainPosition,facadePosition.y,fp);
  }
  ${
    inspection
      ? `
  // Joinery and trim have no surface layer but still receive contact light.
  float shade=.39*(1.-litSun)*daylightGain()*smoothstep(.02,.35,dot(N,roofSunDirection()));
  rgb*=mix((1.-shade)*mix(.48,1.,ambient),1.,studio);
  ${
    studio
      ? `// The studio light over the finished pigment, then its tone curve: nowhere else. A face the town look painted has its light already.
  if(uStudio.x>0.&&townGain<=0.)rgb=studioDisplay(pow(max(pigment,vec3(0.)),vec3(2.2))*studioLight*pow(baseOcclusion(n,facadePosition),2.2)+studioGleam,studioModern);`
      : ''
  }`
      : ''
  }
  if(uRoofInkDpr>0.){
    if(uRoofInk.a>0.){
      vec3 widths=roofSeams<0?vec3(uRoofInkWidth.x):mix(vec3(uRoofInkWidth.y),vec3(uRoofInkWidth.z),notEqual(ivec3(roofSeams)&ivec3(1,2,4),ivec3(0)));
      // The cartographic outlines still read at the scale of a town.
      rgb=mix(rgb,uRoofInk.rgb,roofInk(roofEdge,gx,gy,uRoofInkDpr,widths,uRoofInk.a,vec2(3.,7.)));
    }else rgb*=1.-roofInk(roofEdge,gx,gy,uRoofInkDpr,vec3(.32),.38,vec2(1.5,4.));
  }
  // The far town dissolves into the cave's darkness as the ground does (uHaze is that darkness then), else into the haze.
  float haze=uCave.x>.5?smoothstep(uCave.z,uCave.w,vDistance)*uAir.y:min(.62,1.-exp(-pow(vDistance/uAir.x,2.)*.11))*uAir.y;
  color=vec4(mix(rgb,uHaze,haze),1.);
}`;

// Keep the ordinary fragment for shared layers and non-pilot builds.
export const WORLD_BUILDING_FS = buildingFragment(false);
export const WORLD_HOUSE_FS = buildingFragment(true);
/** The close variant with the optional studio lighting. */
export const WORLD_STUDIO_FS = buildingFragment(true, true);
