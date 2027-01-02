/** The trees of a wood at the sizes where they are seen whole: one picture of the same specimen the sprays draw, turned to the eye
 * (scripts/bake_forest_species.mjs). The pictures stand for several heights of the eye and several sides of the tree, and the last one, from
 * straight above, is the crown the flat map draws. Two heights next to each other are mixed. Two sides give way to one another over a
 * narrow angle: each tree has its own turn, so a wood never changes side at once. Crossed slices of the tree, used before, could only
 * mix three outlines that have nothing to do with the side looked at. */
import looks from './forest/looks.json';

const f = (v: number): string => v.toFixed(4),
  table = (v: number[]): string => `float[4](${v.map(f).join(',')})`,
  COUNT = looks.rises.length,
  /** Where a mix of two heights starts and ends (sine of the eye's height seen from the tree). */
  from = [0, 1, 2].map(i => Math.sin(((0.7 * looks.rises[i] + 0.3 * (looks.rises[i + 1] ?? 90)) * Math.PI) / 180)),
  to = [0, 1, 2].map(i => Math.sin(((0.3 * looks.rises[i] + 0.7 * (looks.rises[i + 1] ?? 90)) * Math.PI) / 180));
/** Column of the crown from straight above. */
const TOP = 11;

/** The tone of foliage by the way it faces and its height in the crown: `up` and `sun`, towards the sky and the sun (-1 to 1); `rise`, -1 at the
 * foot, 1 at the top, where neighbours no longer shade it. The pictures and the sprays share it, so that nothing changes where one takes over
 * from the other. */
export const BODY_LIGHT = `
// Half the height of a tree of the pictures, in its own half widths.
float lookTall(float row){return SPECIES_TALL[int(row+.5)];}
// Sky and sun on the foliage, shaded by the neighbours.
vec2 bodyParts(float up,float sun,float rise){
  return vec2(smoothstep(-.9,.9,up),smoothstep(-.4,1.1,sun))*(.60+.44*smoothstep(-.9,.7,rise));
}
// strength: of the sun. leaf: how much of it a leaf takes, 1 on average over a crown.
float bodyLight(vec2 parts,float rise,float leaf,float strength){
  return mix(.66,.61,strength)*(.60+.44*smoothstep(-.9,.7,rise))+mix(.52,.28,strength)*parts.x+.50*strength*leaf*parts.y;
}`;

export const LOOK_VS = `
const int LOOK_SIDES[4]=int[4](${[...looks.turns, 1].join(',')}),LOOK_FIRST[4]=int[4](${[0, looks.turns[0], looks.turns[0] + looks.turns[1], TOP].join(',')});
// Columns of the nearest side and of the next one (16 a), and how far the next one shows.
vec2 lookSide(int level,float turned){
  float n=float(LOOK_SIDES[level]),t=turned*n,k=floor(t+.5),off=t-k;
  if(level==${COUNT})return vec2(${TOP}.+16.*${TOP}.,0.);
  float first=float(LOOK_FIRST[level]);
  return vec2(first+mod(k,n)+16.*(first+mod(k+(off<0.?-1.:1.),n)),.5*smoothstep(.36,.5,abs(off)));
}
// height: of the atlas frame. Returns the place of a corner; the rest goes to the fragments.
vec3 lookVertex(vec3 centre,float radius,float height,mat2 turn,out vec2 near,out vec2 next,out float mixed,out float risen,out float side){
  vec3 sight=normalize(eye-centre);
  risen=clamp(sight.z,0.,1.);
  float low=sqrt(1.-risen*risen);
  vec2 level=length(sight.xy)>1.e-4?normalize(sight.xy):vec2(0.,1.),within=transpose(turn)*level;
  side=atan(within.y,within.x);
  float turned=side*.15915494+1.;
  float stage=${[0, 1, 2].map(i => `smoothstep(${f(from[i])},${f(to[i])},risen)`).join('+')};
  int at=min(2,int(stage));
  mixed=stage-float(at);
  near=lookSide(at,turned);
  next=lookSide(at+1,turned);
  vec2 q=2.*meshVertex.zw-1.;
  vec2 right=turn*vec2(-within.y,within.x);
  // Below the lowest picture its frame keeps its own depth, or the tree would sink as the eye comes down.
  float reach=.5*height*low+radius*max(risen,${f(Math.tan((looks.rises[0] * Math.PI) / 180))}*low);
  return centre+vec3(right*radius*q.x-level*risen*reach*q.y,low*reach*q.y);
}`;

export const LOOK_FS = `
${BODY_LIGHT}
vec4 lookTexel(vec2 at,float column,float lod,float inset){
  if(max(abs(at.x-.5),abs(at.y-.5))>.5)return vec4(0.);
  return textureLod(uForest,forestAt(column,clamp(at,vec2(inset),vec2(1.-inset))),lod);
}
// Two sides of the tree, mixed while one gives way to the next.
vec4 lookSides(vec2 at,vec2 sides,float lod,float inset){
  vec4 texel=lookTexel(at,mod(sides.x,16.),lod,inset);
  return sides.y>0.?mix(texel,lookTexel(at,floor(sides.x/16.),lod,inset),sides.y):texel;
}
// Clumps of leaves fixed to the picture of the tree, one draw for each.
float lookClump(vec2 at){
  vec2 p=26.*at,i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  vec4 h=fract(sin(vec4(dot(i,vec2(12.9,78.2)),dot(i+vec2(1.,0.),vec2(12.9,78.2)),dot(i+vec2(0.,1.),vec2(12.9,78.2)),dot(i+1.,vec2(12.9,78.2))))*4375.5);
  return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
}
// The way foliage faces in the picture: to the right, up, towards the eye (scripts/bake_forest_species.mjs).
vec3 lookFacing(vec4 t){
  vec2 n=(t.rb/max(.02,t.g)-vec2(.45,.50))/vec2(.35,.45);
  float l=dot(n,n);
  return l>1.?vec3(n*inversesqrt(l),0.):vec3(n,sqrt(1.-l));
}
vec3 lookColour(){
  float side=float(textureSize(uForest,0).x)/14.;
  vec2 dx=dFdx(grain.xy),dy=dFdy(grain.xy);
  float lod=clamp(.5*log2(max(1.,side*side*max(dot(dx,dx),dot(dy,dy))))-.85,0.,log2(side)-3.);
  float inset=.505*exp2(ceil(lod))/side;
  vec2 q=vec2(2.*grain.x-1.,1.-2.*grain.y);
  float risen=crownRotation.y,low=sqrt(1.-risen*risen),mixed=grain.z;
  vec4 texel=vec4(0.);
  vec3 n=vec3(0.);
  if(mixed<1.){
    texel=(1.-mixed)*lookSides(grain.xy,crownAxes.xz,lod,inset);
    n=(1.-mixed)*lookFacing(texel);
  }
  if(mixed>0.){
    vec4 other;
    if(crownModel.y>=${16 * TOP}.){
      // The crown from above is the one the flat map draws. It keeps the sides of the world: turn it under the eye.
      vec2 a=vec2(cos(crownRotation.x),sin(crownRotation.x)),from=vec2(-a.y,a.x)*q.x-a*q.y*(lookTall(crownAxes.y)*low+risen);
      other=mixed*lookTexel(vec2(.5+.5*from.x,.5-.5*from.y),${TOP}.,lod,inset);
      // It faces as it was drawn, turned with it.
      vec3 f=lookFacing(other);
      n+=mixed*vec3(a.x*f.y-a.y*f.x,-a.x*f.x-a.y*f.y,f.z);
    }else{
      other=mixed*lookSides(grain.xy,vec2(crownModel.y,crownRotation.z),lod,inset);
      n+=mixed*lookFacing(other);
    }
    texel+=other;
  }
  // Lower levels lose the thin parts first: the cut comes down with them, so that a crown keeps its area. While two pictures mix, or the
  // sprays take over, the outline gives way by clumps of leaves.
  float changing=max(4.*mixed*(1.-mixed),max(4.*crownAxes.z*(1.-crownAxes.z),1.-crownModel.x));
  float threshold=mix(.5,.235,smoothstep(.35,4.7,lod+log2(256./side)));
  if(changing>0.)threshold*=1.+.8*changing*(lookClump(grain.xy)-.5);
  if(texel.a*crownModel.x<threshold)discard;
  vec3 c=texel.rgb/texel.a;
  float leaf=smoothstep(-.012,.045,c.g-c.r);
  n=normalize(n+vec3(0.,0.,1.e-3));
  float rise=q.y*low+.8*risen;
  float light=1.1*bodyLight(bodyParts(n.y*low+n.z*risen,dot(n,crownCentre),rise),rise,1.,treeStrength);
  // Against the sun a crown glows with the light its leaves let through; with the sun behind the eye it shows their shaded gaps too.
  light*=1.+treeStrength*(.43*max(0.,-crownCentre.z)-.16*max(0.,crownCentre.z));
  #ifdef GREY_TREES
  return vec3(.5*light);
  #endif
  vec3 foliage=crownAlbedo.rgb*crownHue(light)*clamp(2.04*c.g-.08,.16,1.79)*light;
  vec3 bark=c*(uNight==1?vec3(.149,.196,.31):vec3(1.))*mix(.42,.8,light);
  return mix(mix(bark,foliage,leaf),uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),crownAlbedo.a);
}`;
