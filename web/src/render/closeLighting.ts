// Shared between the workshop and nearby map buildings. The camera rays
// are in the projection's native coordinates. Lighting uses y-up normals.
export const CLOSE_LIGHT_GLSL = `
uniform highp sampler2D cameraDepth;
uniform vec2 depthRange;


float ambientVisibility(vec3 normal,vec3 fromEye,mat4 cameraMatrix,vec2 uv){
  vec2 viewport=vec2(textureSize(cameraDepth,0));
  float z=1./gl_FragCoord.w;
  vec3 right=vec3(cameraMatrix[0][0],cameraMatrix[1][0],cameraMatrix[2][0]);
  vec3 up=vec3(cameraMatrix[0][1],cameraMatrix[1][1],cameraMatrix[2][1]);
  // One pixel of the projected ray at unit depth.
  vec3 stepX=2.*right/(viewport.x*dot(right,right));
  vec3 stepY=2.*up/(viewport.y*dot(up,up));
  vec3 ray=fromEye/z;
  float footprint=length(stepY)*z;
  float radius=clamp(.79/footprint,4.,120.);
  float phase=6.283185*fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
  vec2 dir=vec2(cos(phase),sin(phase));
  float sum=0.;
  for(int i=0;i<24;i++){
    float u=(float(i)+.5)/24.;
    vec2 delta=round(dir*(2.+radius*u*u));
    dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
    vec2 sampleUv=uv+delta/viewport;
    if(any(lessThan(sampleUv,vec2(0)))||any(greaterThan(sampleUv,vec2(1)))) continue;
    float depth=textureLod(cameraDepth,sampleUv,0.).x;
    float distanceZ=depthRange.x*depthRange.y/mix(depthRange.y,depthRange.x,depth);
    vec3 v=(distanceZ-z)*ray+distanceZ*(delta.x*stepX+delta.y*stepY);
    float len=length(v);
    sum+=max(0.,dot(normal,v)-.003-.09*len)/(len+.007)*(1.-smoothstep(.15,1.08,len));
  }
  return max(.27,exp(-3.9*sum/24.));
}

vec3 inspectionLight(vec3 c,vec3 n,vec3 V,vec3 lightDir,float lit,float d,float ao,vec2 screen,bool glassSurface,vec3 position){
  float up=n.y*.5+.5;
  vec3 bounce=vec3(.31,.206,.143);
  vec3 skylight=vec3(.40,.51,.685);
  vec3 diffuse=mix(bounce,skylight,up*up);
  // Light from the sky reaches the shadows, warmer ground bounce reaches
  // the underside of cornices. The small specular lobe follows the relief.
  vec3 sun=vec3(1.63,1.325,.998);
  if(modernStudio){
    diffuse=mix(vec3(.31,.345,.39),vec3(.48,.545,.63),up);
    sun=vec3(1.11,1.15,1.21);
  }
  float spec=pow(max(0.,dot(n,normalize(lightDir+V))),gloss>.1?48.:24.);
  float rim=pow(1.-clamp(dot(n,V),0.,1.),4.);
  vec3 a=cavity*(c*(diffuse*ao+sun*d*lit*mix(.52,1.,ao)) + sun*spec*gloss*(1.+rim)*lit*d*ao);
  if(glassSurface){
    vec3 reflected=reflect(-V,n);
    float glass=smoothstep(-.28,.58,reflected.y+.09*wearNoise(position.xy*4.));
    vec3 sky=mix(vec3(.09,.083,.061),vec3(.29,.50,.70),glass);
    a=mix(a,sky*ao,.23+.53*rim);
  }
  if(modernStudio) return clamp(a*(1.-.18*dot(screen,screen)),0.,1.);
  a*=1.17-.34*dot(screen,screen);
  // Gentle filmic shoulder in linear space preserves coloured highlights.
  return clamp(a*(1.22*a+.32)/(a*(1.14*a+.57)+.26),0.,1.);
}
`;
