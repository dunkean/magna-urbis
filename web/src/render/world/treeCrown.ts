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

/** Fir sprays interleave, so successive skirts never form complete horizontal rings. Heights
 * of their ellipsoids are compressed in the lower whorls. The last spray forms the leader. */
export const FIR_TUFTS: readonly Tuft[] = [
  [-0.48, 0.03, -0.67, 0.5],
  [0.12, -0.45, -0.58, 0.48],
  [0.42, 0.19, -0.69, 0.47],
  [-0.1, 0.46, -0.52, 0.45],
  [-0.23, -0.28, -0.34, 0.45],
  [0.31, -0.13, -0.25, 0.42],
  [-0.04, 0.31, -0.23, 0.43],
  [-0.21, 0.01, 0.01, 0.38],
  [0.19, 0.02, 0.09, 0.35],
  [-0.02, -0.07, 0.33, 0.36],
  [0.03, 0.04, 0.56, 0.25],
  [-0.01, 0, 0.79, 0.13],
];
/** Vertical radius relative to the horizontal radius. A flatter skirt and an upright leader. */
export const FIR_HEIGHT = [0.54, 0.54, 0.54, 0.54, 0.54, 0.54, 0.54, 0.7, 0.7, 1, 1, 1.56] as const;
export const FIR_DROOP = 0.62;

const table = (name: string, tufts: readonly Tuft[]): string => `const vec4 ${name}[${tufts.length}]=vec4[${tufts.length}](\n  ${tufts.map(t => `vec4(${t.map(v => v.toFixed(2)).join(',')})`).join(',\n  ')});`;

/** The ray is shifted to its closest point to the crown centre. Intersecting small volumes in
 * these coordinates avoids the precision loss of subtracting two squared camera distances. */
export const TREE_CROWN_FS = `
${table('broadTufts', BROAD_TUFTS)}
${table('firTufts', FIR_TUFTS)}
const float firHeight[${FIR_HEIGHT.length}]=float[${FIR_HEIGHT.length}](${FIR_HEIGHT.map(h => h.toFixed(2)).join(',')});

// Keep the first positive hit, including an exit when the eye stands inside a tuft.
void leafGroup(vec3 p,vec3 v,float eyeAt,vec4 tuft,float height,vec2 droop,float tone,
               inout float at,inout vec3 face,inout vec3 finish){
  vec3 q=p-tuft.xyz;
  // The tips of the lower fir boughs hang away from the stem. Shear the ray into their
  // local frame and transform the normal back with the transpose.
  q.z=(q.z+dot(q.xy,droop))/height;
  v.z=(v.z+dot(v.xy,droop))/height;
  float ia=1./dot(v,v),mid=-dot(q,v)*ia;
  vec3 nearest=q+mid*v;
  float chord=tuft.w*tuft.w-dot(nearest,nearest);
  if(chord<=0.)return;
  float reach=sqrt(chord*ia),hit=mid-reach;
  if(hit<=eyeAt)hit=mid+reach;
  if(hit<=eyeAt||hit>=at)return;
  at=hit;
  face=q+hit*v;
  face.z/=height;
  face.xy+=face.z*droop;
  // How far inside the edge this ray lands, and which side of the tree this bouquet grew on.
  finish=vec3(chord/(tuft.w*tuft.w),tone,0.);
}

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

// Returns the normal of the visible group in local crown coordinates. The phase belongs to the
// root, not to the view or its detail level. Umbrella pines and acacias spread on a higher fork.
float treeGroups(vec3 p,vec3 v,float eyeAt,bool fir,bool parasol,
                 out vec3 face,out vec3 finish){
  float at=3.;
  face=vec3(0.);
  finish=vec3(0.);
  // Cull the empty sides of the card around a tall spire before visiting any of its groups.
  float side=p.x*v.y-p.y*v.x,axis2=dot(v.xy,v.xy);
  if(side*side>1.082*axis2)return at;
  vec3 seed=fract(crownRotation.z*vec3(.417,.715,.239));
  float resolved=smoothstep(5.,26.,crownModel.x);
  float vigour=(seed.x-.5)*.12+.05*(1.-resolved);
  vec3 fork=vec3(0.,0.,-1.);
  for(int i=0;i<${FIR_TUFTS.length};i++){
    if(!fir&&i>=${BROAD_TUFTS.length})break;
    vec4 tuft=fir?firTufts[i]:broadTufts[min(i,${BROAD_TUFTS.length - 1})];
    vec3 rnd=fract(seed+float(i)*vec3(.618,.382,.754))-.5;
    float width=tuft.w;
    tuft.xy+=width*.29*rnd.xy;
    tuft.z+=width*.44*rnd.z;
    tuft.w*=1.+vigour+.24*rnd.y;
    float height=1.;
    vec2 droop=vec2(0.);
    if(fir){
      height=firHeight[i];
      droop=${FIR_DROOP}*tuft.xy;
    }else if(parasol){
      tuft.z=.27+.67*tuft.z;
      height=.84;
    }
    // Fit the unmodified proxy, leaving roads and the neighbouring crowns their own space.
    tuft.w=min(tuft.w,1.04-length(tuft.xy));
    float extent=tuft.w*sqrt(height*height+dot(droop,droop));
    tuft.z=clamp(tuft.z,-1.+extent,1.-extent);
    leafGroup(p,v,eyeAt,tuft,height,droop,1.+.23*rnd.x,at,face,finish);
    if(i<4&&resolved>0.&&side*side<=.65*axis2){
      vec3 joint=vec3(0.,0.,fir?-.83:-.91+float(i)*.07);
      branch(p,v,eyeAt,joint,tuft.xyz,crownModel.y*resolved*.64,at,face,finish);
    }
  }
  if(side*side<=.02*axis2)branch(p,v,eyeAt,fork,vec3(0.,0.,fir?.81:.47),crownModel.y,at,face,finish);
  return at;
}
`;
