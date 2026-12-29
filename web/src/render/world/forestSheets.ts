/**
 * Each row describes one generated tree. Its three orthogonal projections
 * have three depth slabs and a complete profile each (scripts/bake_forest.mjs).
 * Planes are fixed in the tree's coordinate system, independent of the eye.
 * The closest two levels carry a separate tapered, rooted bole.
 */
function forestMesh(sides: number, rings: number) {
  const vertices: number[] = [], indices: number[] = [];
  const cards = sides ? 9 : 3;
  for (let i = 0; i < cards; i++) {
    const start = vertices.length / 4;
    // The first three quads can instead carry the established six-triangle
    // palm/orchard proxy. Mixed blocks need no sorting or extra draw calls.
    const first = [0, 4, 6][i];
    for (let k = 0; k < 4; k++)
      vertices.push(i < 3 ? first + k : -9, (sides ? 13 : 10) + i, k % 2, k >> 1);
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

export const FOREST_VS = `
uniform vec3 uTips[144];
void standTree(vec3 root,float h,float r,bool needle,bool parasol,int flags){
  float seed=treeShape.w;
  vec2 phase=vec2(cos(seed),sin(seed));
  mat2 turn=mat2(phase.x,phase.y,-phase.y,phase.x);
  float variant=fract(seed*3.77);
  float row=needle?4.+step(.5,variant):parasol?3.:r<.19*h&&variant<.46?1.:floor(variant*3.);
  // Keep the generator's individual heights and root positions. Limit how
  // much of a very narrow crown is stretched vertically.
  float radius=clamp(h*(needle?.305:parasol?.44:.41),r*1.12,r*(needle?1.77:1.85));
  float height=h*uRelief.y;
  float marker=meshVertex.y;
  float width=min(radius,.35*h)*(row==0.?.049:row==1.?.05:row==2.?.054:row==3.?.042:row==4.?.043:.041);
  crownCentre=root+vec3(0.,0.,height*.5);
  crownRotation=vec3(phase,seed*13.);
  float metres=length(crownCentre-eye);
  float fog=min(.62,1.-exp(-.11*metres*metres/(fogDistance*fogDistance)));
  vec3 air=uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88);
  vec3 night=uNight==1?vec3(.149,.196,.31):vec3(1.);
  vec3 pos;
  if(marker>=24.&&marker<30.){
    float t=marker-24.;
    float z=t*t;
    vec2 dir=turn*meshVertex.zw;
    float toe=fract(dot(meshVertex.zw,vec2(4.37,7.53))+seed);
    float radiusAt=width*(1.04-.46*z+(1.-smoothstep(0.,.10,z))*(.27+.79*toe));
    vec2 off=dir*radiusAt+phase*width*(.28*sin(7.*z));
    float rise=mix(-.18,.52*h,z);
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
    }else{
      int card=int(marker)-10;
      bool full=card<3;
      int axis=full?card:(card-3)/3;
      int layer=full?3:(card-3)%3;
      // A cross-section seen edge-on projects as a detached bar. Fade the
      // secondary projection in local tree space. The most frontal axis always
      // contributes all its branches, even as the camera crosses a diagonal.
      vec3 sight=eye-crownCentre;
      vec2 side=abs(transpose(turn)*sight.xy);
      vec3 incidence=vec3(side.yx,abs(sight.z)*clamp(2.*radius/max(.01,height),.42,1.));
      float strongest=max(.001,max(max(incidence.x,incidence.y),incidence.z));
      float visible=smoothstep(.32,.89,incidence[axis]/strongest);
      if(visible<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
      float depth=full?0.:.435*(float(layer)-1.);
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
    float share=woodShare(r,metres);
    vec3 leaf=seasonColour(treeColor.rgb,flags,seed/6.2831853,share);
    leaf*=mix(vec3(1.),needle?uWoodNeedle:uWoodTint,share);
    float snow=min(.95,snowCover(treeBase.z)*(needle?uFruitSnow.z:uFruitSnow.w)/.45);
    leaf=mix(leaf,vec3(dot(leaf,vec3(.24,.62,.14))),.22);
    colour=mix(leaf*vec3(1.02,.96,.96),vec3(.83,.87,.89),snow);
    crownAlbedo=vec4(colour*night,fog);
  }
  ray=pos-eye;
  gl_Position=uProjection*vec4(pos,1.);
}
`;

export const FOREST_FS = `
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
  vec4 spray=textureLod(uForest,(vec2(12.,crownAxes.y)+st)/vec2(14.,6.),level);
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
vec3 forestColour(){
  vec2 uv=grain.xy;
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  float side=float(textureSize(uForest,0).y)/6.;
  float footprint=max(dot(dx,dx),dot(dy,dy));
  // A two-texel crown makes a hard rectangle at the end of the range.
  // Keep eight samples across every profile, even on the smallest sheet.
  float lod=clamp(.5*log2(max(1.,side*side*footprint))-.85,0.,log2(side)-3.);
  float inset=.505*exp2(ceil(lod))/side;
  vec2 cell=clamp(uv,vec2(inset),vec2(1.-inset));
  vec4 texel=textureLod(uForest,(crownAxes.xy+cell)/vec2(14.,6.),lod);
  float threshold=mix(.54,.235,smoothstep(.35,4.7,lod+log2(256./side)));
  if(texel.a*crownModel.x<threshold)discard;
  vec3 c=texel.rgb/texel.a;
  bool shoot=crownAxes.x==13.;
  float leaf=shoot?1.:smoothstep(-.012,.045,c.g-c.r);
  // Let the seasonal pigment of the map set the hue. The source retains
  // its leaf-scale occlusion, bark, branch forks and openings to the sky.
  vec3 local=eye+ray-crownCentre;
  vec3 n=normalize(vec3(local.xy/max(.001,crownAxes.z),.14+1.2*(grain.z-.45)));
  float lit=mix(1.,.66+.60*max(0.,dot(n,treeLight)),treeStrength);
  vec3 bark=c*(uNight==1?vec3(.149,.196,.31):vec3(1.));
  vec3 foliage=crownAlbedo.rgb*clamp(2.04*c.g-.08,.22,1.79);
  // Resolve actual twigs only inside a close crown. Coordinates in metres
  // follow the tree through a change of mip, camera angle or texture budget.
  float close=1.-smoothstep(.0018,.005,sqrt(footprint));
  if(close>0. && leaf>0. && !shoot){
    vec2 span=vec2(2.*crownAxes.z,crownModel.y)*.65;
    vec2 branch=uv*span+crownRotation.xy*3.1+crownAxes.x*.28;
    float level=clamp(.5*log2(max(1.,side*side*max(dot(dx*span,dx*span),dot(dy*span,dy*span))))-.45,0.,4.);
    float edge=.51*exp2(ceil(level))/side;
    float twig=sprigs(branch,level,edge);
    foliage*=mix(1.,clamp(2.18*twig-.19,.52,1.41),close);
    if(texel.a<threshold+close*(.5-twig)*.75)discard;
  }
  if(shoot)foliage*=1.11;
  vec3 base=mix(bark,foliage,leaf)*lit;
  return mix(base,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),crownAlbedo.a);
}
`;
