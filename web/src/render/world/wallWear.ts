/** What the weather and the street do to a house wall, over whichever surface it carries: large tones that break the three-metre repeat of the drawings, newer patches of render and rain streaks. Two noises
 * in metres of the wall, gone, and not computed, from a third of a metre per pixel. Needs BUILDING_GRAIN_GLSL. */
export const WALL_WEAR_GLSL = `
vec3 wallWear(vec3 color,float cls,vec3 N,vec3 p,float height,float fp){
  // Wall classes only (plaster to ashlar): no boundary, city wall, roof or modern panel.
  if(cls<18.5||cls>29.5||fp>.34||height<-1000.||abs(N.y)>.4)return color;
  float along=dot(p.xz,vec2(-N.z,N.x))/max(.2,length(N.xz));
  float blot=grainNoise(vec2(along*.37,p.y*.52)+cls+5.*N.xz);
  float run=grainNoise(vec2(along*2.1,p.y*.29)+31.+7.*N.zx);
  int c=int(cls+.5);
  // Render and earth drink the water of the street and get patched; masonry and boards only darken.
  float soft_=c==19||c==20||c==24||c==25||c==27?1.:0.;
  vec3 tone=vec3(1.)+blot*vec3(.06,.055,.045);
  tone*=1.-.05*max(0.,run)*smoothstep(.3,2.2,height);
  tone*=1.+soft_*.075*smoothstep(.4,.47,blot+.22*run);
  return color*mix(tone,vec3(1.),smoothstep(.17,.34,fp));
}
`;
