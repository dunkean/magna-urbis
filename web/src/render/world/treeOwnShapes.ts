import { speciesId } from '../vegetation/species';

/** Species the round stylised crown cannot stand for: a few plain volumes of their own, the same at every detail level. Their size is that of
 * the pictures of the realistic style. */
const SAGUARO = 1,
  CANDELABRA = 2,
  PRICKLY = 3,
  THORN = 4,
  /** crownAxes.w of these crowns, above the kinds of treesShader.ts. */
  OWN_KIND = 10;

/** Number of the shape (0: none), and its colour over the pigment of the zone. */
export const OWN_SHAPE_VS = `
int ownShape(int species){
  return species==${speciesId('saguaro')}?${SAGUARO}:species==${speciesId('candelabra')}?${CANDELABRA}:species==${speciesId('pricklyPear')}?${PRICKLY}:
         species==${speciesId('umbrellaAcacia')}||species==${speciesId('forkedAcacia')}?${THORN}:0;
}
bool ownStem(int own){return own==0||own==${THORN};}
vec3 ownHue(int own){return own==${THORN}?vec3(1.34,1.36,.74):own==${PRICKLY}?vec3(1.3,1.46,1.02):vec3(1.,1.24,.72);}
float ownKind(int own){return ${OWN_KIND}.+float(own);}
`;

/** One mass of the shape per turn of the loop, in metres around the centre of the crown. */
export const OWN_SHAPE_FS = `
// Ray (unit d) against a rounded stem from a to b.
void stemHit(vec3 o,vec3 d,vec3 a,vec3 b,float r,float tone,inout float at,inout vec3 face,inout float finish){
  vec3 ba=b-a,oa=o-a;
  float baba=dot(ba,ba),bard=dot(ba,d),baoa=dot(ba,oa),rdoa=dot(d,oa);
  float k2=baba-bard*bard,k1=baba*rdoa-baoa*bard,k0=baba*(dot(oa,oa)-r*r)-baoa*baoa,disc=k1*k1-k2*k0;
  if(disc<0.)return;
  float t=(-k1-sqrt(disc))/max(k2,1.e-6),y=baoa+t*bard;
  if(y<0.||y>baba){
    vec3 oc=y<0.?oa:o-b;
    k1=dot(d,oc);disc=k1*k1-dot(oc,oc)+r*r;
    if(disc<0.)return;
    t=-k1-sqrt(disc);
  }
  if(t>=at)return;
  at=t;finish=tone;
  vec3 p=oa+t*d;
  face=(p-ba*clamp(dot(p,ba)/baba,0.,1.))/r;
}
// A round cushion: radius r, flattened by k along the unit axis w. fray: depth of the sprays that break its outline.
void cushionHit(vec3 o,vec3 d,vec3 c,vec3 w,float r,float k,float fray,float tone,inout float at,inout vec3 face,inout float finish){
  vec3 q=o-c;
  q+=w*dot(q,w)*(k-1.);
  vec3 v=d+w*dot(d,w)*(k-1.);
  float a=dot(v,v),b=dot(q,v),r2=r*r;
  vec3 near=q-(b/a)*v;
  float rr=dot(near,near);
  if(rr>=r2)return;
  if(fray>0.){
    vec3 tip=c+near;
    r2*=1.-fray*smoothstep(.40,1.,rr/r2)*grainNoise(vec2(tip.x+.63*tip.z,tip.y-.78*tip.z)*3.6+crownRotation.z);
    if(rr>=r2)return;
  }
  float t=-b/a-sqrt((r2-rr)/a);
  if(t>=at)return;
  at=t;finish=tone;
  vec3 p=q+t*v;
  face=normalize(p+w*dot(p,w)*(k-1.));
}
void ownCrown(int own){
  mat2 turn=mat2(crownRotation.x,crownRotation.y,-crownRotation.y,crownRotation.x);
  float metres=length(ray),R=crownAxes.x,Z=crownAxes.z,seed=crownRotation.z;
  vec3 sight=ray/metres,start=eye-crownCentre;
  float mid=-dot(start,sight);
  start+=mid*sight;
  vec3 d=vec3(turn*sight.xy,sight.z),o=vec3(turn*start.xy,start.z),face=vec3(0.,0.,1.);
  const float NONE=1.e6;
  float at=NONE,tone=1.;
  for(int i=0;i<uCrownCounts.x;i++){
    float f=float(i),turned=2.39996*f+seed;
    vec3 rnd=fract(seed*vec3(.417,.715,.239)+f*vec3(.618,.382,.754));
    vec2 dir=vec2(cos(turned),sin(turned));
    if(own==${SAGUARO}){
      if(i>3)break;
      if(i==0)stemHit(o,d,vec3(0.,0.,-1.1*Z),vec3(0.,0.,Z-.27*R),.27*R,1.,at,face,tone);
      else if(i<3||rnd.x>.4){
        // An arm leaves the stem, then grows straight up.
        vec3 elbow=vec3(dir*.76*R,Z*mix(-.32,.12,rnd.y));
        stemHit(o,d,vec3(0.,0.,elbow.z-.12*R),elbow,.2*R,.92,at,face,tone);
        stemHit(o,d,elbow,vec3(elbow.xy,Z*mix(.38,.78,rnd.z)),.2*R,1.,at,face,tone);
      }
    }else if(own==${CANDELABRA}){
      if(i==0)stemHit(o,d,vec3(0.,0.,-1.1*Z),vec3(0.,0.,-.3*Z),.15*R,.8,at,face,tone);
      else{
        float span=i<6?.84:.36;
        vec3 elbow=vec3(dir*span*R,Z*mix(-.25,.05,rnd.y));
        stemHit(o,d,vec3(0.,0.,-.42*Z),elbow,.12*R,.86,at,face,tone);
        stemHit(o,d,elbow,vec3(elbow.xy,Z*(i<6?mix(.45,.78,rnd.z):.86)),.13*R,1.,at,face,tone);
      }
    }else if(own==${PRICKLY}){
      // Pads on pads, three storeys of them.
      float storey=i<2?0.:i<5?1.:2.,size=min(.44*R,.48*Z);
      float away=(i<2?.26:i<5?.50:.42)*R;
      float facing=turned+1.57+1.1*(rnd.x-.5);
      cushionHit(o,d,vec3(dir*away,-Z+size+storey*(Z-size)*.95+.12*Z*(rnd.y-.5)),normalize(vec3(cos(facing),sin(facing),.35*(rnd.z-.5))),size*(.86+.2*rnd.z),3.4,0.,.86+.08*storey,at,face,tone);
    }else{
      // An umbrella of flat sprays: three on top, the others around and a little lower, on boughs that fan out of the stem.
      bool top=i<3;
      float wide=(top?.40:.35+.07*rnd.x)*R,thin=min(.36*wide,.34*Z);
      vec3 middle=vec3(dir*(top?.27:.60+.05*rnd.z)*R,top?Z*(.90-.16*rnd.y)-thin:Z*mix(.02,.44,rnd.y));
      cushionHit(o,d,middle,normalize(vec3(dir*(top?.05:.18),1.)),wide,wide/thin,.62,(top?1.07:.93)+.12*(rnd.z-.5),at,face,tone);
      if(i!=1&&i!=2)stemHit(o,d,vec3(0.,0.,-1.05*Z),middle,.035*R,-1.,at,face,tone);
    }
  }
  float t=(mid+at)/metres;
  if(at==NONE||t<=0.){
    if(own==${THORN}){profileMiss();return;}
    discard;
  }
  vec3 p=o+at*d;
  vec3 normal=vec3(transpose(turn)*face.xy,face.z);
  vec4 clip=uProjection*vec4(eye+t*ray,1.);
  gl_FragDepth=.5+.5*clip.z/clip.w;
  float lit=mix(1.,(.82+.52*max(dot(normal,treeLight),0.))/(.82+.52*max(treeLight.z,0.)),treeStrength)*(.84+.16*face.z);
  vec3 base;
  if(tone<0.)base=uTrunk*(uNight==1?vec3(.149,.196,.31):vec3(1.))*lit;
  else{
    base=crownAlbedo.rgb*lit*tone;
    if(own==${THORN})base*=crownLight(p*(4./R)+seed,p,metres*metres*t*t,false);
    // The ribs of a fleshy stem, once they are wide enough to be seen.
    else if(own!=${PRICKLY})base*=1.+.16*smoothstep(50.,170.,crownModel.x)*cos(9.*atan(face.y,face.x));
  }
  color=vec4(mix(base,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),crownAlbedo.a),1.);
}
`;
