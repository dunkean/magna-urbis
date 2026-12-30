import forestFrame from './forestFrame.glsl?raw';

/**
 * Each row describes one generated tree. Its three orthogonal projections
 * have three depth slabs and a complete profile each (scripts/bake_forest.mjs).
 * Planes are fixed in the tree's coordinate system, independent of the eye.
 * The closest two levels carry a separate tapered, rooted bole.
 */
function forestMesh(sides: number, rings: number) {
  const vertices: number[] = [], indices: number[] = [];
  // The overhead projection is always whole. Omit its two unused slices
  // from the buffer instead of projecting and clipping eight vertices.
  const cards = sides ? 7 : 3;
  for (let i = 0; i < cards; i++) {
    const start = vertices.length / 4;
    // The first three quads can instead carry the established six-triangle
    // orchard proxy. Mixed blocks need no sorting or extra draw calls.
    const first = [0, 4, 6][i];
    for (let k = 0; k < 4; k++)
      vertices.push(i < 3 ? first + k : -9, i === 6 ? 20 : (sides ? 13 : 10) + i, k % 2, k >> 1);
    indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
  }
  for (let j = 0; j < rings; j++) {
    const base = vertices.length / 4;
    for (let i = 0; i < sides; i++) {
      const t = (2 * Math.PI * i) / sides;
      vertices.push(-9, 24 + j / (rings - 1), Math.cos(t), Math.sin(t));
      if (!j) continue;
      const a = base + i, b = base + ((i + 1) % sides);
      indices.push(a - sides, b - sides, a, b - sides, b, a);
    }
  }
  // Use the nearest mesh's remaining 48 triangles for real sprigs on
  // the outside of the crown. Their centres come from the offline tree.
  if (sides === 8) for (let j = 0; j < 24; j++) {
    const start = vertices.length / 4;
    for (let k = 0; k < 4; k++) vertices.push(-9, 30 + j, k % 2, k >> 1);
    indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
  }
  return { segments: 0, vertices, indices };
}

export const FOREST_MESHES = [forestMesh(8, 5), forestMesh(4, 3), forestMesh(0, 0)];

// Offset from mid-height to the leafy table in the two acacia models.
// The distant ray intersection must hit the same plane as the mesh.
const tableOffset = `
uniform highp int uUltraForest;
float tableOffset(float row){
  if(row==3.)return .345;
  if(row==6.)return .30;
  if(uUltraForest==0)return 0.;
  // Upper crown heights from the baked shoot positions. The palm
  // canopy sits above the fork, not halfway through the clear stem.
  if(row>=7.)return row==7.?.25:.28;
  if(row>=4.)return row==4.?0.:.13;
  return row==0.?.20:row==1.?.11:.05;
}`;

export const FOREST_VS = `
${tableOffset}
${forestFrame}
// The dry species use their own fine foliage. Omit additional twig sprites.
uniform vec3 uTips[144];
// The most frontal axis always contributes every branch. Edge-on
// cross-sections fade before their sprays become detached bars.
vec3 sheetVisibility(vec3 sight,mat2 turn,float radius,float height){
  vec2 side=abs(transpose(turn)*sight.xy)*smoothstep(.06,.68,uRelief.y);
  vec3 incidence=vec3(side.yx,abs(sight.z)*clamp(2.*radius/max(.01,height),.42,1.));
  float strongest=max(.001,max(max(incidence.x,incidence.y),incidence.z));
  return smoothstep(vec3(.32),vec3(.89),incidence/strongest);
}
// Use a single seasonal reflectance in the mesh and every distant projection.
// Compress the lime highlights on living foliage without tinting snow or bark.
vec3 standPigment(vec3 root,float r,float metres,int flags,float seed,bool needle){
  vec3 leaf=seasonColour(treeColor.rgb,flags,seed/6.2831853,woodShare(r,metres))*uSheetTint;
  if(uUltraForest!=0){
    float green=smoothstep(.01,.12,leaf.g-leaf.b);
    vec3 canopy=leaf*vec3(.82,.83,.97);
    canopy=mix(vec3(dot(canopy,vec3(.26,.65,.09))),canopy,.75);
    leaf=mix(leaf,canopy,green);
  }
  float snow=min(.95,snowCover(treeBase.z)*(needle?uFruitSnow.z:uFruitSnow.w)/.45);
  return mix(leaf,vec3(.83,.87,.89),snow);
}
void standTree(vec3 root,float h,float r,bool needle,bool parasol,bool palm,int flags){
  float seed=treeShape.w;
  vec2 phase=vec2(cos(seed),sin(seed));
  mat2 turn=mat2(phase.x,phase.y,-phase.y,phase.x);
  float variant=fract(seed*3.77);
  bool acacia=parasol&&!needle&&!palm;
  vec2 model=forestFrame(seed,needle,acacia,palm);
  float row=model.x,radius=model.y*r;
  float height=h*uRelief.y;
  float marker=meshVertex.y;
  float width=min(radius,.35*h)*(row==0.?.049:row==1.?.05:row==2.?.054:row==3.?.042:row==4.?.043:.041);
  if(acacia)width=.037*radius;
  if(palm)width=.048*radius;
  crownCentre=root+vec3(0.,0.,height*.5);
  crownRotation=vec3(phase,seed*13.);
  float metres=length(crownCentre-eye);
  float fog=min(.62,1.-exp(-.11*metres*metres/(fogDistance*fogDistance)));
  vec3 air=uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88);
  vec3 night=uNight==1?vec3(.149,.196,.31):vec3(1.);
  vec3 pos;
  if(uSegments==-5){
    bool wood=meshVertex.w<.5;
    vec2 offset=turn*meshVertex.xy*radius;
    float z=meshVertex.z;
    pos=root+vec3(offset,z*height);
    vec3 n=vec3(turn*meshNormal.xy,meshNormal.z);
    float direct=dot(n,treeLight);
    // Foliage transmits some backlight. The baked sky exposure gives the
    // inside of the crown and each branch its own ambient occlusion.
    float lit=wood?.65+.72*max(0.,direct):.83+.41*abs(direct)+.24*dot(offset,treeLight.xy)/max(radius,.01);
    vec3 tint=wood?uTrunk*(1.15+.25*variant):standPigment(root,r,metres,flags,seed,needle);
    colour=tint*night*mix(1.,lit,treeStrength)*(.39+.91*meshNormal.w);
    crownAlbedo=vec4(air,fog);
    grain=vec3(meshUV*16.,z);
    crownAxes=vec4(meshVertex.w,row,radius,6.);
    crownModel=vec2(0.);
  }else if(marker>=24.&&marker<30.){
    // Taper and root flare remain continuous across the two close meshes.
    float t=marker-24.;
    float z=t*t;
    vec2 dir=turn*meshVertex.zw;
    float toe=fract(dot(meshVertex.zw,vec2(4.37,7.53))+seed);
    float radiusAt=width*(1.04-.46*z+(1.-smoothstep(0.,.10,z))*(.27+.79*toe));
    vec2 off=dir*radiusAt+phase*width*(.28*sin(7.*z));
    float fork=palm?(row==7.?.71:.64):acacia?(row==3.?.33:.25):.52;
    float rise=mix(-.18,fork*h,z);
    pos=root+vec3(off,rise*uRelief.y);
    grain=vec3(off,rise);
    crownAxes=vec4(0.,width,1.,-2.);
    float lit=mix(1.,.69+.67*max(0.,dot(dir,treeLight.xy)),treeStrength);
    colour=mix(uTrunk*(1.03+.29*variant)*night*lit,air,fog);
    crownAlbedo=vec4(colour,fog);
    crownModel=vec2(0.);
  }else{
    if(marker>=30.){
      // Fix the centre to a real shoot. Only its tiny leaf fan faces the
      // eye so that a grazing view never turns a sprig into a long spike.
      if(acacia||palm){gl_Position=vec4(2.,2.,2.,1.);return;}
      vec3 tip=uTips[24*int(row)+int(marker)-30];
      float reach=1.-smoothstep(3.,7.,metres/max(.5,h));
      if(reach<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
      float t=fract(marker*.618034+seed);
      float z=clamp((tip.z+.97)/1.94,0.,1.);
      vec3 centre=root+vec3(turn*tip.xy*radius,z*height);
      float span=reach*(.235+.165*t)*radius;
      vec2 q=(meshVertex.zw-.5)*span;
      vec2 radial=turn*tip.xy;
      float lean=1.28*dot(radial,uFacing.xy)+.72*(t-.5);
      if(needle)lean+=1.13*(t<.5?-1.:1.);
      vec2 tilt=vec2(cos(lean),sin(lean));
      q=mat2(tilt.x,-tilt.y,tilt.y,tilt.x)*q;
      pos=centre+vec3(uFacing.xy*q.x,0.)+uTreeUp*q.y;
      grain=vec3(meshVertex.z,1.-meshVertex.w,z);
      crownAxes=vec4(13.,row,radius,4.);
      crownModel=vec2(1.,0.);
    }else if(marker==22.){
      // Three complete local planes share one conservative raster bound.
      // Keep exactly their incidence weights, including through a diagonal.
      grain=sheetVisibility(eye-crownCentre,turn,radius,height);
      pos=profileQuad(crownCentre,1.04*radius,height/1.94);
      crownAxes=vec4(height,row,radius,5.);
      crownModel=vec2(0.);
    }else{
      int card=int(marker)-10;
      bool full=card<3;
      int axis=full?card:(card-3)/3;
      int layer=full?3:(card-3)%3;
      vec3 visibility=sheetVisibility(eye-crownCentre,turn,radius,height);
      float visible=visibility[axis];
      if(visible<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
      // The sparse umbrella exposes every cut bough if partial slices are
      // drawn over the intact tree. Use one complete profile per axis and
      // put the horizontal one at the canopy instead of bisecting the fork.
      // Use column 11 for every overhead LOD, exactly as on the ground.
      // The two vertical axes keep their depth slices for oblique views.
      if(acacia&&!full&&layer!=1){gl_Position=vec4(2.,2.,2.,1.);return;}
      float depth=full?0.:(palm?.30:.435)*(float(layer)-1.);
      if(axis==2)depth=1.94*tableOffset(row);
      if((acacia||palm||axis==2)&&layer==1)layer=3;
      vec2 p=2.*meshVertex.zw-1.;
      vec3 loc=axis==0?vec3(p.x,-depth,p.y):axis==1?vec3(depth,p.x,p.y):vec3(p,depth);
      vec2 offset=turn*loc.xy*radius;
      float z=(loc.z+.97)/1.94;
      pos=root+vec3(offset,z*height);
      grain=vec3(meshVertex.z,1.-meshVertex.w,z);
      // Flat cell origin and scale; the fragment decoder clamps each mip
      // to this cell, including the thin, backlit edge of a spray.
      crownAxes=vec4(float(4*axis+layer),row,radius,4.);
      crownModel=vec2(visible,axis==2?2.*radius:height);
    }
    colour=standPigment(root,r,metres,flags,seed,needle);
    crownAlbedo=vec4(colour*night,fog);
  }
  ray=pos-eye;
  gl_Position=uProjection*vec4(pos,1.);
}
`;

export const FOREST_FS = `
${tableOffset}
uniform highp sampler2D uForest;
// Sample the tile in a different local frame at each corner of a
// triangular lattice. Blending across shared edges avoids both the square
// repeat and camera-relative swimming. Only resolved leaves pay this cost.
float twigPatch(vec2 branch, vec2 id, float level,float edge){
  vec3 hash=fract(id.xyx*vec3(.1031,.1030,.0973));
  hash+=dot(hash,hash.yzx+33.33);
  vec2 shift=fract((hash.xx+hash.yz)*hash.zy);
  vec2 dir=normalize(shift-.5+vec2(.0001));
  vec2 st=fract(mat2(dir.x,dir.y,-dir.y,dir.x)*branch+shift);
  st=clamp(st,vec2(edge),vec2(1.-edge));
  vec4 spray=textureLod(uForest,(vec2(12.,crownAxes.y)+st)/vec2(14.,9.),level);
  return spray.g+.32*(1.-spray.a);
}
float sprigs(vec2 branch,float level,float edge){
  vec2 skew=vec2(branch.x-.57735*branch.y,1.1547*branch.y);
  vec2 i=floor(skew), f=fract(skew);
  float flip=step(1.,f.x+f.y);
  vec2 uv=mix(f,1.-f,flip);
  vec3 w=vec3(1.-uv.x-uv.y,uv);
  w*=w;
  w/=dot(w,vec3(1.));
  return dot(w,vec3(twigPatch(branch,i+flip,level,edge),
                    twigPatch(branch,i+vec2(1.-flip,flip),level,edge),
                    twigPatch(branch,i+vec2(flip,1.-flip),level,edge)));
}
// The seasonal pigment sets the hue. The source retains leaf-scale
// occlusion, bark, branch forks and openings to the sky at every level.
vec3 sheetLight(vec3 c,vec3 local,float z,float leaf,float light){
  vec3 n=normalize(vec3(local.xy/max(.001,crownAxes.z),.14+1.2*(z-.45)));
  float lit=mix(1.,.66+.60*max(0.,dot(n,treeLight)),treeStrength);
  vec3 bark=c*(uNight==1?vec3(.149,.196,.31):vec3(1.));
  vec3 foliage=crownAlbedo.rgb*clamp(2.04*c.g-.08,.22,1.79)*light;
  vec3 base=mix(bark,foliage,leaf)*lit;
  return mix(base,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),crownAlbedo.a);
}
// The distant sheets already contain the whole tree, including its stem.
// Intersect the same planes as the six-triangle mesh. Only one hit reaches
// the colour and depth buffer, with no view-dependent change of specimen.
vec3 forestProfile(){
  float height=crownAxes.x,radius=crownAxes.z;
  mat2 inverseTurn=mat2(crownRotation.x,-crownRotation.y,crownRotation.y,crownRotation.x);
  vec3 from=eye-crownCentre;
  vec3 p=vec3(inverseTurn*from.xy,from.z);
  vec3 d=vec3(inverseTurn*ray.xy,ray.z);
  float side=float(textureSize(uForest,0).x)/14.;
  float metres=max(length(dFdx(ray)),length(dFdy(ray)));
  float best=1.e8;
  float planZ=tableOffset(crownAxes.y)*height;
  vec4 texel=vec4(0.);
  for(int axis=0;axis<3;axis++){
    if(grain[axis]<=0.)continue;
    int k=axis==2?2:1-axis;
    if(abs(d[k])<.00001)continue;
    float t=((axis==2?planZ:0.)-p[k])/d[k];
    if(t<=0.||t>=best)continue;
    vec3 local=p+t*d;
    vec2 uv=axis==2?local.xy/(2.*radius):vec2(local[axis]/(2.*radius),.97*local.z/height);
    if(max(abs(uv.x),abs(uv.y))>.5)continue;
    float span=axis==2?2.*radius:min(2.*radius,height);
    float lod=clamp(log2(max(1.,side*metres/max(.001,span)))-.85,0.,log2(side)-3.);
    float inset=.505*exp2(ceil(lod))/side;
    vec2 cell=clamp(vec2(.5+uv.x,.5-uv.y),vec2(inset),vec2(1.-inset));
    vec4 ink=textureLod(uForest,(vec2(float(4*axis+3),crownAxes.y)+cell)/vec2(14.,9.),lod);
    float threshold=mix(.54,.235,smoothstep(.35,4.7,lod+log2(256./side)));
    if(ink.a*grain[axis]<threshold)continue;
    texel=ink;
    best=t;
  }
  if(texel.a<=0.)discard;
  vec4 clip=uProjection*vec4(eye+best*ray,1.);
  gl_FragDepth=.5+.5*clip.z/clip.w;
  vec3 local=from+best*ray;
  vec3 c=texel.rgb/texel.a;
  return sheetLight(c,local,.5+local.z/height,smoothstep(-.012,.045,c.g-c.r),1.);
}
vec3 nearTreeColour(){
  vec3 c=colour;
  if(crownAxes.x<.5){
    // Grain follows branch UVs through forks. Suppress unresolved ridges.
    vec2 st=grain.xy*vec2(30.,4.);
    float detail=1.-smoothstep(.2,1.3,length(fwidth(st)));
    st.x+=1.2*grainNoise(st*.26);
    float fibre=grainNoise(st);
    c*=1.+detail*(.52*fibre+.26*grainNoise(st*vec2(3.1,2.4)));
  }else if(crownAxes.y<7.){
    // Same unmixed cutout as the projection. Palm pinnae are solid geometry.
    vec2 uv=.015+.97*grain.xy;
    float side=float(textureSize(uForest,0).x)/14.;
    float width=side*max(length(dFdx(uv)),length(dFdy(uv)));
    float lod=clamp(log2(max(1.,width))-.55,0.,log2(side)-3.);
    float edge=.51*exp2(ceil(lod))/side;
    vec2 cell=clamp(uv,vec2(edge),vec2(1.-edge));
    vec4 spray=textureLod(uForest,(vec2(13.,crownAxes.y)+cell)/vec2(14.,9.),lod);
    if(spray.a<mix(.48,.25,smoothstep(1.,5.,lod)))discard;
    c*=clamp(2.15*spray.g/spray.a-.14,.48,1.52);
  }
  return mix(c,crownAlbedo.rgb,crownAlbedo.a);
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
  vec4 texel=textureLod(uForest,(crownAxes.xy+cell)/vec2(14.,9.),lod);
  float threshold=mix(.54,.235,smoothstep(.35,4.7,lod+log2(256./side)));
  if(texel.a*crownModel.x<threshold)discard;
  vec3 c=texel.rgb/texel.a;
  bool shoot=crownAxes.x==13.;
  float leaf=shoot?1.:smoothstep(-.012,.045,c.g-c.r);
  float light=shoot?1.11:1.;
  // Resolve actual twigs only inside a close crown. Coordinates in metres
  // follow the tree through a change of mip, camera angle or texture budget.
  float close=1.-smoothstep(.0018,.005,sqrt(footprint));
  if(close>0. && leaf>0. && !shoot && crownAxes.y<7.){
    vec2 span=vec2(2.*crownAxes.z,crownModel.y)*.65;
    vec2 branch=uv*span+crownRotation.xy*3.1+crownAxes.x*.28;
    float level=clamp(.5*log2(max(1.,side*side*max(dot(dx*span,dx*span),dot(dy*span,dy*span))))-.45,0.,4.);
    float edge=.51*exp2(ceil(level))/side;
    float twig=sprigs(branch,level,edge);
    light*=mix(1.,clamp(2.18*twig-.19,.52,1.41),close);
    if(texel.a<threshold+close*(.5-twig)*.75)discard;
  }
  return sheetLight(c,eye+ray-crownCentre,grain.z,leaf,light);
}
`;
