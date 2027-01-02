import { LIGHT_TONE_GLSL } from './studioTone';

// Shared between the workshop and nearby map buildings. The camera rays
// are in the projection's native coordinates. Lighting uses y-up normals.
export const CLOSE_LIGHT_GLSL = `
uniform highp sampler2D cameraDepth;
uniform vec2 depthRange;
${LIGHT_TONE_GLSL}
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
  float wave=0.;
  if(glassSurface)wave=.09*wearNoise(position.xy*4.);
  vec3 amount,gleam;
  lightAmounts(n,V,lightDir,d,lit,ao,gloss,cavity,glassSurface,modernStudio,wave,amount,gleam);
  return lightCurve(c*amount+gleam,modernStudio,dot(screen,screen));
}
`;
