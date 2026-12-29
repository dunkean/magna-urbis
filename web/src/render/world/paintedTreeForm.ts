/** Two triangular trunk sections, six three-piece forks and seven folded crowns
 * (a four-triangle cap and an inclined lower spray per crown). The profile's two
 * triangles remain available during the handover. All parts use one instance. */
export const BRUSH_LIMBS = 6;
const BOLE = 6,
  CROWNS = BOLE + BRUSH_LIMBS * 3;
export const BRUSH_TRIANGLES = 2 * (CROWNS + (BRUSH_LIMBS + 1) * 3);

/** Leave every distant profile and its shadow intact. A long range buys no unbounded
 * increase in close geometry, even when the map contains millions of trees. */
export function spatialTreeLimit(budget: number, profiles: number, shadows: boolean, detail: number): number {
  const left = budget - profiles * (shadows ? 4 : 2);
  return Math.max(0, Math.floor(Math.min(left, 225000 * detail) / BRUSH_TRIANGLES));
}

/** The skeleton and the folds of a bouquet are in world space. Only the width of
 * the pen stroke follows the eye, so that a slender twig remains legible edge-on. */
export const BRUSH_FORM_VS = `
const int BOLE=${BOLE},CROWNS=${CROWNS},LIMBS=${BRUSH_LIMBS};
vec2 brushAxis(float angle){return vec2(cos(angle),sin(angle));}
vec3 stemAt(float t,vec2 bend,float h){
  return vec3(bend*(min(t/.31,1.)-.48*max(t-.31,0.)/.45),t*h);
}
vec3 penStroke(vec3 a,vec3 b,vec3 ray,vec2 corner,float width,float tip){
  vec3 crossway=cross(b-a,ray);
  vec3 normal=crossway*inversesqrt(max(dot(crossway,crossway),1.e-8));
  return mix(a,b,corner.y)+normal*((2.*corner.x-1.)*mix(width,tip,corner.y));
}
// xy is the UV in the plan brush. z is a lightness multiplier anchored to the branch.
vec3 branchVertex(int part,vec2 corner,vec3 root,float side,vec3 measure,int specimen,bool bare,
                   float depth,out vec3 brush,out float material){
  bool needle=(specimen>=4&&specimen<=7)||specimen==30||specimen==31;
  bool palm=specimen==8||specimen==9;
  bool spreading=(specimen>=10&&specimen<=12)||specimen==24||specimen==25;
  bool low=specimen==17||specimen==18||specimen>=40;
  float phase=treeShape.w+6.2831853*fract(treeShape.z)+float(specimen)*.739;
  float w=side*.5*max(.22,measure.x),h=side*max(.25,measure.y);
  float foot=max(.42*depth/uFocal,min(.030*h,.074*w));
  vec2 bend=brushAxis(phase+.62)*w*(needle?.034:palm?.19:.115);
  float habit=fract(phase*.723);
  float head=needle?.86:palm?.88:low?.43:spreading?.70:.708+.096*habit;
  // A continuous, kinked shaft: both rings at the bend share the very same vertices.
  material=1.;
  if(part<BOLE){
    float row=float(part/3)+corner.y;
    float a=phase+2.0943951*(float(part%3)+corner.x);
    vec2 dir=brushAxis(a);
    float t=row<.5?-.014:row<1.5?.31:head;
    float width=foot*(row<.5?1.32:row<1.5?.85:palm?.72:.22);
    brush=vec3(float(part%3)+corner.x,row,.86-.24*dot(dir,vec2(.6,.8)));
    return stemAt(t,bend,h)+vec3(dir*width,0.);
  }
  bool wood=part<CROWNS;
  int limb=wood?(part-BOLE)/3:(part-CROWNS)/3;
  int piece=wood?(part-BOLE)%3:(part-CROWNS)%3;
  bool summit=limb==LIMBS;
  float n=float(limb),level=n/float(LIMBS);
  float variation=fract(phase*.371+n*.618034);
  vec2 outwards=brushAxis(phase+2.399963*n+.43*(variation-.5));
  vec2 across=vec2(-outwards.y,outwards.x);
  float joint=needle?.22+.57*level:palm?head-.055:low?.08+.17*level:.25+.29*level;
  float lift=needle?joint-.016:palm?.765:low?.32+.30*level:spreading?.60+.065*level:.398+.32*level+.088*habit;
  float spread=needle?.295-.185*level:palm?.61:.51+.22*variation-.16*level;
  float sway=(variation-.5)*.24;
  vec3 start=stemAt(joint,bend,h);
  vec3 end=stemAt(lift,bend,h)+vec3(w*(outwards*spread+across*sway),(variation-.44)*(needle?.04:.112)*h);
  vec3 elbow=mix(start,end,.54)+vec3(-across*(sway*w*.54),(needle?.028:palm?.07:-.046)*h);
  vec3 fork=mix(elbow,end,.78)+vec3(across*(.21*w*(variation<.5?-1.:1.)),(needle?-.046:.068)*h);
  if(wood){
    float width=max(.36*depth/uFocal,foot*(.55-.18*level));
    vec3 ray=eye-root;
    brush=vec3(corner.x,corner.y,.70+.23*level-.15*dot(outwards,vec2(.6,.8)));
    if(piece==0)return penStroke(start,elbow,ray,corner,width,.71*width);
    return penStroke(elbow,piece==1?end:fork,ray,corner,width*(piece==1?.72:.5),(bare?.39:.09)*width);
  }
  // The summit and six branch ends carry different, overlapping pieces of the same
  // specimen. An umbrella pine spreads, a fir narrows in tiers, a palm arches out.
  if(summit)end=stemAt(head,bend,h);
  // In winter use the six triangles of each bouquet for six tapering twigs.
  // Their bases stay on the ends of the parent fork even when seen from below.
  if(bare){
    int twig=piece*2+(gl_VertexID%6)/3;
    vec3 base=twig<3||summit?end:fork;
    float turn=float(twig%3)-1.;
    vec2 dir=brushAxis(phase+2.399963*n+1.12*turn+(twig<3?-.38:.86));
    vec3 tip=base+vec3(w*dir*(.28+.13*abs(turn)),h*(.21-.11*abs(turn)+.084*(variation-.5)));
    vec2 uv=gl_VertexID%3==2?vec2(.5,1.):vec2(float(gl_VertexID%3),0.);
    brush=vec3(uv,.96);
    return penStroke(base,tip,eye-root,uv,max(.41*depth/uFocal,.228*foot),0.);
  }
  material=2.;
  float size=needle?(summit?.43:.87-.48*level):palm?.51:spreading?.62:low?.68:.59;
  if(summit&&!needle)size*=1.13;
  float radius=w*size*(1.15-.29*variation)/max(.53,measure.z);
  float rise=needle?.149:palm?.099:spreading?.138:low?.27:.228;
  float thick=h*rise*(.84+.32*variation);
  float lit=.94+.15*level-.11*dot(outwards,vec2(.6,.8))+.09*(variation-.5);
  if(piece==2){
    // A second spray stands across the lower fork on its own inclined plane.
    vec2 q=2.*corner-1.;
    vec3 centre=summit?end:mix(end,fork,.51);
    brush=vec3(corner,.88*lit+.14*q.y);
    return centre+vec3(radius*(across*(q.x*(needle?.87-.25*q.y:.85))+outwards*(q.y*(sway-.41))),
                       thick*(q.y*(needle?1.12:1.04)-.07+sway*q.x));
  }
  // Four triangles meet at a raised centre. Adjacent edges share coordinates and UVs.
  int triangle=piece*2+(gl_VertexID%6)/3;
  int vertex=gl_VertexID%3;
  int edge=(triangle+vertex-1)&3;
  vec2 q=vertex==0?vec2(0.):vec2(edge==0||edge==3?-1.:1.,edge<2?-1.:1.);
  float arch=vertex==0?1.:0.;
  float fall=needle?.46:palm?.84:.16+.32*variation;
  vec2 xy=across*(q.x*(palm?.45:1.))+outwards*(q.y*(palm?1.3:1.));
  brush=vec3(.5+.5*q,lit+.13*arch-.085*q.y);
  return end+vec3((xy+arch*(outwards*.11+across*sway))*radius,
     thick*(arch*(.65+.28*variation)-.09-fall*q.y+sway*q.x+.21*q.x*q.y));
}
`;
