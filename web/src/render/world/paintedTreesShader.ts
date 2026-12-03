/**
 * Brushed trees for the tilted view (treesLayer.ts, PaintedTreePlacement instances) of the Painted map and the Parchment: one
 * upright, camera-facing quad per tree, drawn from the look's brush atlas with the ground crowns' shading and ink
 * (paintedCommon.glsl paintAtlas, paintLay; Painter::crown at f1f0bcaf; paperMarks.glsl paperMarkPaint), and the brushed
 * volumes that replace the quads of the near crowns. The quad stands on the tree's root; its image is the brush there.
 */

// The brush atlas: painted (paintedCommon.glsl paintAtlas: shade, ink, 0, coverage; 4 px base cells, five levels) or parchment
// (paperBrushes.ts: R ink, G fill; 8 px base cells, four levels), both 16 columns with level L at row rows * base * (2^L - 1).
// uAtlasLayout: base cell (px), rows per level, last level, crown radius to uv scale. Parchment texels read as painted ones:
// an even shade, the ink, the fill or ink as coverage.
const ATLAS_TEXEL = `uniform vec4 uAtlasLayout;
uniform int uPaper;
vec4 atlasRead(ivec2 at){
  vec4 t=texelFetch(uAtlas,at,0);
  return uPaper==1?vec4(.92,t.r,0.,max(t.r,t.g)):t;
}
vec4 atlasTexel(int level,vec2 uv){
  int cell=int(uAtlasLayout.x)<<level,index=int(vBrush.x+.5);
  ivec2 origin=ivec2(index%16*cell,index/16*cell+int(uAtlasLayout.y*uAtlasLayout.x)*((1<<level)-1));
  vec2 g=uv*float(cell)-.5,g0=floor(g),t=g-g0;
  ivec2 a=origin+clamp(ivec2(g0),0,cell-1),b=origin+clamp(ivec2(g0)+1,0,cell-1);
  vec4 p=atlasRead(a),q=atlasRead(ivec2(b.x,a.y)),r=atlasRead(ivec2(a.x,b.y)),s=atlasRead(b);
  vec4 top=p+(q-p)*t.x,bottom=r+(s-r)*t.x;
  return top+(bottom-top)*t.y;
}
// The atlas level whose cells match a brush cell of this many pixels.
int atlasLevel(float cellPixels){
  return clamp(int(floor(log2(max(cellPixels,1.)/uAtlasLayout.x)+.5)),0,int(uAtlasLayout.z));
}
// A brush-local point (crown radii) to the brush's uv, turned and mirrored as the ground lays it.
vec2 brushUv(vec2 local){
  vec2 turned=vec2(local.x*vBrush.y+local.y*vBrush.z,local.y*vBrush.y-local.x*vBrush.z);
  return .5+(vBrush.w>.5?turned.yx:turned)*uAtlasLayout.w;
}
// 4 x 4 ordered dither in (0, 1): the cross-fade between volumes and sprites trades pixels, never blends them.
float dither(){
  ivec2 p=ivec2(gl_FragCoord.xy)&3;
  const float B[16]=float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
  return (B[(p.y<<2)|p.x]+.5)/16.;
}`;
// The hybrid of brushed volumes and sprites (treeVolume 'brushed'): a tree's share of volume from its crown's projected
// diameter (device pixels) over uFadeBand. The same expression in both programs, so each tree's pixels go to one of them.
const VOLUME_SHARE = `uniform vec2 uFadeBand;
uniform float uFocal;
float volumeShare(vec4 clipRoot,float radius){
  return smoothstep(uFadeBand.x,uFadeBand.y,2.*radius*uFocal/max(clipRoot.w,1e-3));
}`;

export const PAINTED_TREE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 treeBase;  // x, y (block-local m), ground (m), crown radius (m)
layout(location=1) in vec4 treeShape; // sprite height (m), brush (index + 1, negative mirrored), turn (rad), jitter
layout(location=2) in vec4 treeColor; // brush tint rgb, pigment index + half leaf fraction
uniform mat4 uProjection;
uniform vec4 uBlock;
uniform vec2 uRelief;
uniform vec3 uFacing;
uniform vec3 eye;
uniform float fogDistance;
uniform vec3 uCrownTints[4];
uniform vec3 uWood;
uniform int uHybrid;
uniform int uVolumeCount; // the block's first trees, which the volumes draw too
uniform vec4 uAtlasLayout;
${VOLUME_SHARE}
out vec2 vLocal;
out float vFog;
flat out vec4 vBrush; // index, cos, sin, mirrored
flat out vec3 vLeaf;
flat out float vShare;
void main(){
  // Triangle strip corners (-1,-1), (1,-1), (-1,1), (1,1).
  vec2 corner=vec2(float(gl_VertexID&1),float(gl_VertexID>>1))*2.-1.;
  float halfSize=.5*treeShape.x;
  vec2 right=normalize(uFacing.xy+vec2(1e-6,0.));
  vec3 base=vec3(uBlock.xy+treeBase.xy,treeBase.z*uRelief.x+uBlock.z);
  vec3 pos=base+vec3(right*corner.x*halfSize,(corner.y+1.)*halfSize*uRelief.y);
  gl_Position=uProjection*vec4(pos,1.);
  // Brush-local crown radii: the quad spans the brush's whole cell (uv 0..1 at +-0.5 / scale); image rows run down.
  vLocal=vec2(corner.x,-corner.y)*(.5/uAtlasLayout.w);
  vShare=uHybrid==1&&gl_InstanceID<uVolumeCount?volumeShare(uProjection*vec4(base+vec3(0.,0.,halfSize*uRelief.y),1.),treeBase.w):0.;
  // A tree wholly in volume draws no sprite.
  if(vShare>=1.)gl_Position=vec4(2.,2.,2.,1.);
  float brush=treeShape.y;
  vBrush=vec4(abs(brush)-1.,cos(treeShape.z),sin(treeShape.z),brush<0.?1.:0.);
  vLeaf=mix(treeColor.rgb*uCrownTints[int(treeColor.w)&3],uWood,(1.-2.*fract(treeColor.w))*.32);
  vec3 d=(pos-eye)/fogDistance;
  vFog=min(.62,1.-exp(-dot(d,d)*.11));
}`;

export const PAINTED_TREE_FS = `#version 300 es
precision highp float;
in vec2 vLocal;
in float vFog;
flat in vec4 vBrush;
flat in vec3 vLeaf;
flat in float vShare;
uniform highp sampler2D uAtlas;
uniform vec3 uInk;   // the palette's crown ink at half (the brushes were drawn in black)
uniform int uNight;
out vec4 color;
${ATLAS_TEXEL}
void main(){
  if(vShare>0.&&dither()<vShare)discard;
  vec2 uv=brushUv(vLocal);
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))discard;
  // The atlas level whose texels match the screen pixels (Atlas::level picks it from the crown's pixel size).
  vec2 rate=max(abs(dFdx(uv)),abs(dFdy(uv)));
  int level=atlasLevel(1./max(max(rate.x,rate.y),1e-4));
  vec4 t=atlasTexel(level,uv);
  if(t.w<.4)discard;
  // Painter::crown over the crown itself: the tinted shade, then the ink by its share of the coverage.
  vec3 c=mix(vLeaf*t.x,uInk,min(1.3*t.y,t.w)/t.w)*.94;
  if(uNight==1)c*=vec3(.149,.196,.31);
  color=vec4(mix(c,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),vFog),1.);
}`;

/** Brushed volumes (`treeVolume: 'brushed'`): a lobed crown (a 6 x 3 sphere whose radius swells in three lobes turned per
 * tree; 42 triangles with its trunk, since 6 x 4 bands cost twice the sprites) on a three-sided trunk, built from
 * gl_VertexID (VOLUME_VERTICES, no vertex buffer), lit by the volumes' light and
 * painted with the tree's own brush in world space: the top-down brush the ground lays over the crown's top, the same brush
 * on two vertical planes turned with it over the sides. The atlas level follows the crown's projected size per tree, not
 * per fragment, so it does not shimmer; leafy crowns are solid, a bare (dead) brush keeps only its branches. */
export const VOLUME_VERTICES = 6 * 3 * 6 + 3 * 6;
export const PAINTED_VOLUME_VS = `#version 300 es
precision highp float;
layout(location=0) in vec4 treeBase;
layout(location=1) in vec4 treeShape;
layout(location=2) in vec4 treeColor;
uniform mat4 uProjection;
uniform vec4 uBlock;
uniform vec2 uRelief;
uniform vec3 eye;
uniform float fogDistance;
uniform vec3 uCrownTints[4];
uniform vec3 uWood;
uniform vec4 uAtlasLayout;
${VOLUME_SHARE}
int atlasLevel(float cellPixels){
  return clamp(int(floor(log2(max(cellPixels,1.)/uAtlasLayout.x)+.5)),0,int(uAtlasLayout.z));
}
out vec3 vTop;   // brush-local top projection (xy), crown height share (z)
out vec4 vSide;  // brush-local projections on the two turned vertical planes
out vec3 vNormal;
out float vFog;
flat out vec4 vBrush;
flat out vec3 vLeaf;
flat out ivec2 vKind; // atlas level, 1 bare / 2 trunk
flat out float vShare;
out vec3 vRay;
const float TAU=6.2831853;
void main(){
  float radius=treeBase.w,halfH=.5*treeShape.x,height=2.*halfH;
  float brush=treeShape.y;
  vBrush=vec4(abs(brush)-1.,cos(treeShape.z),sin(treeShape.z),brush<0.?1.:0.);
  int pigment=int(treeColor.w);
  bool bare=pigment>=4;
  vLeaf=mix(treeColor.rgb*uCrownTints[pigment&3],uWood,(1.-2.*fract(treeColor.w))*.32);
  // The crown spans the brush's crown (one radius around its centre), a little flattened, its top at the sprite's top.
  float rv=.8*radius,centre=height-rv*1.05;
  int v=gl_VertexID,corner=v%6;
  ivec2 o=corner==0||corner==3?ivec2(0):corner==1?ivec2(1,0):corner==2||corner==4?ivec2(1):ivec2(0,1);
  vec3 local,normal;
  int kind=bare?1:0;
  if(v<108){
    int quad=v/6,band=quad/6,seg=quad%6;
    float th=float(seg+o.x)*TAU/6.+treeShape.w,ph=float(band+o.y)*3.14159265/3.;
    normal=vec3(sin(ph)*cos(th),sin(ph)*sin(th),cos(ph));
    float lobe=1.+.17*sin(3.*th+2.*treeShape.w)*sin(ph)+.07*cos(2.*ph+treeShape.w);
    local=vec3(normal.xy*radius,normal.z*rv)*lobe+vec3(0.,0.,centre);
  }else{
    int side=(v-108)/6;
    float th=float(side+o.x)*TAU/3.+.785398,w=max(.09*radius,.12);
    normal=vec3(cos(th),sin(th),0.);
    local=vec3(normal.xy*w,float(o.y)*centre);
    kind=2;
  }
  vec3 base=vec3(uBlock.xy+treeBase.xy,treeBase.z*uRelief.x+uBlock.z);
  vec3 pos=base+vec3(local.xy,local.z*uRelief.y);
  gl_Position=uProjection*vec4(pos,1.);
  // The ground's p = (at - root) / radius on top; on the sides the sprite's frame, rows running down from the top.
  vTop=vec3(local.xy/radius,local.z/height);
  vec2 axis=vec2(cos(treeShape.z),sin(treeShape.z));
  float across=dot(local.xy,axis),along=dot(local.xy,vec2(-axis.y,axis.x)),down=(halfH-local.z)/radius;
  vSide=vec4(across/radius,down,along/radius,down);
  vNormal=normal;
  vec4 root=uProjection*vec4(base+vec3(0.,0.,centre*uRelief.y),1.);
  vKind=ivec2(atlasLevel(height*uFocal/max(root.w,1e-3)),kind);
  vShare=volumeShare(uProjection*vec4(base+vec3(0.,0.,halfH*uRelief.y),1.),radius);
  // A tree wholly in sprite draws no volume.
  if(vShare<=0.)gl_Position=vec4(2.,2.,2.,1.);
  vRay=pos-eye;
  vec3 d=(pos-eye)/fogDistance;
  vFog=min(.62,1.-exp(-dot(d,d)*.11));
}`;

export const PAINTED_VOLUME_FS = `#version 300 es
precision highp float;
in vec3 vTop;
in vec4 vSide;
in vec3 vNormal;
in float vFog;
flat in vec4 vBrush;
flat in vec3 vLeaf;
flat in ivec2 vKind;
flat in float vShare;
in vec3 vRay;
uniform highp sampler2D uAtlas;
uniform vec3 uInk;
uniform vec3 uWood;
uniform vec3 treeLight;
uniform int uNight;
out vec4 color;
${ATLAS_TEXEL}
vec4 brushAt(vec2 local){
  vec2 uv=brushUv(local);
  return any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.)))?vec4(0.):atlasTexel(vKind.x,uv);
}
void main(){
  if(vShare<1.&&dither()>=vShare)discard;
  vec3 n=normalize(vNormal);
  float light=dot(n,treeLight);
  // Parchment: an engraving's flat light, the shadow side hatched with the ink and the contour inked; no glossy shade.
  float hatch=step(.55,fract((gl_FragCoord.x-gl_FragCoord.y)*.2));
  float lit=uPaper==1?1.-.45*(1.-smoothstep(-.05,.2,light))*hatch:.62+.5*max(light,0.);
  vec3 c;
  if(vKind.y==2)c=uWood*.8*lit;
  else{
    // The top projection where the crown faces up, the closer of the two turned planes on its sides.
    vec2 sideN=abs(vec2(dot(n.xy,vec2(vBrush.y,vBrush.z)),dot(n.xy,vec2(-vBrush.z,vBrush.y))));
    vec4 side=brushAt(sideN.x>sideN.y?vSide.xy:vSide.zw),top=brushAt(vTop.xy);
    vec4 t=mix(side,top,smoothstep(.3,.75,n.z));
    if(vKind.y==1&&t.w<.4)discard;
    // Painter::crown: the tinted shade, the ink by its share of the coverage; past the brush's edge the crown's own shade.
    float cover=clamp(t.w,0.,1.);
    vec3 leaf=vLeaf*mix(.62,t.x,cover);
    c=uPaper==1?mix(mix(vLeaf,uInk,min(1.3*t.y,cover)*.9),uInk,1.-lit):mix(leaf,uInk,min(1.3*t.y,cover)*.9)*.94*lit;
    if(uPaper==1&&abs(dot(n,normalize(vRay)))<.22)c=uInk;
  }
  if(uNight==1)c*=vec3(.149,.196,.31);
  color=vec4(mix(c,uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88),vFog),1.);
}`;
