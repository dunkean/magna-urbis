import { MASSES_GLSL } from '../vegetation/species';

/** Positions and radii in the crown's own axes. All levels of the standing tree use these same
 * groups of leaves. The local frame turns with the root and the lowest four groups receive the
 * primary branches. They leave openings below the leader, including in an edge-on view. */
type Tuft = readonly [x: number, y: number, z: number, radius: number];
export const BROAD_TUFTS: readonly Tuft[] = [
  [-0.57, 0.08, -0.37, 0.39],
  [0.02, -0.53, -0.26, 0.42],
  [0.49, 0.25, -0.42, 0.39],
  [-0.19, 0.56, -0.19, 0.38],
  [-0.33, -0.32, 0.11, 0.46],
  [0.39, -0.21, 0.16, 0.48],
  [0.09, 0.34, 0.27, 0.44],
  [-0.12, -0.05, 0.53, 0.44],
];

/** Normalised height of each whorl, its radial span and the height of its peak. */
export const FIR_WHORLS = Array.from({ length: 9 }, (_, i) => {
  const f = i / 8,
    base = -0.89 + 1.57 * f;
  return [base, 0.955 - 0.736 * f, i === 8 ? 1 : Math.min(0.88, base + 0.52 - 0.18 * f)] as const;
});

const table = (name: string, tufts: readonly Tuft[]): string => `const vec4 ${name}[${tufts.length}]=vec4[${tufts.length}](\n  ${tufts.map(t => `vec4(${t.map(v => v.toFixed(2)).join(',')})`).join(',\n  ')});`;

/** The patterns of the firs that have a picture on the flat map, as scripts/forest_fir.mjs draws them. */
export const FIR_SEEDS = [5.3, 41.7] as const;

/** The fir, shared by both styles of tree: its leader and its whorls. */
export const FIR_CROWN_FS = `
const vec3 whorls[${FIR_WHORLS.length}]=vec3[${FIR_WHORLS.length}](${FIR_WHORLS.map(v => 'vec3(' + v.map(x => x.toFixed(4)).join(',') + ')').join(',')});

// Tapered bough between the fork and an individual spray. Use the closest point of the two axes
// for the width test. Boughs occupy the gaps between the leaves and attach to the same bole at
// every mesh level.
void branch(vec3 p,vec3 v,float eyeAt,vec3 a,vec3 b,float width,
            inout float at,inout vec3 face,inout vec3 finish){
  vec3 ab=b-a,q=p-a;
  float along=dot(ab,v),mid=dot(q,v);
  float t=clamp((dot(q,ab)-mid*along)/max(.00001,dot(ab,ab)-along*along),0.,1.);
  float hit=t*along-mid;
  vec3 offset=q+v*hit-t*ab;
  float radius=width*(1.-.7*t);
  float chord=radius*radius-dot(offset,offset);
  if(chord<=0.)return;
  float reach=sqrt(chord);
  hit-=reach;
  if(hit<=eyeAt||hit>=at)return;
  at=hit;
  face=offset-v*reach;
  finish=vec3(1.,1.,1.);
}

// Uneven whorls on a common leader. Each sloping mantle is a finite cone
// in a tilted height frame. Test both sides so a gap between sprays can
// reveal the far side or another tier, never a hole through the whole tree.
float firCrown(vec3 p,vec3 v,float eyeAt,out vec3 face,out vec3 finish){
  float at=3.;
  face=vec3(0.);finish=vec3(0.);
  float phase=crownRotation.z;
  float fine=smoothstep(6.,38.,crownModel.x);
  float sprays=uExtraFoliage?smoothstep(20.,95.,crownModel.x):0.;
  float side=p.x*v.y-p.y*v.x;
  vec2 tilt=vec2(.085,.062);
  for(int i=0;i<uCrownCounts.y;i++){
    vec3 whorl=whorls[i];
    vec3 seed=fract(phase*vec3(.39,.17,.12)+float(i)*vec3(.619,.422,.713))-.5;
    float skirt=whorl.x+.07*seed.x;
    float width=whorl.y*(1.+.15*seed.y);
    float apex=i==${FIR_WHORLS.length - 1}?1.:min(.88,whorl.z+.07*seed.x+.12*seed.z);
    float slope=(apex-skirt)/width;
    tilt=mat2(-.74,.673,-.673,-.74)*tilt;
    if(side*side>width*width*dot(v.xy,v.xy))continue;
    float z=(apex-p.z-dot(tilt,p.xy))/slope;
    float dz=-(v.z+dot(tilt,v.xy))/slope;
    float a=dot(v.xy,v.xy)-dz*dz;
    float b=dot(p.xy,v.xy)-z*dz;
    float c=dot(p.xy,p.xy)-z*z;
    float disc=b*b-a*c;
    if(disc<0.)continue;
    float q=-b-(b<0.?-1.:1.)*sqrt(disc);
    vec2 hits=vec2(q/(abs(a)>.000001?a:.000001),c/(abs(q)>.000001?q:.000001));
    for(int j=0;j<2;j++){
      float d=hits[j],r=z+d*dz;
      if(d<=eyeAt||d>=at||r<=0.||r>width)continue;
      vec3 point=p+d*v;
      vec2 dir=point.xy/max(.0001,r);
      // Break up the ends of the skirts, with deeper cuts on the lower boughs.
      float angle=atan(dir.y,dir.x)+phase+float(i)*2.4;
      float spray=sin(9.*angle+1.7*sin(4.*angle)+.78*sin(3.*angle+phase));
      float tooth=sin(23.*angle+spray);
      float reach=.885+.09*spray+fine*(.047*tooth-.041+.026*sin(41.*angle+3.*tooth));
      if(sprays>0.){
        // Alternate long branches and recessed forks around each whorl.
        float arm=sin(7.*angle+2.*seed.x+1.6*r/width);
        float split=sin(34.*angle+5.*arm+seed.z);
        reach+=sprays*(.14*arm-.08+.055*split-.12*smoothstep(.35,.91,-arm));
        spray+=sprays*(.61*arm+.56*split);
      }
      if(r>width*reach||abs(point.z)>1.)continue;
      at=d;
      face=vec3((dir+.35*spray*vec2(dir.y,-dir.x))*slope+tilt,1.);
      float exposed=smoothstep(.15,.83,r/width);
      finish=vec3(1.,.79+.37*exposed+.123*spray+.11*seed.z+.065*fine*tooth,0.);
    }
  }
  branch(p,v,eyeAt,vec3(0.,0.,-1.),vec3(0.,0.,.97),crownModel.y,at,face,finish);
  return at;
}`;

/** The ray is shifted to its closest point to the crown centre. Intersecting small volumes in
 * these coordinates avoids the precision loss of subtracting two squared camera distances. */
export const TREE_CROWN_FS = `
${MASSES_GLSL}
${table('broadTufts', BROAD_TUFTS)}

// Resolve the woody core and the outer sprays as one union. The ray already
// intersects the parent, so most fragments never test secondary lobes.
// Moving the boundary of the chord (not clipping its first hit) leaves
// the back of the cluster intact when seen through a gap.
void sprayHit(vec3 p,vec3 v,float eyeAt,vec3 centre,float radius,float detail,
              float invV,float height,float tone,inout float at,inout vec3 face,inout vec3 finish){
  vec3 q=p-centre;
  float mid=-dot(q,v)*invV;
  vec3 nearest=q+mid*v;
  float rr=dot(nearest,nearest),r2=radius*radius;
  if(rr>=r2)return;
  if(rr>.56*r2){
    // Break the silhouette into leaf-sized sprays. The same displacement
    // on either end of the chord avoids detached translucent rims.
    vec3 tip=(centre+nearest)*crownAxes.xyz;
    float fray=grainNoise(vec2(tip.x+.63*tip.z,tip.y-.78*tip.z)*4.2+crownRotation.z);
    r2*=1.-detail*smoothstep(.56,1.,rr/r2)*(.16+.48*fray);
    if(rr>=r2)return;
  }
  float reach=sqrt((r2-rr)*invV);
  float hit=mid-reach;
  if(hit<=eyeAt)hit=mid+reach;
  if(hit>=at||hit<=eyeAt)return;
  at=hit;
  face=q+hit*v;
  face.z/=height;
  finish=vec3(1.,tone,0.);
}

// Keep the first positive hit, including an exit when the eye stands inside a tuft.
void leafGroup(vec3 p,vec3 v,float eyeAt,vec4 tuft,float height,float tone,
               float detail,vec3 variation,inout float at,inout vec3 face,inout vec3 finish){
  vec3 q=p-tuft.xyz;
  q.z/=height;
  v.z/=height;
  float before=at;
  float ia=1./dot(v,v),mid=-dot(q,v)*ia;
  vec3 nearest=q+mid*v;
  float chord=tuft.w*tuft.w-dot(nearest,nearest);
  if(chord<=0.)return;
  float reach=sqrt(chord*ia),hit=mid-reach;
  if(detail>0.){
    if(hit>=at||mid+reach<=eyeAt)return;
    vec3 origin=vec3(p.xy,p.z/height);
    vec3 hub=vec3(tuft.xy,tuft.z/height);
    // A solid centre supports five overlapping sprays at staggered heights.
    // The outer bound is the original tuft at every level of detail.
    sprayHit(origin,v,eyeAt,hub,tuft.w*(1.-.33*detail),detail,ia,height,tone*(1.-.13*detail),at,face,finish);
    vec2 dir=normalize(vec2(.63+variation.x,variation.y*2.));
    for(int j=0;j<uCrownCounts.w;j++){
      float f=float(j)*.25-(j>4?1.125:0.);
      float up=f*1.52-.76+.16*variation.z;
      vec3 axis=vec3(dir*sqrt(1.-up*up),up);
      float l=.48+.14*fract(variation.z*4.1+float(j)*.618);
      vec3 centre=hub+axis*(tuft.w*detail*l);
      sprayHit(origin,v,eyeAt,centre,tuft.w*(1.-detail*l),detail,ia,height,tone*(1.+detail*(.19*f-.087)),at,face,finish);
      dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
    }
    if(uCrownCounts.w>5&&at<before){
      // Soft shade where the masses meet, light on their rounded ends.
      vec3 out1=origin+at*v;
      float rim=smoothstep(.50,1.02,length(out1-hub)/tuft.w),whole=smoothstep(.30,.95,length(vec3(out1.xy,out1.z*height)));
      finish.y*=mix(1.,mix(.62,1.10,rim)*mix(.80,1.06,whole),detail);
    }
    return;
  }
  if(hit<=eyeAt)hit=mid+reach;
  if(hit<=eyeAt||hit>=at)return;
  // A continuous silhouette. Sampling a cutout at the front intersection
  // used to leave thin, disconnected crescents around the tangent.
  at=hit;
  face=q+hit*v;
  face.z/=height;
  finish=vec3(1.,tone,0.);
}

${FIR_CROWN_FS}
// Each palm frond arches from the same heart. In its own vertical plane
// z = base + rise*t - bend*t*t. The two roots along a sight line give
// the visible blade, including the underside of an overhanging tip.
float palmCrown(vec3 p,vec3 v,float eyeAt,out vec3 face,out vec3 finish){
  float at=3.;
  face=vec3(0.);finish=vec3(0.);
  float fine=smoothstep(22.,95.,crownModel.x);
  vec2 axis=vec2(1.,0.);
  for(int i=0;i<uCrownCounts.z;i++){
    axis=mat2(-.73737,.67549,-.67549,-.73737)*axis;
    float f=float(i)/18.,j=fract(float(i)*.359+crownRotation.z)-.5;
    float span=.97-.38*f*f*f+.06*j;
    float rise=1.65+.47*f+.22*j;
    float bend=2.29-1.29*f+.12*j;
    float x=dot(p.xy,axis)/span,s=dot(v.xy,axis)/span;
    float a=bend*s*s,b=v.z+s*(2.*bend*x-rise),c=p.z+.26+x*(bend*x-rise);
    float disc=b*b-4.*a*c;
    if(disc<0.)continue;
    float q=-.5*(b+(b<0.?-1.:1.)*sqrt(disc));
    vec2 hits=vec2(q/max(a,.0000001),c/(abs(q)<.0000001?.0000001:q));
    vec2 lateral=vec2(-axis.y,axis.x);
    for(int k=0;k<2;k++){
      float d=hits[k],t=x+s*d;
      if(d<=eyeAt||d>=at||t<0.||t>=1.)continue;
      float y=dot(p.xy+d*v.xy,lateral);
      float w=(.018+.156*sqrt(4.*t*(1.-t)))*(1.-.29*t)*(1.+.2*j);
      if(abs(y)>w)continue;
      float teeth=fract((27.+6.*j)*(t-.69*abs(y))+j+.13*sin(t*47.+float(i)));
      float blade=smoothstep(.0,.28,teeth)*(1.-smoothstep(.62,1.,teeth));
      if(abs(y)>w*mix(1.,.095+.905*sqrt(blade),fine))continue;
      at=d;
      face=vec3(axis*((2.*bend*t-rise)/span)+lateral*(.48*sign(y)),1.);
      finish=vec3(f,.78+.36*f+.1*j+.14*fine*teeth+.16*(1.-smoothstep(.0,.015,abs(y))),0.);
    }
  }
  return at;
}

// Returns the normal of the visible group in local crown coordinates. The phase belongs to the
// root, not to the view or its detail level. Umbrella pines and acacias spread on a higher fork.
float treeGroups(vec3 p,vec3 v,float eyeAt,bool parasol,
                 out vec3 face,out vec3 finish){
  float at=3.;
  face=vec3(0.);
  finish=vec3(0.);
  // Cull the empty sides of the card.
  float side=p.x*v.y-p.y*v.x,axis2=dot(v.xy,v.xy);
  if(side*side>1.082*axis2)return at;
  vec3 seed=fract(crownRotation.z*vec3(.417,.715,.239));
  float resolved=smoothstep(5.,26.,crownModel.x);
  float detail=uExtraFoliage?smoothstep(24.,94.,crownModel.x):0.;
  float vigour=(seed.x-.5)*.12+.05*(1.-resolved);
  vec3 fork=vec3(0.,0.,-1.);
  // The masses take the shape of the species at the two finest levels.
  int kind=uExtraFoliage?int(fract(crownAxes.w)*32.+.5):1;
  vec4 form=MASS_FORM[kind];
  float hang=MASS_HANG[kind];
  // Keep the outer bound uniform. Statically expanding every spray of
  // every tuft makes the first link prohibitively expensive on ANGLE.
  for(int i=0;i<uCrownCounts.x;i++){
    vec4 tuft=broadTufts[i];
    vec3 rnd=fract(seed+float(i)*vec3(.618,.382,.754))-.5;
    float width=tuft.w;
    tuft.xy+=width*.29*rnd.xy;
    tuft.z+=width*.44*rnd.z;
    tuft.w*=1.+vigour+.24*rnd.y;
    float height=1.;
    if(uExtraFoliage&&!parasol){
      tuft.xy*=mix(form.x,form.y,.5+.5*tuft.z);
      tuft.z-=hang*length(tuft.xy);
      tuft.w*=form.z;
      height=form.w;
    }
    if(parasol){
      tuft.z=.27+.67*tuft.z;
      height=.84;
    }
    // Fit the unmodified proxy, leaving roads and the neighbouring crowns their own space.
    tuft.w=min(tuft.w,1.04-length(tuft.xy));
    float extent=tuft.w*height;
    tuft.z=clamp(tuft.z,-1.+extent,1.-extent);
    leafGroup(p,v,eyeAt,tuft,height,1.+.15*rnd.x,detail,rnd,at,face,finish);
    if(i<4&&resolved>0.&&side*side<=.65*axis2){
      vec3 joint=vec3(0.,0.,-.91+float(i)*.07);
      branch(p,v,eyeAt,joint,tuft.xyz,crownModel.y*resolved*.64,at,face,finish);
    }
  }
  // The leader ends under the lowest top: higher, it showed between the masses from straight above.
  if(side*side<=.02*axis2)branch(p,v,eyeAt,fork,vec3(0.,0.,.08),crownModel.y,at,face,finish);
  return at;
}
`;
