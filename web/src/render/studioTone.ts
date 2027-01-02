/**
 * The light of the house workshop, written once. `lightAmounts` gives amounts of light and `lightCurve` turns their sum into what the
 * screen shows. closeLighting.ts makes the light of one surface out of them, for the workshop and for the houses near the camera; the
 * studio lighting of the map gathers the amounts with its shadows, contact shade and pigment, then ends on the same curve
 * (STUDIO_TONE_GLSL). Neither keeps a number of its own, so switching the studio light on cannot change the sun, the sky or the contrast.
 */
export const LIGHT_TONE_GLSL = `
// In linear light a face shows pigment * amount + gleam. \`incidence\`: of the sun on the face; \`lit\`: 0 in a cast
// shadow; \`ao\`: open sky; \`shine\` and \`hollow\`: the gloss and cavity of a close material; \`wave\`: of a pane.
void lightAmounts(vec3 n,vec3 V,vec3 toSun,float incidence,float lit,float ao,float shine,float hollow,bool glassy,bool modern,float wave,out vec3 amount,out vec3 gleam){
  // Light from the sky reaches the shadows, warmer ground bounce reaches
  // the underside of cornices. The small specular lobe follows the relief.
  float up=n.y*.5+.5;
  vec3 diffuse=mix(vec3(.31,.206,.143),vec3(.40,.51,.685),up);
  vec3 sun=vec3(1.63,1.325,.998)*.8;
  if(modern){
    diffuse=mix(vec3(.31,.345,.39),vec3(.48,.545,.63),up);
    sun=vec3(1.11,1.15,1.21)*.8;
  }
  float d=max(0.,incidence)*lit;
  amount=hollow*(diffuse*ao+sun*d*mix(.52,1.,ao));
  gleam=vec3(0.);
  if(shine>0.||glassy){
    float rim=pow(1.-clamp(dot(n,V),0.,1.),4.);
    // Fired clay, lime and boards are matt: a white sheen over a whole slope washed the tiles out.
    float spec=pow(max(0.,dot(n,normalize(toSun+V))),shine>.1?48.:24.)*mix(.3,1.,smoothstep(.08,.2,shine));
    gleam=hollow*sun*spec*shine*(1.+rim)*d*ao;
    if(glassy){
      float share=.23+.53*rim;
      vec3 sky=mix(vec3(.09,.083,.061),vec3(.33,.45,.55),smoothstep(-.28,.58,reflect(-V,n).y+wave));
      amount*=1.-share;
      gleam=mix(gleam,sky*ao,share);
    }
  }
}
// The only tone curve, still in linear light. \`aside\`: squared distance from the middle of the picture, for the darker corners of the workshop.
vec3 lightCurve(vec3 a,bool modern,float aside){
  if(modern)return clamp(a*(1.-.18*aside),0.,1.);
  a*=1.17-.34*aside;
  // Beside the plainer details of the same town a paint keeps its hue and its lightness in full sun. The curve runs on the strongest
  // channel, a quarter on each alone: channel by channel it took the red out of sunlit tiles, and its lift turned them pink.
  float peak=max(max(a.r,a.g),max(a.b,1e-4));
  vec3 apart=a*(1.+.25*a)/(1.+a);
  return clamp(mix(apart,a*(1.+.25*peak)/(1.+peak),.75),0.,1.);
}
`;
/** What the studio lighting adds to LIGHT_TONE_GLSL: the sum of its light as a display colour, once, at the end of a shader. */
export const STUDIO_TONE_GLSL = `
vec3 studioDisplay(vec3 a,bool modern){return pow(lightCurve(a,modern,0.),vec3(1./2.2));}
`;
