/** Both tree programs hand a root back to the ground over the same horizontal and projected-size bands. A tree in a band
 * is drawn smaller, down to nothing at its root: a screen-door dissolve crawled over the woods at every camera movement. */
export const TREE_FULL_PIXELS = 4;
/** A stand may keep the flat crowns off the ground this far into the size and range fades. */
export const TREE_HOLD_SIZE = 0.8;
export const TREE_HOLD_RANGE = 0.22;
/** Under this height a tree is not drawn at all. */
export const TREE_LEAST_PIXELS = 0.75;
export const TREE_GRASS_RANGE = 160;
export const TREE_FADE_VS = `
uniform vec4 uTreeFade; // full radius, outer radius, vertical relief in CSS pixels at unit depth, zoom opacity
float treeDepth(vec3 root){
  return dot(vec4(root,1.),vec4(uProjection[0].w,uProjection[1].w,uProjection[2].w,uProjection[3].w));
}
// Size (0..1) a tree is drawn with; its square is the share of its ground it covers.
float treeGrowth(vec3 root,float height,float phase){
  // uBlock.z: carry small trees with their stand before the ground gives up its crowns.
  // uBlock.w: streaming fade, independent of projected size.
  float rank=fract(abs(phase)*.15915494);
  // The trees of a view stand up and lie down one after the other.
  float up=smoothstep(.55*rank,.45+.55*rank,uTreeFade.w);
  vec2 band=phase<0.?min(uTreeFade.xy,${TREE_GRASS_RANGE}.*vec2(2./3.,1.)):uTreeFade.xy;
  float distanceM=sqrt(min(dot(root.xy,root.xy),dot(root.xy-eye.xy,root.xy-eye.xy)));
  float edge=(distanceM-band.x)/(band.y-band.x);
  float start=phase<0.?.45*rank:max(${TREE_HOLD_RANGE},.45*rank);
  float range=1.-smoothstep(start,.55+.45*rank,edge);
  float depth=treeDepth(root);
  float pixels=height*uTreeFade.z/max(.5,depth);
  float size=smoothstep(${TREE_LEAST_PIXELS}+rank,2.+(${TREE_FULL_PIXELS}. - 2.)*rank,pixels);
  if(phase>=0.)size=mix(size,1.,uBlock.z);
  // Stagger the roots inside a new upload. An opaque replacement or a prefetched stand bypasses the stagger.
  return sqrt(up*range*size*smoothstep(.55*rank,.45+.55*rank,uBlock.w));
}`;
