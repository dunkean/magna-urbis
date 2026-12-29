/** Both tree programs hand a root back to the ground over the same horizontal and projected-size bands. A tree in a band
 * is drawn smaller, down to nothing at its root: a screen-door dissolve crawled over the woods at every camera movement. */
export const TREE_FULL_PIXELS = 4;
/** A stand may keep the flat crowns off the ground this far into the size and range fades. */
export const TREE_HOLD_SIZE = 0.8;
export const TREE_HOLD_RANGE = 0.22;
/** Under this height a tree is not drawn at all. */
export const TREE_LEAST_PIXELS = 0.75;
export const TREE_GRASS_RANGE = 160;
// A 15 m tree this small generally has a crown only one or two pixels
// across. Keep the 8 m cell's highest tree and its share of lower foliage.
export const CANOPY_PIXELS = 5;
// Below this, a typical crown projects to about one CSS pixel. A wide
// forest can stay in the ground material without streaming its root blocks.
export const FOREST_MAP_PIXELS = 3.75;
export const TREE_FADE_VS = `
uniform vec4 uTreeFade; // full radius, outer radius, vertical relief in CSS pixels at unit depth, zoom opacity
uniform vec3 uCanopy; // outer reach of the collective crowns, their visibility, individual tree share
float canopyMark(){
#ifdef PAINTED_CANOPY
  return treeColor.w<0.?.125:0.;
#else
  return fract(treeColor.w);
#endif
}
float treeRange(vec3 root){
  return sqrt(min(dot(root.xy,root.xy),dot(root.xy-eye.xy,root.xy-eye.xy)));
}
float treeDepth(vec3 root){
  return dot(vec4(root,1.),vec4(uProjection[0].w,uProjection[1].w,uProjection[2].w,uProjection[3].w));
}
float standIndividuals(vec3 root){
#ifdef PAINTED_CANOPY
  return uCanopy.z;
#else
  float pixels=15.*uTreeFade.z/max(.5,treeDepth(root));
  float wide=smoothstep(1200.,2000.,uTreeFade.y);
  return uCanopy.z*mix(1.,smoothstep(${CANOPY_PIXELS}.,10.,pixels),wide);
#endif
}
// The standing group borrows the projected area of shorter neighbours as they disappear. No second crown,
// moving centre or extra height. Isolated trees, fringes and the authored sprites keep their own diameter.
float canopyWidth(vec3 root){
  float extra=2.*max(0.,canopyMark()-.125);
  if(extra<=0.)return 1.;
  float individual=standIndividuals(root)*(1.-smoothstep(uTreeFade.x,uTreeFade.y,treeRange(root)));
  return 1.+extra*max(uCanopy.y,smoothstep(1200.,2000.,uTreeFade.y))*(1.-individual);
}
// Size (0..1) a tree is drawn with; its square is the share of its ground it covers.
float treeGrowth(vec3 root,float height,float phase){
  // uBlock.z: carry small trees with their stand before the ground gives up its crowns.
  // uBlock.w: streaming fade, independent of projected size.
  float rank=fract(abs(phase)*.15915494);
  // The trees of a view stand up and lie down one after the other.
  float up=smoothstep(.55*rank,.45+.55*rank,uTreeFade.w);
  vec2 band=phase<0.?min(uTreeFade.xy,${TREE_GRASS_RANGE}.*vec2(2./3.,1.)):uTreeFade.xy;
  float distanceM=treeRange(root);
  float edge=(distanceM-band.x)/(band.y-band.x);
  float start=phase<0.?.45*rank:max(${TREE_HOLD_RANGE},.45*rank);
  float range=(1.-smoothstep(start,.55+.45*rank,edge))*standIndividuals(root);
  if(canopyMark()>0.){
    // Keep dominant tops upright through the individual radius. Phase is fixed per root across all poses.
    float reach=mix(uTreeFade.x,uCanopy.x,.48+.24*rank);
    range=max(range,uCanopy.y*(1.-smoothstep(reach,uCanopy.x,distanceM)));
  }
  float depth=treeDepth(root);
#ifndef PAINTED_CANOPY
  float stand=15.*uTreeFade.z/max(.5,depth);
  float wide=smoothstep(1200.,2000.,uTreeFade.y);
  if(canopyMark()>0.)range=max(range,wide*(1.-smoothstep(start,.55+.45*rank,edge)));
  range*=mix(1.,smoothstep(${FOREST_MAP_PIXELS},5.6,stand),wide);
#endif
  float pixels=height*uTreeFade.z/max(.5,depth);
  float size=smoothstep(${TREE_LEAST_PIXELS}+rank,2.+(${TREE_FULL_PIXELS}. - 2.)*rank,pixels);
  if(phase>=0.)size=mix(size,1.,uBlock.z);
  // Stagger the roots inside a new upload. An opaque replacement or a prefetched stand bypasses the stagger.
  return sqrt(up*range*size*smoothstep(.55*rank,.45+.55*rank,uBlock.w));
}`;
