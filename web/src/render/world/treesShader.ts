/** Indexed tree silhouettes. All three levels read the same instances, palette and seasonal colours. */
import fruitCrown from '../ground/modules/fruitCrown.glsl?raw';
import { SNOW_LUT, TREE_DECIDUOUS, TREE_FRUIT, TREE_GROVE, TREE_LARCH, TREE_NEEDLE, TREE_PALM, TREE_SCRUB, TREE_PROFILE_GLSL } from '../terrain3dTrees';
import { TREE_FADE_VS } from './treesFade';
import { FIR_CROWN_FS, FIR_SEEDS, TREE_CROWN_FS } from './treeCrown';
import { ORCHARD_SPAN, speciesId, STRETCH } from '../vegetation/species';
import { OWN_SHAPE_FS, OWN_SHAPE_VS } from './treeOwnShapes';
import { FOREST_FS, FOREST_VS } from './forestSheets';
import { TREE_PROFILE_QUAD_VS, TREE_PROFILE_STEM_FS } from './treeProfiles';

interface TreeMesh {
  segments: number;
  vertices: number[];
  indices: number[];
}

/** Two stem rings, then the selected crown rings and a single shared tip. The index buffer is shared by all blocks. */
function solidTree(segments: number, crown: readonly number[]): TreeMesh {
  const indices: number[] = [],
    vertices: number[] = [];
  const rings = [-2, -1, ...crown];
  for (const profile of rings) {
    const sides = profile === 5 ? 1 : segments;
    for (let i = 0; i < sides; i++) {
      const angle = (2 * Math.PI * i) / segments;
      vertices.push(profile, i % 2, Math.cos(angle), Math.sin(angle));
    }
  }
  const lastRing = 2 + crown.length - 1;
  for (let ring = 0; ring < lastRing; ring++) {
    for (let i = 0; i < segments; i++) {
      const a = ring * segments + i,
        b = ring * segments + ((i + 1) % segments);
      if (ring + 1 === lastRing) indices.push(a, b, lastRing * segments);
      else indices.push(a, b, b + segments, a, b + segments, a + segments);
    }
  }
  return { segments, vertices, indices };
}

// Spend the intermediate mesh on the silhouette: two staggered eight-sided crown rings close on
// a bottom and top point (32 triangles). The four-sided stem tapers inside the crown (4 triangles).
function middleTree(): TreeMesh {
  const vertices: number[] = [],
    indices: number[] = [];
  const ring = (profile: number, sides: number, turn = 0) => {
    const first = vertices.length / 4;
    for (let i = 0; i < sides; i++) {
      const a = ((i + turn) * 2 * Math.PI) / sides;
      vertices.push(profile, i % 2, sides === 1 ? 0 : Math.cos(a), sides === 1 ? 0 : Math.sin(a));
    }
    return first;
  };
  const foot = ring(-2, 4),
    collar = ring(-3, 1),
    base = ring(0, 1);
  const sides = 8,
    belly = ring(2, sides),
    shoulder = ring(4, sides, 0.5),
    tip = ring(5, 1);
  for (let i = 0; i < 4; i++) indices.push(foot + i, foot + ((i + 1) % 4), collar);
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    indices.push(base, belly + j, belly + i, belly + i, belly + j, shoulder + i, belly + j, shoulder + j, shoulder + i, shoulder + i, shoulder + j, tip);
  }
  return { segments: sides, vertices, indices };
}

export const TREE_MESHES: readonly TreeMesh[] = [
  solidTree(10, [0, 1, 2, 3, 4, 5]),
  middleTree(),
  // Upright stem and two crown bands with a curved outer contour, six triangles altogether.
  { segments: 0, vertices: Array.from({ length: 10 }, (_, id) => [id, 0, 0, 0]).flat(), indices: [0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6, 6, 7, 8, 7, 9, 8] },
];

type Rgb = readonly [number, number, number];
/** The colours of the trees in a look, uniforms of the vertex shader: the instances carry the satellite's crown colours,
 * the season's uniforms add autumn hues, leaf fall and snow, and a look that washes its ground with a paper washes the trees the same way. */
export interface TreePalette {
  readonly trunk: Rgb;
  /** Painted satellite's paper (0..1 RGB): the seasoned, snowed crowns go through its ground's wash (materialLight.ts
   * PAPER_WASH_GLSL), so a tree has its 2D crown's colour. Absent, the colours stay as they are. */
  readonly paper?: Rgb;
}
/** Satellite: the crown colours of the instances and the 3D view's bark. */
export const SATELLITE_TREES: TreePalette = { trunk: [0.24, 0.19, 0.14] };
/** Painted satellite's bark: darker than its olive crowns, so it reads under them (the 2D ground shows no trunk to match). */
export const PAINTED_TRUNK: Rgb = [0.12, 0.1, 0.07];
/** Painted satellite: Satellite's trees washed with its paper. */
export const paintedTrees = (paper: Rgb): TreePalette => ({ trunk: PAINTED_TRUNK, paper });

const SHEETS = '#define SHEET_TREES';
export const WORLD_TREE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 treeBase;
layout(location=1) in vec4 treeShape;
layout(location=2) in vec4 treeColor;
layout(location=3) in vec4 meshVertex; // profile ring, bough parity, unit cross-section direction
uniform mat4 uProjection;
uniform vec4 uBlock; // origin relative to target, size boost, streaming fade
uniform vec3 uRelief; // ground scale, tree scale, terrain height offset

uniform highp int uSegments;
uniform bool uModelledCrown;
uniform bool uExtraFoliage;
uniform float uFocal; // CSS pixels of a metre at a metre
uniform vec3 uFacing; // screen-right direction on the ground (xy), vertical component toward the eye (z)
uniform vec3 uTreeUp;
uniform vec3 uTrunk;
uniform vec3 eye;
uniform vec3 treeLight;
uniform float treeStrength;
uniform float fogDistance;
uniform int uNight;
// The season (terrain3dTrees.ts treeSeasonUniforms); the instances carry season-independent colours and flags.
uniform vec4 uSeasonColour; // crown leaf, broadleaf autumn, larch gold, fruit summer
uniform vec4 uFruitSnow;    // fruit leaf, fruit autumn, conifer snow load, broadleaf snow load
uniform vec2 uSnowBand;     // altitudes (m) of the first and last snow samples
uniform float uSnowLut[${SNOW_LUT}];
// The painted woods of the zone from afar (treesLayer.ts woodLook): tints of the broadleaves and the firs, floor, and open sward with its share in leaf.
uniform vec3 uWoodTint;
uniform vec3 uSheetTint;
uniform vec3 uWoodNeedle;
uniform vec3 uWoodFloor;
uniform vec4 uWoodOpen;
out vec3 colour;
out vec3 grain;
out vec3 ray;
flat out vec4 crownAlbedo; // colour before the haze, and the haze
flat out vec3 crownCentre;
flat out vec4 crownAxes; // raycast xyz radii, w fruit -1 or fir 1. Without a raycast, w stem -2 or fir 2.
flat out vec3 crownRotation; // cosine, sine, grain offset
flat out vec2 crownModel; // projected diameter in CSS pixels, fork radius in crown units
flat out float sheetOpacity;

${TREE_PROFILE_GLSL}
${TREE_FADE_VS}
// One outline for the fir at its three mesh budgets: the far card's two slopes follow these rings.
const float WORLD_NEEDLE_R[6]=float[6](1.,.64,.82,.42,.5,0.);
// Larch gold, broadleaf autumn hues, fruit trees through the year and leaf fall, as the instances once baked them.
// far: the twigs of a wood seen as a whole take the painted ones' colour.
vec3 seasonColour(vec3 c,int flags,float tint,float far){
  vec3 bare=mix(vec3(.31,.27,.23),vec3(.21,.18,.16),far)*(.85+.3*tint);
  if((flags&${TREE_LARCH})!=0)c=mix(mix(c,vec3(.7,.52,.17)*(.9+.2*tint),uSeasonColour.z),bare,1.-uSeasonColour.x);
  if((flags&${TREE_DECIDUOUS})!=0){
    if(uSeasonColour.y>0.){
      float pick=fract(tint*5.31),late=fract(tint*3.77);
      vec3 hue=pick<.38?vec3(.86,.46,.07):pick<.56?vec3(.64,.18,.07):pick<.86?vec3(.86,.66,.1):vec3(.3,.4,.12);
      float lift=pick<.38?1.35:pick<.56?1.08:pick<.86?1.4:1.;
      const vec3 L=vec3(.2126,.7152,.0722);
      c=mix(c,hue*dot(c,L)*lift/dot(hue,L),uSeasonColour.y*(pick<.86?.92:.4)*(.75+.25*late));
    }
    c=mix(c,bare,1.-uSeasonColour.x);
  }
  if((flags&${TREE_FRUIT})!=0)c=mix(mix(c*mix(vec3(1.),vec3(.88,1.0882353,1.0666667),uSeasonColour.w),vec3(.47,.34,.12),uFruitSnow.y),bare,1.-uFruitSnow.x);
  return c;
}
// The painted crowns are lit from above and look the same from every side. A standing crown is shaded on the side turned away from the light: a whole
// wood was darker against the light than the painted one beyond it, and lighter with it. Where crowns are small, or near the end of the standing woods,
// their mean tone over the faces in view is brought to the painted one; each keeps its own relief. The mean is that of a sphere at this phase angle.
float woodTone(vec3 toEye){
  float c=clamp(dot(toEye,treeLight),-1.,1.);
  float facing=(sqrt(1.-c*c)+(3.14159265-acos(c))*c)*.21220659;
  return mix(1.,1.025*(.82+.52*max(treeLight.z,0.))/(.82+.52*facing),treeStrength);
}
// Share (0..1) of a tree that is seen as part of the wood rather than for itself.
float woodShare(float radius,float metres){
  return max(1.-smoothstep(6.,24.,2.*radius*uFocal/max(1.,metres)),smoothstep(.45,.95,metres/uTreeFade.x));
}
// The painted woods show their floor between the crowns, and through those that lose their leaves; the standing trees hide it. In leaf the floor is as
// green as the crowns. Its share in an autumn wood, through a bare tree, beside a fir of a bare wood, and through a
// crown that lost part of its leaves.
const vec4 WOOD_GAPS=vec4(.17,.85,.3,.6);
// Snow on level ground at an altitude (m).
float snowCover(float z){
  float t=clamp((z-uSnowBand.x)/(uSnowBand.y-uSnowBand.x),0.,1.)*${SNOW_LUT - 1}.;
  int i=min(int(t),${SNOW_LUT - 2});
  return mix(uSnowLut[i],uSnowLut[i+1],t-float(i));
}
${TREE_PROFILE_QUAD_VS}
${FOREST_VS}
${OWN_SHAPE_VS}
void main(){
  vec2 place=uBlock.xy+treeBase.xy;
  int id=int(meshVertex.x),form=int(treeShape.z+.5);
  bool palm=(int(treeColor.w+.5)&${TREE_PALM})!=0;
  bool spire=form==1,parasol=form>=2,needle=form==1||form==3;
#if defined(PICTURED_TREES)||defined(SHEET_TREES)
  // Only the fir is modelled. A cypress has its pictures.
  spire=spire&&treeColor.w<256.;
  const int own=0;
#else
  int own=ownShape(int(treeColor.w+.5)>>8);
  if(own>0)spire=parasol=needle=false;
#endif
  vec3 root=vec3(place,treeBase.z*uRelief.x+uRelief.z);
  float grown=treeGrowth(root,treeShape.x,treeShape.w);
  if(grown<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
  sheetOpacity=1.;
  if(uSegments==0&&meshVertex.y>=10.){
    int attributes=int(treeColor.w+.5);
    // Firs are modelled in both styles: the first three quads carry their crown and stem.
    if(!spire){
      // treeGrowth is a length factor for solid meshes. Transfer its
      // covered area to opacity without moving the projected silhouette.
      sheetOpacity=grown*grown;
      // Sink the bare part of a low gallery stem. Keep its top, footprint
      // and the atlas projection used in plan view unchanged at every LOD.
      // A young broadleaf branches from near the ground.
      // A young tree branches from nearer the ground than its picture, whose crown must stay above it.
      float buried=treeShape.x*((attributes&${TREE_SCRUB})!=0?.36:needle||parasol||palm?0.:mix(.02,.09,fract(treeShape.w*9.7))*(1.-smoothstep(6.,14.,treeShape.x)));
      float room=(attributes&${TREE_FRUIT | TREE_GROVE})!=0?${ORCHARD_SPAN}:1.;
      standTree(root-vec3(0.,0.,buried*uRelief.y),treeShape.x+buried,room*treeBase.w*canopyWidth(root),needle,attributes);
      return;
    }
#ifdef SHEET_TREES
  }
  gl_Position=vec4(2.,2.,2.,1.);
}
#else
    if(id<0){gl_Position=vec4(2.,2.,2.,1.);return;}
  }
  float h=treeShape.x*grown,r=treeBase.w*grown*canopyWidth(root),bottom=palm?.60*h:clamp(h-treeShape.y*grown,.02*h,.75*h);
  if(own>0){
    // The frame of the pictures (forestSheets.ts standTree).
    int species=int(treeColor.w+.5)>>8;
    r*=forestSpan(treeShape.w,species);
    h=clamp(h,${STRETCH[0].toFixed(2)}*SPECIES_RATIO[species]*r,${STRETCH[1].toFixed(2)}*SPECIES_RATIO[species]*r);
    bottom=ownStem(own)?.42*h:0.;
  }
  // Keep the map's readable stems at a distance. Around the walker the bole tapers from a slimmer
  // foot, entirely inside its former footprint. Use root distance for every vertex and every mesh.
  float nearby=1.-smoothstep(40.,90.,length(eye-root));
  float mapStem=max(max(needle?h/90.:h/64.,r/(needle?8.:12.)),.17*grown);
  float stem=mix(mapStem,max(max(h/(needle?125.:110.),r/(needle?18.:16.)),.055*grown),nearby);
  if(palm)stem=clamp(.023*h,.16*grown,.36*grown);
  float u=0.,width=stem,y=0.;
  vec3 contour=vec3(0.);
  vec2 dir,offset=vec2(0.),phase=vec2(cos(treeShape.w),sin(treeShape.w));
  vec3 normal;
  bool trunk;
  // The ten-sided raycast proxy repeats its lower rim three times and
  // its upper rim twice. Reuse three of those rings for the close bole.
  bool sculpt=uExtraFoliage&&uModelledCrown&&uSegments==10&&!palm&&nearby>0.&&ownStem(own);
  // The close mesh joins stem and crown: a crown without a stem folds the stem into its lower rim.
  if(!ownStem(own)&&uSegments>0)id=max(id,0);
  float barkTone=1.;
  // The tufts of a fruit tree leave its crown open below: its stem goes on up to their middle.
  float collar=(int(treeColor.w+.5)&${TREE_FRUIT})!=0?mix(bottom,h,.5):palm?mix(bottom,h,.39):bottom;
  if(uSegments<0){
    vec2 limb=mat2(phase.x,phase.y,-phase.y,phase.x)*meshVertex.xz;
    if(uSegments==-2)limb+=uFacing.xy*meshVertex.w;
    y=meshVertex.y*h; u=meshVertex.y; offset=r*limb;
    width=0.; dir=vec2(0.); trunk=true;
    normal=normalize(vec3(limb,uSegments==-2?.9:meshVertex.w));
  }else if(uSegments==0){
    trunk=id<4;
    float side=(id%2==0)?-1.:1.;
    dir=uFacing.xy*side;
    if(trunk){y=id<2?-.25:collar;width=stem*(id<2?mix(1.18,1.05,nearby):mix(.78,.62,nearby));}
    else {
      float band=float((id-4)/2)-1.;
      u=band<0.?0.:band>0.?1.:spire?.18:parasol?.68:.45;
      width=r*(spire&&band>0.?.18:1.);
      y=mix(bottom,h,u);
      offset=vec2(uFacing.y,-uFacing.x)*r*uFacing.z*band;
      contour=vec3(side,band,1.);
    }
    normal=normalize(vec3(dir*.52+vec2(-uFacing.y,uFacing.x)*.7, trunk?.15:.24+u));
  }else{
    trunk=id<0||(sculpt&&id<=2);
    dir=mat2(phase.x,phase.y,-phase.y,phase.x)*meshVertex.zw;
    if(sculpt&&trunk){
      // Five sections, independently fluted. All variation is seeded by
      // the root, never by the view. Keep the centreline pinned at both
      // the ground and the crown's axial branch, including short firs.
      float detail=smoothstep(.04,.9,nearby);
      vec2 side=vec2(-phase.y,phase.x);
      vec3 seed=fract(treeShape.w*vec3(3.13,5.91,8.17));
      float lobe=fract(dot(meshVertex.zw,vec2(4.37,7.53))+seed.z);
      float buttress=(1.-meshVertex.y)*(.44+.56*lobe);
      float collarFoot=min(.24*collar,stem*(1.9+1.1*lobe));
      float t=id==-2?0.:id==-1?collarFoot/max(.001,collar):id==0?.33+.13*seed.y:id==1?.72+.11*lobe:1.;
      float bow=needle?.42:1.;
      float arc=4.*t*(1.-t);
      vec2 drift=phase*(.34+.63*seed.x)+side*((seed.y-.5)*1.5+(.5-t)*1.75);
      offset=drift*(min(.065*collar,.97*stem)*arc*bow*detail);
      float twist=detail*(arc*(seed.z-.5)*.49+(lobe-.5)*.16);
      dir=normalize(dir+vec2(-dir.y,dir.x)*twist);
      float flute=(lobe-.5)*.15+(.5-meshVertex.y)*.105;
      float radius=1.-.33*t+flute;
      y=t*collar;
      if(id==-2){
        // The skirt starts below grade. Long uneven toes alternate with
        // recesses so the roots meet the path as separate buttresses.
        y=-.25-detail*max(0.,stem*1.35-.25);
        radius=1.36+.19*lobe+(needle?1.38:2.26)*buttress;
      }else if(id==-1){
        radius+=.095+.53*buttress;
      }else if(id==2){
        // Raised shoulders at the first boughs, with a continuous core
        // around the centred leader. Reduce their reach on low conifers.
        vec2 axis=mat2(phase.x,phase.y,-phase.y,phase.x)*dir;
        float bough=max(abs(dot(axis,vec2(.986,-.167))),dot(axis,vec2(.07,-.997)));
        float shoulder=smoothstep(.86,.99,bough)*(.53+.47*lobe)*(needle?.38:1.);
        radius=.80+.4*flute+.22*shoulder;
        // Overlap the raycast leader across the entire rim, including
        // the side away from the first branches.
        y+=detail*(.55+.15*shoulder)*min(.08*(h-bottom),stem);
      }
      float plain=mix(mix(1.3,1.12,nearby),mix(.78,.62,nearby),clamp((y+.25)/(collar+.25),0.,1.));
      width=stem*mix(plain,radius,detail);
      barkTone+=detail*(.61*flute+(id==-2?-.28+.29*buttress:id==-1?-.10+.18*buttress:0.));
    }
    else if(trunk){y=id==-2?-.25:id==-3?max(collar,mix(bottom,h,.25)):collar;width=stem*(id==-2?mix(1.3,1.12,nearby):mix(.78,.62,nearby));}
    else {
      int k=id;
      // The middle mesh has just two rim rings. Its lower rim is the skirt of the fir.
      if(spire&&uSegments==8&&k==2)k=0;
      u=parasol?PARASOL_U[k]:spire?NEEDLE_U[k]:BROAD_U[k];
      width=r*(parasol?PARASOL_R[k]:spire?WORLD_NEEDLE_R[k]:BROAD_R[k]);
      if(k==0)width=max(width,stem*.78);
      // Shallow scallops keep the fir's six-sided crown full. Dry parasols lean off-centre on their stem.
      width*=spire?mix(1.,.88,meshVertex.y):1.+.09*dot(dir,vec2(.8,-.6));
      y=mix(bottom,h,u);
    }
    // A fir is lit as its far card is: a change of mesh shows neither in its outline nor in its tone.
    normal=trunk?vec3(dir,0.):spire?normalize(vec3(dir*(u>=1.?0.:1.)/r,.96/(h-bottom))):normalize(vec3(dir*(u>=1.?0.:1.),(u-.32)*2.6));
  }
  // Wild palm crowns are deeper than the compact garden forms. Keep
  // cultivated centres fixed on the plan and the lean inside the crown margin.
  vec2 lean=palm&&treeShape.y>.3*treeShape.x?phase*(.13*r):vec2(0.);
  if(palm&&trunk&&uSegments>=0){
    // Reuse the middle mesh's fan as a four-cornered stem with a centre
    // vertex. A cone would pinch to a point below the fronds.
    if(uSegments==8){
      dir=uFacing.xy*(meshVertex.z+meshVertex.w);
      y=id==-3?.5*collar:meshVertex.z>meshVertex.w?-.25:collar;
      normal=normalize(vec3(dir+vec2(-uFacing.y,uFacing.x),.08));
    }
    float along=clamp(y/collar,0.,1.);
    offset=lean*along;
    width=stem*mix(1.13,.83,along);
  }
  if(!trunk&&parasol)offset+=phase*(.14*r*u);
  vec2 local=offset+dir*width;
  vec3 pos=vec3(place+local,treeBase.z*uRelief.x+y*uRelief.y+uRelief.z);
  // Every mesh budget encloses the same group of leaves. A branch seen through a gap keeps its
  // depth, even when a neighbouring stand has used up the solid mesh budget.
  bool firCard=spire&&!trunk&&uSegments==0;
  bool profile=uSegments==0&&(meshVertex.y==9.||meshVertex.y==22.);
  if(trunk&&!ownStem(own)){gl_Position=vec4(2.,2.,2.,1.);return;}
  bool solidCrown=((form==0||own>0||uModelledCrown)&&!trunk&&uSegments>=0)||firCard||profile;
  vec2 spread=(spire||palm||own>0)?vec2(1.):vec2(.96+.04*phase.x,.89+.075*phase.y);
  bool fruit=(int(treeColor.w+.5)&${TREE_FRUIT})!=0;
  crownAxes=solidCrown?vec4(r*spread,.5*(h-bottom)*uRelief.y,own>0?ownKind(own):palm?3.:fruit?-1.:spire?1.:parasol?2.:float(int(treeColor.w+.5)>>8)/32.):vec4(0.);
  crownCentre=vec3(place+lean,treeBase.z*uRelief.x+uRelief.z+.5*(h+bottom)*uRelief.y);
  crownRotation=vec3(phase,treeShape.w*13.);
#ifdef PICTURED_TREES
  // The fir of its picture on the flat map: the same whorls, turned the same way (scripts/forest_fir.mjs).
  if(spire)crownRotation=vec3(phase.x,-phase.y,fract(treeShape.w*3.77)<.5?${FIR_SEEDS[0]}:${FIR_SEEDS[1]});
#endif
  if(solidCrown){
    if(profile){
      float halfHeight=.5*h*uRelief.y;
      pos=profileQuad(root+vec3(lean,halfHeight),1.08*r,halfHeight);
      contour=vec3(lean,-.5*(h+bottom)*uRelief.y);
    }else if(uSegments==0){
      float bound=length(vec2(r,crownAxes.z));
      float halfWidth=bound;
      if(uModelledCrown&&!fruit){
        // A tall fir otherwise invokes the fragment shader across a square several times wider
        // than its crown. Allow for the projection of the nearest side at the edge of the screen.
        float radius=1.04*r;
        float reach=radius*abs(uTreeUp.z)+crownAxes.z*abs(uFacing.z);
        float offsetX=abs(dot(uFacing.xy,crownCentre.xy-eye.xy));
        halfWidth=min(bound,radius+(radius+offsetX)*reach/max(.001,treeDepth(crownCentre)-reach));
      }
      pos=crownCentre+halfWidth*vec3(uFacing.xy,0.)*contour.x+bound*uTreeUp*contour.y;
    }else{
      // Rings 3 and 4 still enclose the entire raycast. The shared tip
      // closes the upper lid, and the collar joins the underside.
      pos=crownCentre+vec3(sculpt&&id==5?vec2(0.):dir*r*1.16,(id<=(sculpt?3:2)?-1.:1.)*crownAxes.z);
    }
  }
  ray=pos-eye;
  gl_Position=uProjection*vec4(pos,1.);
  // Reuse the unused axes of non-raycast surfaces. Even a low-detail stem can fill the screen
  // when a walker passes a tree in a dense block.
  if(trunk&&uSegments>=0){
    crownAxes=vec4(0.,stem,nearby,palm?-3.:-2.);
    grain=vec3(dir*width,y);
  }else if(spire&&uSegments>0&&!solidCrown){
    crownAxes=vec4(0.,0.,.5*(h-bottom)*uRelief.y,2.);
    grain=vec3(mat2(phase.x,phase.y,-phase.y,phase.x)*local/r,2.*u-1.);
  }else if(parasol&&uSegments>0){
    vec2 chart=mat2(phase.x,-phase.y,phase.y,phase.x)*local;
    grain=vec3(vec2(chart.x,chart.y+.32*y)*vec2(1.42,1.56)+phase*47.,.35);
  }else grain=contour;
  int flags=int(treeColor.w+.5);
  float metres=length(eye-crownCentre),share=trunk&&uSegments>=0?0.:woodShare(r,metres);
  crownModel=vec2(2.*r*uFocal/max(1.,metres),clamp(.72*stem/max(.001,r),.039,.14));
  vec3 tint=trunk?uTrunk:seasonColour(treeColor.rgb,flags,treeShape.w/6.2831853,share);
  // The two finest levels tell the species apart by their green and by the white stem of the birch.
  if(own>0){if(!trunk)tint*=ownHue(own);}
  else if(uExtraFoliage&&uModelledCrown&&form==0&&!palm&&!fruit){
    int kind=flags>>8;
    if(!trunk)tint*=mix(SPECIES_TINT[kind]/SPECIES_TINT[1],vec3(1.),share);
    else if(kind==${speciesId('birch')}&&uSegments>=0)tint=vec3(.56,.54,.49);
  }
  if(trunk&&uSegments>=0){
    float bark=fract(treeShape.w*7.31);
    vec3 hue=palm?vec3(1.48,1.52,1.51):needle?vec3(1.12,.99,.92):vec3(1.,1.06,1.12);
    tint*=mix(vec3(1.),hue*(.99+.46*bark),nearby)*barkTone;
  }
  if(uSegments<0)tint=vec3(.26,.235,.21)*(uSegments==-1?meshVertex.w:1.);
  bool falls=(flags&${TREE_DECIDUOUS | TREE_LARCH})!=0;
  float lying=snowCover(treeBase.z),bareness=1.-uSeasonColour.x;
  if(falls||needle){
    if(uSegments>=0)tint*=mix(vec3(1.),needle?uWoodNeedle:uWoodTint,share);
    const vec3 lyingSnow=vec3(.9,.94,.95);
    vec3 floorTone=mix(uWoodFloor*(1.-.15*uSeasonColour.y),lyingSnow,lying);
    tint=mix(tint,floorTone,share*(uSegments<0?mix(WOOD_GAPS.y,1.,lying):falls?WOOD_GAPS.x*uSeasonColour.y+WOOD_GAPS.w*bareness:WOOD_GAPS.z*bareness));
    if(uSegments>=0)tint=mix(tint,mix(uWoodOpen.rgb,lyingSnow,lying),share*uWoodOpen.a);
  }
  // Vary leaf pigments at the root, without tinting snow, autumn leaves or the painted distance.
  if(!trunk&&uSegments>=0){
    float green=smoothstep(.005,.075,tint.g-max(tint.r,tint.b));
    float warm=fract(treeShape.w*5.17);
    vec3 hue=needle?mix(vec3(1.05,.95,.94),vec3(1.26,1.02,.79),warm):
             palm?mix(vec3(.92,.89,1.04),vec3(1.12,.98,.93),warm):
             mix(vec3(.92,.9,1.06),vec3(1.12,.99,.93),warm);
    float luma=dot(tint,vec3(.25,.65,.1));
    tint=mix(tint,mix(tint*hue,vec3(luma),.15),green*(1.-.84*share));
  }
  // Diffuse skylight on satellite foliage matches the lifted dark colours of the terrain material.
  vec3 sky=vec3(.77,.85,.88);
  if(!trunk)tint=mix(tint,sky,.065);
  // The painted firs show their dark boughs through the snow, a standing one from above mostly its load.
  float load=lying*((flags&${TREE_NEEDLE})!=0?uFruitSnow.z*(1.-.25*share):uFruitSnow.w);
  float snow=solidCrown?min(load/.45,.95):uSegments<0?load*u:trunk?0.:min(load/.45*mix(.45,1.35,u),.95);
  bool firMesh=spire&&!trunk&&uSegments>0&&!solidCrown;
  vec2 light=firMesh?vec2(.82,.52):vec2(.9,.4);
  float lit=mix(1.,(light.x+light.y*max(dot(normal,treeLight),0.))/(light.x+light.y*max(treeLight.z,0.)),treeStrength);
  vec3 albedo=mix(tint,vec3(.84,.88,.90),snow);
  colour=solidCrown?albedo:albedo*lit*(firMesh?1.:mix(.84,1.,u));
  if(uNight==1)colour*=vec3(.149,.196,.31);
  colour*=mix(1.,woodTone((eye-crownCentre)/max(metres,.001)),share);
  vec3 d=((solidCrown?crownCentre:pos)-eye)/fogDistance;
  float fog=min(.62,1.-exp(-dot(d,d)*.11));
  // The fragment shades a solid crown first, then lays the haze over it: shaded with it, the far woods darkened the haze itself.
  crownAlbedo=vec4(colour,fog);
  colour=mix(colour,uNight==1?vec3(.018,.028,.065):sky,fog);
}
#endif`;

/** Opaque silhouettes. Only the outside corners of the far crown card are clipped. */
// The atlas never traces the Blob model's groups of intersecting branches.
// Exclude them before compilation so the driver does not optimise both renderers at startup.
function treeFragment(atlas: boolean, sheets = false) {
  return `#version 300 es
${atlas ? '#define ATLAS_TREES' : ''}
${sheets ? SHEETS : ''}
precision highp float;
in vec3 colour;
in vec3 grain;
in vec3 ray;
flat in vec4 crownAlbedo;
flat in vec3 crownCentre;
flat in vec4 crownAxes;
flat in vec3 crownRotation;
flat in vec2 crownModel;
flat in float sheetOpacity;
uniform vec3 eye;
uniform vec3 uTrunk;
uniform vec3 treeLight;
uniform float treeStrength;
uniform float uFlattened; // height drawn over the height the crowns are lit with
uniform mat4 uProjection;
uniform highp int uSegments;
uniform highp int uNight;
uniform highp ivec4 uCrownCounts; // broadleaf groups, fir whorls, fronds, secondary sprays
uniform highp ivec3 uProfileCounts; // orchard groups, fir faces, broadleaf plane pairs
uniform bool uExtraFoliage;
uniform bool uModelledCrown;
out vec4 color;
float grainHash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float grainNoise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(grainHash(i),grainHash(i+vec2(1.,0.)),f.x),mix(grainHash(i+vec2(0.,1.)),grainHash(i+1.),f.x),f.y)-.5;
}
#ifndef SHEET_TREES
float crownNoise(vec3 p){
  float slice=floor(p.z),f=fract(p.z);
  return mix(grainNoise(p.xy+vec2(17.,37.)*slice),grainNoise(p.xy+vec2(17.,37.)*(slice+1.)),f*f*(3.-2.*f));
}
// Both the faceted fir and its distant card use this same crown chart. Slightly irregular shelves of
// boughs shade the needles beneath them. Finer leaves disappear before their spacing goes subpixel.
float foliage(vec3 p,float footprint,float clump,bool fir){
  float light=1.;
  if(fir&&!uModelledCrown){
    float tier=fract(p.z*1.35+.64*clump+.12*(p.x+p.y));
    float skirt=smoothstep(.03,.24,tier)*(1.-smoothstep(.24,.94,tier));
    light+=.34*(skirt-.46)*(1.-smoothstep(.12,.42,footprint));
  }
  float fine=1.-smoothstep(.045,.15,footprint);
  if(fine>0.){
    vec2 uv=vec2(p.x+.61*p.y,p.z-.73*p.y)*5.2;
    float leaves=uModelledCrown?crownNoise(p*vec3(6.7,6.7,9.3)+1.9*clump):grainNoise(uv+1.6*clump);
    light+=fine*(.24*leaves+.096*(smoothstep(-.09,.09,leaves)-.5));
  }
  return light;
}
// A near crown is sampled in metres from its centre, at the actual surface hit. In particular,
// the underside joins the stem (grain.z in metres) to the first fir ring (grain.z = -1).
// That interpolation cannot serve as height: every metre of trunk became several concentric tiers.
// The same 3D field covers the underside and sides without stretching a planar leaf texture.
const float WALK_FULL=16.*16.,WALK_END=24.*24.;
// Tilted leaves in a spray. Fold the two sides around their midrib and
// filter out the narrow tips before the leaf itself falls below a pixel.
float leaflets(vec2 p,float width,bool fir){
  vec2 cell=floor(p),uv=fract(p)-.5;
  float phase=grainHash(cell);
  uv-=.25*(fract(phase*vec2(13.71,7.89))-.5);
  vec2 axis=normalize(vec2(phase-.5,.19));
  float x=dot(uv,vec2(axis.y,-axis.x)),y=dot(uv,axis);
  float edge=abs(x)+(fir?.26:.48)*abs(y)-(.29+.085*phase);
  float shape=1.-smoothstep(-width,width,max(edge,abs(y)-.45));
  return shape*(.54+.7*phase+.34*y+.18*smoothstep(-width,width,x))-.41;
}
float walkFoliage(vec3 local,float distance2,float mapLight,bool fir){
  if(distance2>=WALK_END)return mapLight;
  float fp=max(length(dFdx(local)),length(dFdy(local)));
  // Turn the field off the world axes, then break up each bough into smaller, offset sprays.
  vec3 p=mat3(2.,2.,-1., -1.,2.,2., 2.,-1.,2.)*local/3.;
  vec3 seed=vec3(1.,-.7,.43)*crownRotation.z;
  float bough=crownNoise(1.45*p+seed);
  bool rich=uModelledCrown&&crownAxes.w>=0.;
  float shade=(rich?.68:.42)*bough*(1.-smoothstep(.2,.52,fp));
  if(fp<.15){
    float spray=crownNoise(4.7*p.zxy+seed.yzx+1.35*bough);
    float tips=smoothstep(-.16,.19,spray+.38*bough)-.5;
    shade+=(rich?.47*spray+.31*tips:.24*spray+.19*tips)*(1.-smoothstep(.045,.15,fp));
    if(fp<.048){
      // Narrow needle clusters or rounder leaf groups. Filter out the smallest marks first.
      vec3 scale=fir?vec3(7.,16.,13.):vec3(11.,13.,10.);
      float leaf=crownNoise(scale*p.yzx+seed.zxy+1.8*spray);
      float fleck=smoothstep(-.12,.14,leaf+.3*spray)-.5;
      shade+=(.2*leaf+.14*fleck)*(1.-smoothstep(.014,.048,fp));
      if(rich){
        vec2 uv=vec2(p.x+.53*p.y,p.z-.77*p.y)*(fir?vec2(18.,7.):vec2(10.,8.));
        float glint=leaflets(uv+seed.xy+vec2(1.7*spray+.84*leaf,1.3*bough-.9*leaf),clamp(fp*4.,.045,.25),fir);
        shade+=(.16*glint+.22*leaf)*(1.-smoothstep(.013,.048,fp));
        shade=clamp(shade,-.68,.83);
      }
    }
  }
  return mix(1.+shade,mapLight,smoothstep(WALK_FULL,WALK_END,distance2));
}
float crownLight(vec3 p,vec3 local,float distance2,bool fir){
  if(!uExtraFoliage)distance2=WALK_END;
  float footprint=max(length(dFdx(p)),length(dFdy(p)));
  float light=1.;
  // The original aerial shading is unchanged. Skip its noise and tier evaluation under the canopy.
  if(distance2>WALK_FULL&&footprint<.9){
    float noise=crownNoise(p);
    light+=(fir?.22:.48)*(1.-smoothstep(.35,.9,footprint))*noise;
    if(footprint<.42)light*=foliage(p,footprint,noise,fir);
  }
  return walkFoliage(local,distance2,light,fir);
}
// Bark in local metres. The creases wander slowly up each trunk. Two horizontal coordinates keep
// the ridges legible around the facets, including on the stems drawn with a single quad.
#endif
float barkLight(vec3 local,float seed){
#ifdef SHEET_TREES
  if(crownAxes.x==-${speciesId('saguaro')}.||crownAxes.x==-${speciesId('candelabra')}.){
    // Ribs run along a fleshy stem (the pictures of scripts/forest_picture.mjs carry the same). A bough is a strip: its side gives the angle.
    float round=7.*(local.y==0.?asin(clamp(local.x/max(.001,crownAxes.y),-1.,1.)):atan(local.y,local.x));
    return 1.+(.5*abs(cos(round))-.34)*(1.-smoothstep(.5,1.6,fwidth(round)));
  }
  // The plates of a pine are twice as wide as the creases of an oak.
  float creases=crownAxes.x==-${speciesId('aleppoPine')}.||crownAxes.x==-${speciesId('stonePine')}.?22.:44.;
#else
  const float creases=44.;
#endif
  vec2 wood=local.xy*creases+seed;
  float fp=max(fwidth(local.z),max(length(dFdx(wood)),length(dFdy(wood))));
  float seen=1.-smoothstep(.35,.91,fp);
  if(seen<=0.)return 1.;
  float knot=grainNoise(vec2(local.z*.85,wood.x*.26+wood.y*.19));
  vec2 fibres=wood+vec2(.31,-.23)*local.z+vec2(.88,-.67)*knot;
  float ridge=grainNoise(fibres);
  float split=1.-smoothstep(.0,.30,abs(ridge+.1));
  float tone=.55*ridge+.26*knot+.26*(.32-split);
  if(fp<.32)tone+=.45*(1.-smoothstep(.10,.32,fp))*grainNoise(3.1*fibres+local.z);
  if(uExtraFoliage&&uModelledCrown&&crownAxes.w== -2.){
    // Narrow incisions break along the longer creases. The lip on
    // either side catches the light before the groove goes subpixel.
    float edge=abs(ridge+.09+.21*knot);
    float cut=1.-smoothstep(.009,.065,edge);
    float lip=1.-smoothstep(.008,.066,abs(edge-.085));
    tone+=(.10*lip-.15*cut)*(1.-smoothstep(.055,.25,fp));
    tone=max(-.75,tone);
  }
#ifdef SHEET_TREES
  if(crownAxes.x==-${speciesId('birch')}.){
    // White bark with dark dashes around the stem, rough and dark at its foot.
    float around=atan(local.y,local.x),dash=grainNoise(vec2(2.2*around,local.z*7.))+.35*grainNoise(vec2(5.*around,local.z*19.));
    return (1.+.25*tone*seen)*(1.-.72*smoothstep(.17,.30,dash))*mix(.45,1.,smoothstep(.1,1.4,local.z+.5*grainNoise(vec2(3.*around,2.*local.z))));
  }
#endif
  return 1.+tone*seen;
}
// Clip the view ray against one crown plane. Keep the normals at both ends for views inside a tree.
void clipFace(vec3 n,float limit,vec3 p,vec3 v,inout vec2 span,inout vec3 nearN,inout vec3 farN){
  float rate=dot(n,v),gap=limit-dot(n,p);
  if(abs(rate)<.00001){if(gap<0.)span=vec2(2.,-2.);return;}
  float hit=gap/rate;
  if(rate<0.&&hit>span.x){span.x=hit;nearN=n;}
  if(rate>0.&&hit<span.y){span.y=hit;farN=n;}
}
${fruitCrown}
${sheets ? '' : atlas ? FIR_CROWN_FS : TREE_CROWN_FS}
${FOREST_FS}
${TREE_PROFILE_STEM_FS}
${atlas ? '' : OWN_SHAPE_FS}
const vec3 broadFaces[6]=vec3[6](
  vec3(0.,.52573,.85065),vec3(0.,-.52573,.85065),
  vec3(.52573,.85065,0.),vec3(-.52573,.85065,0.),
  vec3(.85065,0.,.52573),vec3(-.85065,0.,.52573));
void main(){
  vec3 base=colour;
#ifndef SHEET_TREES
  gl_FragDepth=gl_FragCoord.z;
#endif
  if(crownAxes.w==4.){
    color=vec4(forestColour(),1.)*sheetOpacity;
    return;
  }
  if(crownAxes.w==15.){
    color=vec4(lookColour(),1.)*sheetOpacity;
    return;
  }
#ifndef SHEET_TREES
#ifndef ATLAS_TREES
  if(crownAxes.x>0.&&crownAxes.w>10.5){ownCrown(int(crownAxes.w-9.5));return;}
#endif
  if(crownAxes.x>0.){
    vec3 d=ray/crownAxes.xyz,start=(eye-crownCentre)/crownAxes.xyz;
    float a=dot(d,d),mid=-dot(start,d)/a;
    vec3 closest=start+mid*d;
    bool fir=crownAxes.w==1.,fruit=crownAxes.w<-.5;
    bool palm=crownAxes.w==3.;
    // Keep the overflow inexpensive. Broadleaves use the ellipsoid chord
    // directly, firs the faceted cone. Fruit tufts and fronds keep their shape.
    bool simple=uSegments==0&&grain.z<0.&&!palm&&!fruit;
#ifdef ATLAS_TREES
    bool grouped=fir&&uModelledCrown&&!simple;
#else
    bool grouped=(uModelledCrown||palm)&&!fruit&&!simple;
#endif
    float disc=(grouped?2.1:fir?2.:fruit?1.45:1.)-dot(closest,closest);
    if(disc<0.){profileMiss();return;}
    float invSpeed=inversesqrt(a),halfChord=sqrt(disc);
    mat2 turn=mat2(crownRotation.x,crownRotation.y,-crownRotation.y,crownRotation.x);
    vec3 v=vec3(turn*d.xy,d.z)*invSpeed,p0=vec3(turn*closest.xy,closest.z);
    vec2 span=vec2(-halfChord,halfChord);
    vec3 nearN=vec3(0.),farN=vec3(0.);
    vec3 finish=vec3(1.,1.,0.);
    if(grouped){
      float hit;
#ifdef ATLAS_TREES
      hit=firCrown(p0,v,-mid/invSpeed,nearN,finish);
#else
      if(palm)hit=palmCrown(p0,v,-mid/invSpeed,nearN,finish);
      else if(fir)hit=firCrown(p0,v,-mid/invSpeed,nearN,finish);
      else hit=treeGroups(p0,v,-mid/invSpeed,crownAxes.w==2.,nearN,finish);
#endif
      if(hit>2.){profileMiss();return;}
      span=vec2(hit);
    }else if(fruit){
      // First visible tuft on this ray, in the same frame at all three mesh budgets.
      span=vec2(2.,-2.);
      for(int i=0;i<uProfileCounts.x;i++){
        vec4 tuft=fruitTuft(i,crownRotation.xy);
        vec3 delta=p0-tuft.xyz;
        float along=-dot(delta,v);
        float chord=tuft.w*tuft.w-dot(delta,delta)+along*along;
        if(chord<0.)continue;
        float halfWidth=sqrt(chord);
        if(along-halfWidth<span.x){
          span.x=along-halfWidth;
          nearN=(delta+span.x*v)/tuft.w;
        }
        if(along+halfWidth>span.y){
          span.y=along+halfWidth;
          farN=(delta+span.y*v)/tuft.w;
        }
      }
    }else if(fir){
      // The far silhouette has a horizontal underside and the two slopes of the meshes' rings (WORLD_NEEDLE_R).
      clipFace(vec3(0.,0.,-1.),1.,p0,v,span,nearN,farN);
      vec2 dir=vec2(1.,0.);
      for(int i=0;i<uProfileCounts.y;i++){
        clipFace(vec3(dir,.354),.566,p0,v,span,nearN,farN);
        clipFace(vec3(dir,.657),.657,p0,v,span,nearN,farN);
        dir=.70710678*vec2(dir.x-dir.y,dir.x+dir.y);
      }
    }else if(!simple){
      // Unequally deep facets bevel the ovoid without giving every crown the same outline.
      for(int i=0;i<uProfileCounts.z;i++){
        vec3 n=broadFaces[i];
        float cut=.876+.023*n.x+.015*n.y;
        clipFace(n,cut,p0,v,span,nearN,farN);
        clipFace(-n,cut-.026*n.z,p0,v,span,nearN,farN);
      }
    }
    if(span.x>span.y){profileMiss();return;}
    bool inside=mid+span.x*invSpeed<=0.;
    float stepAlong=inside?span.y:span.x,t=mid+stepAlong*invSpeed;
    if(t<=0.)discard;
    vec3 surface=closest+(d*invSpeed)*stepAlong;
    vec3 face=inside?farN:nearN;
    face.xy=transpose(turn)*face.xy;
    if(grouped&&!fir&&!palm&&finish.z<.5)face=mix(normalize(face),surface,.38);
    vec3 normal=normalize(((fir||grouped)?face:mix(surface,face,dot(face,face)>.5?.80:0.))/crownAxes.xyz*vec3(1.,1.,uFlattened));
    vec4 clip=uProjection*vec4(eye+t*ray,1.);
    gl_FragDepth=.5+.5*clip.z/clip.w;
    // Clumps follow the surface in three dimensions, including when its silhouette is a few pixels wide.
    vec3 p=vec3(turn*surface.xy,surface.z)*4.+crownRotation.z;
    float lit=mix(1.,(.82+.52*max(dot(normal,treeLight),0.))/(.82+.52*max(treeLight.z,0.)),treeStrength);
    if(grouped&&finish.z>.5){
      base=(uExtraFoliage&&abs(fract(crownAxes.w)*32.-${speciesId('birch')}.)<.1?vec3(.44,.42,.38):uTrunk)*(uNight==1?vec3(.149,.196,.31):vec3(1.))*lit*.87;
      if(uExtraFoliage&&crownModel.x>40.){
        float wood=barkLight(surface*crownAxes.xyz,crownRotation.z);
        base*=mix(1.,1.16*wood,smoothstep(40.,115.,crownModel.x));
      }
    }else{
      base=crownAlbedo.rgb*lit;
      if(palm)base*=mix(vec3(1.28,1.04,.81),vec3(1.),smoothstep(0.,.36,finish.x));
      if(simple)base*=.94+.10*surface.z+.06*surface.y;
      else if(!palm)base*=crownLight(p,surface*crownAxes.xyz,t*t*dot(ray,ray),fir);
      if(grouped){
        float resolved=smoothstep(7.,32.,crownModel.x);
        // A ray to the sun passing through the core of the crown puts the lower, interior sprays
        // into shade. Keep the edges open to skylight and the distant woods at their painted tone.
        vec3 sun=normalize(treeLight/crownAxes.xyz);
        vec3 across=surface+sun*max(0.,-dot(surface,sun));
        float sheltered=1.-smoothstep(.08,.58,dot(across,across));
        float top=smoothstep(-.78,.76,surface.z);
        float shade=.86+.23*top+.09*max(dot(normal,treeLight),0.)-.19*sheltered;
        base*=mix(1.,finish.y*mix(1.,shade,clamp(treeStrength,0.,1.)),resolved);
        if(uNight==0){
          float sunlit=top*(.35+.65*max(dot(normal,treeLight),0.));
          base*=mix(vec3(1.),mix(vec3(.93,.95,1.02),vec3(1.105,1.055,.92),sunlit),resolved*treeStrength);
        }
      }
    }
    color=vec4(mix(base,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),crownAlbedo.a),1.);
    return;
  }
#endif
  if(crownAxes.w< -1.5){
    float relief=crownAxes.z>0.?barkLight(grain,crownRotation.z):1.;
    if(crownAxes.w< -2.5){
      float ring=grain.z*4.2+.38*dot(grain.xy,crownRotation.xy)+.21*sin(grain.z*4.+crownRotation.z);
      float scar=fract(ring);
      relief=mix(1.,.31*relief+.67+.16*scar-.30*smoothstep(.71,.98,scar),1.-smoothstep(.10,.52,fwidth(ring)));
    }else if(uExtraFoliage&&uModelledCrown&&crownAxes.z>0.){
      // Surface gradient of the bark in metres. Use the actual bent
      // mesh as the tangent frame so fissures turn with each buttress.
      vec3 dx=dFdx(ray),dy=dFdy(ray);
      vec3 face=cross(dx,dy);
      float area=length(face);
      vec3 n=face/max(area,1.e-10);
      float bump=.008*relief;
      vec3 slope=(cross(dy,n)*dFdx(bump)+cross(n,dx)*dFdy(bump))/max(area,1.e-10);
      float signView=dot(n,ray)>0.?-1.:1.;
      vec3 lit=normalize(n-slope)*signView;
      float change=max(0.,dot(lit,treeLight))-max(0.,dot(n*signView,treeLight));
      relief*=1.+treeStrength*clamp(.65*change,-.32,.32);
    }
    if(uSegments==0||(uSegments==8&&crownAxes.w< -2.5)){
      float edge=length(grain.xy)/max(.001,crownAxes.y);
      relief*=1.12-.33*smoothstep(.24,1.,edge);
    }
    base*=mix(1.,relief,crownAxes.z);
  }
#ifndef SHEET_TREES
  else if(crownAxes.w>1.5){
    vec3 local=ray+(eye-crownCentre);
    // When looking up at distant firs, keep the underside in the crown's height chart too.
    vec3 chart=grain;
    chart.z=mix(chart.z,local.z/max(.001,crownAxes.z),smoothstep(0.,1.,ray.z));
    base*=crownLight(chart*4.+crownRotation.z,local,dot(ray,ray),true);
  }else if(uSegments==0&&grain.z>.5){
    float rr=dot(grain.xy,grain.xy);
    if(rr>1.)discard;
    base*=.87+.17*sqrt(1.-rr)-.035*grain.x;
  }else if(uSegments>0){
    vec2 fp=fwidth(grain.xy);
    float seen=1.-smoothstep(.30,.88,max(fp.x,fp.y));
    float distance2=uExtraFoliage?dot(ray,ray):WALK_END;
    float light=distance2>WALK_FULL&&seen>0.?1.+grain.z*seen*grainNoise(grain.xy):1.;
    base*=walkFoliage(ray+(eye-crownCentre),distance2,light,false);
  }
#endif
  color=vec4(base,1.)*sheetOpacity;
}`;
}
export const WORLD_TREE_FS = treeFragment(false);
export const BILLBOARD_TREE_FS = treeFragment(true);
/** The sheets and sprays of the atlas alone (every block without an orchard tree, except its single quads). This program writes no
 * depth of its own, so that the card rejects the hidden trees before shading them: nearly all of a wood seen from inside. */
const defined = (source: string, define: string): string => source.replace('#version 300 es\n', `#version 300 es\n${define}\n`);
export const PICTURED_TREE_VS = defined(WORLD_TREE_VS, '#define PICTURED_TREES');
export const SHEET_TREE_VS = defined(WORLD_TREE_VS, SHEETS);
export const SHEET_TREE_FS = treeFragment(true, true);
