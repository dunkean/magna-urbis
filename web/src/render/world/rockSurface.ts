/** Metric, world-anchored bedding shared by exposed slopes and the loose stones below them.
 * Keep fine joints out of minified pixels. All widths are in metres. */
export const ROCK_SURFACE = `
float stoneHash(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float stoneNoise(vec2 p) {
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(stoneHash(i),stoneHash(i+vec2(1,0)),f.x),
             mix(stoneHash(i+vec2(0,1)),stoneHash(i+vec2(1,1)),f.x),f.y);
}
`;
export const STONE_FINISH =
  ROCK_SURFACE +
  `
// Interpolate adjacent slices of a volume. A vertical facet has the same
// grain scale as the top of the rock, without a stretched planar projection.
float stoneVolume(vec3 p){
  float z=floor(p.z), f=fract(p.z);
  vec2 stepZ=vec2(17.,31.);
  return mix(stoneNoise(p.xy+z*stepZ),stoneNoise(p.xy+(z+1.)*stepZ),f*f*(3.-2.*f));
}
vec3 exposedRock(vec3 albedo, vec3 world, vec3 n, float pixel, vec3 sun) {
  // Bedding follows elevation across facets. A second family of seams cuts across it.
  vec2 q=vec2(dot(world.xy,vec2(.81,.59)),world.z+dot(world.xy,vec2(.13,-.09)));
  float warp=stoneNoise(world.xy*1.6)+.34*stoneNoise(q*6.1);
  float grain=stoneVolume(world*31.);
  float grit=(stoneVolume(world.zxy*149.)-.5)*1.45*(1.-smoothstep(.002,.012,pixel));
  float bed=q.y*3.4+.24*warp+.083*grain+.022*grit;
  float joint=q.x*1.32+world.z*.29+.43*warp+.63*stoneHash(vec2(floor(bed+.5),1.))+.082*grain+.016*grit;
  float v=fract(bed+.5)-.5, u=fract(joint+.5)-.5;
  float soft=max(.012,pixel*2.7);
  float fissure=1.-smoothstep(.004,.023+soft,abs(u));
  float seam=1.-smoothstep(.014,.071+soft,abs(v));
  float vein=smoothstep(.71,.91,warp)*(.55+.45*grain);
  float light=dot(n,sun);
  vec3 tint=mix(vec3(.88,.91,.96),vec3(1.08,1.02,.92),stoneHash(vec2(floor(bed+.5),9.)));
  float groove=(.22*seam+.39*fissure)*(1.-smoothstep(.014,.10,pixel));
  float lip=(.095*sign(v)*seam+.09*sign(u)*fissure)*light;
  // Convert the filtered relief (metres) to a surface gradient on the
  // rasterised facet. Fade out before derivatives span multiple grains.
  float relief=.003*grain+.0009*grit-.004*groove;
  vec3 x=dFdx(world), y=dFdy(world);
  vec3 s=cross(y,n), t=cross(n,x);
  vec3 gradient=(s*dFdx(relief)+t*dFdy(relief))/min(-1.e-10,dot(x,s));
  float slopeLight=clamp(dot(normalize(n-gradient),sun)-light,-.24,.24);
  vec3 stone=albedo*tint*(.85+.22*warp+.32*(grain-.5)+.28*grit-groove+lip+.72*slopeLight);
  // A pale mineral vein and patches of lichen on the damp, upward faces.
  stone+=albedo*vein*.13;
  float lichen=smoothstep(.83,1.05,warp+.26*grain+.2*grit)*smoothstep(.05,.72,n.z);
  return mix(stone,stone*vec3(.81,.95,.64),lichen);
}
`;
