import forestFrame from './forestFrame.glsl?raw';
import looks from './forest/looks.json';
import { BODY_LIGHT, LOOK_FS, LOOK_VS } from './forestLooks';
import { appendSprays, FOREST_LIMBS, FOREST_SPRAYS, SPRAY_VS } from './forestSprays';
import { SHAPE_GLSL, speciesId, STRETCH, TALL_GLSL, TREE_SPECIES } from '../vegetation/species';

/**
 * A tree seen whole is one picture turned to the eye (forestLooks.ts). The two closest levels carry a separate tapered, rooted bole, the
 * nearest one the boughs and the sprays (scripts/bake_forest_species.mjs).
 */
function forestMesh(sides: number, rings: number, limbs = 0, sprays = 0) {
  const vertices: number[] = [],
    indices: number[] = [];
  for (let i = 0; i < 3; i++) {
    const start = vertices.length / 4;
    // The first quad holds the picture. All three can instead carry the established six-triangle
    // orchard proxy. Mixed blocks need no sorting or extra draw calls.
    const first = [0, 4, 6][i];
    for (let k = 0; k < 4; k++) vertices.push(first + k, 10 + i, k % 2, k >> 1);
    indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
  }
  for (let j = 0; j < rings; j++) {
    const base = vertices.length / 4;
    for (let i = 0; i < sides; i++) {
      const t = (2 * Math.PI * i) / sides;
      vertices.push(-9, 24 + j / (rings - 1), Math.cos(t), Math.sin(t));
      if (!j) continue;
      const a = base + i,
        b = base + ((i + 1) % sides);
      indices.push(a - sides, b - sides, a, b - sides, b, a);
    }
  }
  appendSprays(vertices, indices, limbs, sprays);
  return { segments: 0, vertices, indices };
}

/** Close, middle and far pictures, and the mesh of the nearest trees, with the boughs and sprays. */
export const FOREST_MESHES = [forestMesh(8, 5), forestMesh(4, 3), forestMesh(0, 0), forestMesh(8, 7, FOREST_LIMBS, FOREST_SPRAYS)];
export const FOREST_NEAR = 3;

export const FOREST_VS = `
${SHAPE_GLSL}
${forestFrame}
uniform vec2 uSpray; // CSS pixels of height at which the sprays replace the pictures, below 0 where another pass draws the pictures; 1 in the draw of the near trees
${LOOK_VS}
#ifdef SHEET_TREES
${BODY_LIGHT}
${SPRAY_VS}
#endif
// Wood inside a crown stands in deep shade among leaves (scripts/forest_picture.mjs does the same with the pictures).
// How far behind itself the wood inside a crown is drawn: behind the whole picture while the sprays still open, then only among them.
float behindLeaves(float radius,float sprayed){return radius*mix(1.6,${looks.behind.toFixed(2)},smoothstep(.55,1.,sprayed));}
vec3 innerWood(vec3 wood,int species,float rise,int flags,float seed){
  vec2 body=SPECIES_CROWN[species];
  float inside=SPECIES_HIDE[species]*smoothstep(0.,.6,(1.94*rise-.97-body.x+body.y)/body.y);
  return mix(wood,.5*seasonColour(treeColor.rgb,flags,seed/6.2831853,0.)*SPECIES_TINT[species],inside);
}
void standTree(vec3 root,float h,float r,bool needle,int flags){
  if(uSpray.x<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  float seed=treeShape.w;
  vec2 phase=vec2(cos(seed),sin(seed));
  mat2 turn=mat2(phase.x,phase.y,-phase.y,phase.x);
  float variant=fract(seed*3.77);
  // The number of the species stands for its row; the sheet of the zone places it (uSpeciesRow).
  int species=flags>>8;
  float row=float(species),span=forestSpan(seed,species),radius=span*r;
  // Open-grown trees can inherit a wide planting cell from a tall stand.
  // Keep the frame broad but never squash a full scaffold into a thin disk.
  // The distant canopy borrows area from neighbours, never their height.
  h=clamp(h,${STRETCH[0].toFixed(2)}*SPECIES_RATIO[species]*radius,${STRETCH[1].toFixed(2)}*SPECIES_RATIO[species]*radius);
  float height=h*uRelief.y;
  float marker=meshVertex.y;
  float width=SPECIES_GIRTH[species]*h;
  vec3 wood=SPECIES_BARK[species];
  // A stem among its neighbours stands in their shade: how short its crown is for its species says how close they are.
  float shade=mix(.5,1.,smoothstep(.64,.9,treeShape.y/max(.01,treeShape.x)/min(1.,SPECIES_CROWN[species].y/.97)));
  crownCentre=root+vec3(0.,0.,height*.5);
  crownRotation=vec3(phase,seed*13.);
  float metres=length(crownCentre-eye);
  float fog=min(.62,1.-exp(-.11*metres*metres/(fogDistance*fogDistance)));
  vec3 air=uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88);
  vec3 night=uNight==1?vec3(.149,.196,.31):vec3(1.);
  vec3 pos;
  float pixels=treeShape.x*uFocal/max(1.,length(root-eye));
  float sprayed=0.;
  vec4 centre=vec4(0.);
  vec3 light=vec3(-9.);
  // Drawn once: with its block, or among the near trees.
  if((pixels>uSpray.x)!=(uSpray.y>.5)){gl_Position=vec4(2.,2.,2.,1.);return;}
#ifdef SHEET_TREES
  sprayed=sprayShare(pixels);
#endif
  // One picture turned to the eye, or the tree's own boughs and sprays.
  if(marker<30.&&(marker>=24.?sprayed<=0.:sprayed>=1.||(marker!=10.&&marker!=22.))){gl_Position=vec4(2.,2.,2.,1.);return;}
  if(marker>=24.&&marker<30.){
    // Taper and root flare remain continuous across the two close meshes.
    float t=marker-24.;
    float z=t*t;
    vec2 dir=turn*meshVertex.zw;
    float toe=fract(dot(meshVertex.zw,vec2(4.37,7.53))+seed);
    float foot=max(0.,1.-z*22.);
    float radiusAt=width*(1.04-.46*z+foot*foot*(.18+.42*toe));
    vec2 off=dir*radiusAt;
    float rise=mix(-.18,.52*h,z);
    pos=root+vec3(off,rise*uRelief.y);
#ifdef SHEET_TREES
    // The stem follows the tree's own trunk, up to its last fork.
    off*=mix(1.,SPECIES_TAPER[species],z);
    vec3 stem=trunkPoint(z,row,turn,root,radius,height);
    pos=vec3(stem.xy+off,z==0.?root.z-.18*uRelief.y:stem.z);
    rise=(pos.z-root.z)/max(.01,uRelief.y);
    // Inside its crown the stem stands behind the foliage of its tree, as the boughs do.
    vec2 body=SPECIES_CROWN[species];
    float within=(1.94*(pos.z-root.z)/height-.97-body.x+body.y)/body.y;
    centre=uProjection*vec4(pos+normalize(pos-eye)*behindLeaves(radius,sprayed)*smoothstep(-.1,.25,within),1.);
#endif
    grain=vec3(off,rise);
    wood=mix(wood,SPECIES_BARK_TOP[species],smoothstep(.15,.5,(pos.z-root.z)/height));
    wood=innerWood(wood,species,(pos.z-root.z)/height,flags,seed);
    crownAxes=vec4(-row,width,1.,-2.);
    float lit=mix(1.,.69+.67*max(0.,dot(dir,treeLight.xy)),treeStrength);
    colour=mix(wood*(1.03+.29*variant)*night*lit*shade,air,fog);
    crownAlbedo=vec4(colour,fog);
    crownModel=vec2(0.);
  }else{
#ifdef SHEET_TREES
    if(marker>=60.&&marker<200.){
      float thick;
      if(sprayed<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
      limbVertex(int(marker)-60,row,SPECIES_THICK[species],turn,root,radius,height,pos,thick);
      // The thin boughs of a birch are dark.
      if(species==${speciesId('birch')})wood=mix(.62*wood,wood,smoothstep(.045,.09,thick));
      wood=innerWood(mix(wood,SPECIES_BARK_TOP[species],smoothstep(.15,.5,(pos.z-root.z)/height)),species,(pos.z-root.z)/height,flags,seed);
      grain=vec3((2.*meshVertex.z-1.)*thick,0.,2.*meshVertex.w);
      crownAxes=vec4(-row,thick,1.,-2.);
      colour=mix(wood*(1.03+.29*variant)*night*.78*shade,air,fog);
      crownAlbedo=vec4(colour,fog);
      crownModel=vec2(0.);
      ray=pos-eye;
      gl_Position=uProjection*vec4(pos,1.);
      vec4 behind=uProjection*vec4(pos+normalize(ray)*behindLeaves(radius,sprayed),1.);
      gl_Position.z=behind.z/behind.w*gl_Position.w;
      return;
    }else if(marker>=200.){
      if(sprayed<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
      float tone;
      sprayVertex(int(marker)-200,row,turn,root,radius,height,pos,light,tone,crownCentre);
      grain=vec3(meshVertex.z,1.-meshVertex.w,tone);
      crownAxes=vec4(13.,row,radius,4.);
      // A spray at the eye opens instead of filling the view.
      crownModel=vec2(min(1.,1.7*sprayed)*smoothstep(1.2,6.,length(pos-eye)),0.);
    }else
#endif
    {
      vec2 near,next;
      float mixed,risen,side;
      vec3 body=crownCentre;
      pos=lookVertex(body,radius,height*(2./1.94),turn,near,next,mixed,risen,side);
      grain=vec3(meshVertex.z,1.-meshVertex.w,mixed);
      crownAxes=vec4(near.x,row,near.y,15.);
      crownRotation=vec3(side,risen,next.y);
      crownModel=vec2(1.-sprayed,next.x);
      // The sun as the picture sees it: to its right, up it and towards the eye.
      vec3 sight=normalize(eye-crownCentre);
      vec2 level=length(sight.xy)>1.e-4?normalize(sight.xy):vec2(0.,1.);
      vec2 right=turn*(mat2(0.,1.,-1.,0.)*(transpose(turn)*level));
      crownCentre=vec3(dot(treeLight.xy,right),dot(treeLight,vec3(-level*risen,sqrt(1.-risen*risen))),dot(treeLight,sight));
      // One depth for the whole picture: the planes of two neighbours would cross and cut a crown along a straight line.
      centre=uProjection*vec4(body,1.);
    }
    float share=woodShare(r,metres);
    vec3 leaf=seasonColour(treeColor.rgb,flags,seed/6.2831853,share);
    leaf*=uSheetTint*SPECIES_TINT[species];
    // Neighbours differ a little in tone.
    leaf*=(.86+.28*fract(seed*3.31))*mix(vec3(1.05,.99,.93),vec3(.94,1.,1.05),fract(seed*5.73));
    float snow=min(.95,snowCover(treeBase.z)*(needle?uFruitSnow.z:uFruitSnow.w)/.45);
    colour=mix(leaf,vec3(.83,.87,.89),snow);
    crownAlbedo=vec4(colour*night,fog);
    if(light.z>-9.)colour=light;
  }
  ray=pos-eye;
  gl_Position=uProjection*vec4(pos,1.);
  if(centre.w>0.)gl_Position.z=centre.z/centre.w*gl_Position.w;
}
`;

export const FOREST_FS = `
uniform highp sampler2D uForest;
${TALL_GLSL}
// Row of each species in the sheet of the zone.
uniform float uSpeciesRow[${TREE_SPECIES.length}];
// A point of one cell of this tree's row.
vec2 forestAt(float column,vec2 cell){
  vec2 size=vec2(textureSize(uForest,0));
  return (vec2(column,uSpeciesRow[int(crownAxes.y+.5)])+cell)*(size.x/14.)/size;
}
// Lit foliage warms, shaded foliage cools.
vec3 crownHue(float light){return mix(vec3(.94,.99,1.06),vec3(1.02,.985,1.),smoothstep(.4,1.3,light));}
${LOOK_FS}
// The seasonal pigment sets the hue. The source retains leaf-scale
// occlusion, bark, branch forks and openings to the sky at every level.
vec3 sprayLight(vec3 c,vec3 light,float tone,vec3 sun){
  // Each shoot leans its own way in the picture of the spray. Its leaves take the sun on their face, or let part of it through.
  vec2 lean=(c.rb/max(.02,c.g)-vec2(.45,.50))/vec2(.35,.45);
  float face=dot(normalize(vec3(lean,.75)),sun),through=max(0.,-face);
  // Seen from below the leaves glow: what they let through does not depend on the side of the crown they hang on.
  float shade=tone*(bodyLight(light.xy,light.z,.52+.85*max(0.,face)+.6*through,treeStrength)+.55*treeStrength*through*smoothstep(-.6,.6,light.z));
  #ifdef GREY_TREES
  return vec3(.5*shade);
  #endif
  vec3 foliage=crownAlbedo.rgb*crownHue(shade)*mix(vec3(1.),vec3(1.03,1.04,.84),through*treeStrength)*clamp(2.04*c.g-.08,.22,1.79);
  vec3 bark=c*(uNight==1?vec3(.149,.196,.31):vec3(1.))*.8;
  return mix(mix(bark,foliage,smoothstep(-.012,.045,c.g-c.r))*shade,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),crownAlbedo.a);
}
vec3 forestColour(){
  vec2 uv=grain.xy;
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  float side=float(textureSize(uForest,0).x)/14.;
  float footprint=max(dot(dx,dx),dot(dy,dy));
  // A two-texel crown makes a hard rectangle at the end of the range.
  // Keep eight samples across every profile, even on the smallest sheet.
  float lod=clamp(.5*log2(max(1.,side*side*footprint))-.85,0.,log2(side)-3.);
  float inset=.505*exp2(ceil(lod))/side;
  vec2 cell=clamp(uv,vec2(inset),vec2(1.-inset));
  vec4 texel=textureLod(uForest,forestAt(crownAxes.x,cell),lod);
  float threshold=mix(.54,.235,smoothstep(.35,4.7,lod+log2(256./side)));
  if(texel.a*crownModel.x<max(.06,threshold))discard;
  return sprayLight(texel.rgb/texel.a,colour,grain.z,crownCentre);
}
`;
