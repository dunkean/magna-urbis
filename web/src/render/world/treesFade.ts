/** Both tree programs hand a root back to the ground over the same horizontal and projected-size bands. A tree in a band
 * is drawn smaller, down to nothing at its root: a screen-door dissolve crawled over the woods at every camera movement. */
export const TREE_FULL_PIXELS = 4;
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
  // uBlock.w: treesLayer.ts appearance. Grass keeps its own fades.
  float stand=phase<0.?min(uBlock.w,1.):uBlock.w;
  float rank=fract(abs(phase)*.15915494);
  // The trees of a view stand up and lie down one after the other.
  float up=smoothstep(.55*rank,.45+.55*rank,uTreeFade.w);
  if(stand>2.)return sqrt(up);
  vec2 band=phase<0.?min(uTreeFade.xy,${TREE_GRASS_RANGE}.*vec2(2./3.,1.)):uTreeFade.xy;
  float distanceM=sqrt(min(dot(root.xy,root.xy),dot(root.xy-eye.xy,root.xy-eye.xy)));
  float edge=(distanceM-band.x)/(band.y-band.x);
  float range=1.-smoothstep(.45*rank,.55+.45*rank,edge);
  float depth=treeDepth(root);
  float pixels=height*uTreeFade.z/max(.5,depth);
  float size=stand>1.?1.:smoothstep(${TREE_LEAST_PIXELS}+rank,2.+(${TREE_FULL_PIXELS}. - 2.)*rank,pixels);
  // Stagger the roots inside a new upload. An opaque replacement or a prefetched stand bypasses the stagger.
  return sqrt(up*range*size*smoothstep(.55*rank,.45+.55*rank,stand));
}`;
