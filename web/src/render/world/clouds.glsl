#version 300 es
precision highp float;
uniform sampler2D uNoise;
uniform vec3 uForward, uUp, uRight, uSun, uHaze;
uniform vec2 uOrigin;
uniform bool uNight, uPaper;
in vec2 uv;
out vec4 colour;

// Consecutive z planes in the two channels, with hardware interpolation in x/y.
// Explicit LOD: neighbouring rays need not enter the same branches.
float lattice(vec3 p) {
  vec3 cell=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  vec2 slice=textureLod(uNoise,(cell.xy+vec2(37.,17.)*cell.z+f.xy+.5)/256.,0.).rg;
  return mix(slice.r,slice.g,f.z);
}
float mass(vec3 p) {
  return .54*lattice(p)+.28*lattice(p.yxz*2.13+13.)+.13*lattice(p*4.29+7.)+.05*lattice(p.zyx*9.1);
}
float profile(float h) {
  return smoothstep(0.,.16,h)*(1.-smoothstep(.42,1.,h));
}
void main() {
  vec3 ray=normalize(uForward+uRight*uv.x+uUp*uv.y);
  float e=max(ray.z,0.);
  vec3 blue=uNight?vec3(.039,.066,.136):mix(vec3(.39,.65,.84),vec3(.19,.42,.71),smoothstep(.04,.77,e));
  vec3 sky=mix(uHaze,blue,1.-exp(-5.4*e));
  float glare=pow(max(0.,dot(ray,uSun)),12.);
  if(!uNight) sky+=vec3(.18,.13,.083)*glare*smoothstep(0.,.17,e);

  // The sky is distant scenery. Anchor it to the horizontal world and keep its
  // ceiling above the eye even in a high orbit. No division along the horizon.
  float trans=1.;
  vec3 scattered=vec3(0.);
  if(e>.012) {
    const float steps=16.;
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
    float dh=1./steps;
    float extinction=min(18.,7./sqrt(e))*dh;
    vec3 base=vec3(uOrigin,0.);
    vec3 origin=base+ray*(850./e);
    vec3 along=ray*(540./e);
    vec3 scale=vec3(.00071,.00088,.0021);
    vec3 shadowStep=uSun*scale*180.;
    for(int i=0;i<16;++i) {
      float h=(float(i)+.5+.7*(jitter-.5))*dh;
      vec3 p=(origin+h*along)*scale;
      float field=mass(p);
      float rho=smoothstep(.45,.64,field-.24*(1.-profile(h)));
      if(rho<.005) continue;
      // One probe towards the actual light gives a bright rim and a shaded belly.
      float ahead=mass(p+shadowStep);
      float cover=smoothstep(.43,.64,ahead)*profile(h+uSun.z/3.);
      float light=clamp(.19+.51*h+.58*(1.-cover)+.75*(field-ahead),0.,1.);
      vec3 tint=uNight?mix(vec3(.046,.060,.102),vec3(.18,.217,.3),light):
                        mix(vec3(.56,.65,.745),vec3(1.,.992,.941),light);
      tint+=glare*(1.-rho)*(uNight?.02:.14);
      float a=1.-exp(-rho*extinction);
      scattered+=trans*a*tint;
      trans*=1.-a;
      if(trans<.018) break;
    }
  }
  vec3 result=mix(sky,scattered+sky*trans,smoothstep(.012,.085,e)*(.94+.06*e));
  if(uPaper&&!uNight) {
    vec3 wash=vec3(dot(result,vec3(.3,.59,.11)))*vec3(1.05,1.,.89);
    result=mix(result,mix(result,wash,.45),smoothstep(0.,.11,e));
  }
  colour=vec4(result,1.);
}
