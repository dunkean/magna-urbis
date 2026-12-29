/** Extra roots after the ordinary mesh ranges. Each quad covers one whole tree.
 * The four ids are the outer corners of the distant Blob crown, also used for
 * palms and orchard trees in a mixed atlas block. Markers 9 and 22 flank the
 * atlas's fixed planes (10–21). Neither mesh changes the instance layout. */
function profile(marker: number) {
  const vertices = [4, 5, 8, 9].flatMap((id, i) => [id, marker, i % 2, i >> 1]);
  return { segments: 0, vertices, indices: [0, 1, 2, 1, 3, 2] };
}
export const TREE_PROFILES = [profile(9), profile(22)];

/** Only the bounding rectangle faces the eye. The fragment still intersects
 * the original tree in world coordinates, including when seen straight down. */
export const TREE_PROFILE_QUAD_VS = `
vec3 profileQuad(vec3 centre,float radius,float halfHeight){
  vec3 toEye=eye-centre;
  float metres=max(.001,length(toEye));
  vec3 sight=toEye/metres;
  float horizontal=length(sight.xy);
  vec3 right=vec3(horizontal<.0001?uFacing.xy:vec2(sight.y,-sight.x)/horizontal,0.);
  vec3 up=cross(right,sight);
  float extent=radius*abs(sight.z)+halfHeight*horizontal;
  float depth=radius*horizontal+halfHeight*abs(sight.z);
  float margin=min(1.45,metres/max(.001,metres-depth));
  vec2 p=2.*meshVertex.zw-1.;
  return centre+margin*(radius*right*p.x+extent*up*p.y);
}
`;

/** On a ray missing the crown the same quad can still show its stem. The
 * interpolated grain carries the lean and negative height of the crown centre
 * only for the two-triangle profiles. This uses no additional varyings. */
export const TREE_PROFILE_STEM_FS = `
void profileMiss(){
  if(uSegments!=0||grain.z>=0.)discard;
  vec3 origin=eye-crownCentre;
  vec2 slope=grain.xy/max(.001,-grain.z);
  vec2 p=origin.xy-origin.z*slope;
  vec2 d=ray.xy-ray.z*slope;
  float t=-dot(p,d)/max(.000001,dot(d,d));
  float z=origin.z+t*ray.z;
  if(t<=0.||z<grain.z||z>0.)discard;
  float width=crownAxes.x*crownModel.y*(1.08+.36*z/grain.z);
  if(dot(p+t*d,p+t*d)>width*width)discard;
  vec4 clip=uProjection*vec4(eye+t*ray,1.);
  gl_FragDepth=.5+.5*clip.z/clip.w;
  vec3 night=uNight==1?vec3(.149,.196,.31):vec3(1.);
  vec3 air=uNight==1?vec3(.018,.028,.065):vec3(.77,.85,.88);
  color=vec4(mix(uTrunk*night,air,crownAlbedo.a),1.);
}
`;
