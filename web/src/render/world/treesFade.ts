/** Both tree programs hand a root back to the ground over the same horizontal and projected-size bands. */
export const TREE_FULL_PIXELS = 4;
export const TREE_GRASS_RANGE = 160;
export const TREE_FADE_VS = `
uniform vec4 uTreeFade; // full radius, outer radius, vertical relief in CSS pixels at unit depth, zoom opacity
flat out float vTreeAlpha;
float treeDepth(vec3 root){
  return dot(vec4(root,1.),vec4(uProjection[0].w,uProjection[1].w,uProjection[2].w,uProjection[3].w));
}
float treeAlpha(vec3 root,float height,float phase){
  // uBlock.w: treesLayer.ts appearance. Grass keeps its own fades.
  float stand=phase<0.?min(uBlock.w,1.):uBlock.w;
  if(stand>2.)return uTreeFade.w;
  float rank=fract(abs(phase)*.15915494);
  vec2 band=phase<0.?min(uTreeFade.xy,${TREE_GRASS_RANGE}.*vec2(2./3.,1.)):uTreeFade.xy;
  float distanceM=sqrt(min(dot(root.xy,root.xy),dot(root.xy-eye.xy,root.xy-eye.xy)));
  float edge=(distanceM-band.x)/(band.y-band.x);
  float range=1.-smoothstep(.45*rank,.55+.45*rank,edge);
  float depth=treeDepth(root);
  float pixels=height*uTreeFade.z/max(.5,depth);
  float size=stand>1.?1.:smoothstep(.75+rank,2.+(${TREE_FULL_PIXELS}. - 2.)*rank,pixels);
  // Stagger the roots inside a new upload. An opaque replacement or a prefetched stand bypasses the stagger.
  return uTreeFade.w*range*size*smoothstep(.55*rank,.45+.55*rank,stand);
}`;

export const TREE_FADE_FS = `
flat in float vTreeAlpha;
void fadeTree(){
  if(vTreeAlpha<1.){
    float threshold=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
    if(threshold>=vTreeAlpha)discard;
  }
}`;
