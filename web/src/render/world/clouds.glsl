#version 300 es
precision highp float;
uniform sampler2D uNoise;
uniform vec3 uForward, uUp, uRight, uSun, uHaze;
uniform vec2 uOrigin, uWind;
uniform vec4 uOrbit; // altitude, cloud level, map side, distance fade
uniform float uCloudSize;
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
float coarseMass(vec3 p) {
  return .54*lattice(p)+.28*lattice(p.yxz*2.13+13.);
}
float mass(vec3 p,float cutoff) {
  float coarse=coarseMass(p);
  // RG8 lattice values stay in [0,1]. Allow a rounding margin over the
  // remaining .13 + .05 before rejecting an entirely empty density sample.
  // Light probes need the full field even in clear air (cutoff zero).
  if(cutoff>0. && coarse+.1801<cutoff) return 0.;
  return coarse+.13*lattice(p*4.29+7.)+.05*lattice(p.zyx*9.1);
}
float profile(float h) {
  return smoothstep(0.,.16,h)*(1.-smoothstep(.42,1.,h));
}

// Scattered fair-weather cumulus. Slant the density samples through the layer,
// from its bright cap to the cooler underside. Blend premultiplied over the
// landscape, leaving fine ground detail and the labels legible.
vec4 deck(vec3 ray) {
  float height=uOrbit.x, level=uOrbit.y, side=uOrbit.z;
  if(ray.z>=-.025) return vec4(0.);
  vec2 slope=ray.xy/(-ray.z);
  vec2 ground=uOrigin+slope*height;
  // In orbit the far edge of a raised deck projects above the horizon.
  // Clip its shadow to the ground and its billows to the sky over the map.
  vec2 above=ground-slope*level;
  vec2 edge=min(ground,side-ground);
  vec2 cloudEdge=min(above,side-above);
  float groundFade=smoothstep(0.,min(120.,side*.035),min(edge.x,edge.y));
  float cloudFade=level>uCloudSize ? smoothstep(0.,min(.55*uCloudSize,side*.14),min(cloudEdge.x,cloudEdge.y)) : groundFade;
  float fade=uOrbit.w*smoothstep(.025,.19,-ray.z);
  if(fade<=0. || max(cloudFade,groundFade)<=0.) return vec4(0.);

  // Follow the same weather as the high sky, with closer, smaller billows.
  float scale=900./uCloudSize;
  vec2 centre=above-uWind;
  vec3 axes=vec3(.00152,.00181,.0032)*scale;
  vec3 toSun=uSun*axes*(uCloudSize*.135);
  vec3 rgb=vec3(0.);
  float through=1.;
  if(cloudFade>0.) for(int i=0;i<8;i++){
    float h=1.-(float(i)+.5)/8.;
    float dz=uCloudSize*.46*(h-.5);
    vec3 p=vec3(centre-slope*dz,uCloudSize+dz)*axes;
    float falloff=.24*(1.-profile(h));
    float field=mass(p,.54+falloff);
    float rho=smoothstep(.54,.77,field-falloff);
    if(rho<.01) continue;
    float ahead=mass(p+toSun,0.);
    float light=clamp(.17+.62*h+1.6*(field-ahead),0.,1.);
    vec3 tint=mix(vec3(.58,.68,.77),vec3(1.,.992,.96),light);
    if(uPaper) tint*=vec3(1.,.966,.88);
    if(uNight) tint*=vec3(.28,.34,.45);
    float a=1.-exp(-rho*.74);
    rgb+=through*a*tint;
    through*=1.-a;
  }
  // A soft offset shadow of the same volume projected along the sun to the
  // reference ground plane. Drop the fine octaves to imitate diffuse light.
  float shadow=0.;
  if(!uNight && uSun.z>.02 && groundFade>0.){
    vec2 shift=uSun.xy*level/max(.32,uSun.z);
    vec3 p=vec3(ground-uWind+shift,uCloudSize)*axes;
    float broad=coarseMass(p)+.09;
    shadow=groundFade*.135*smoothstep(.50,.75,broad)*smoothstep(.02,.24,uSun.z);
  }
  float opacity=.45*cloudFade;
  float alpha=opacity*(1.-through);
  return fade*vec4(opacity*rgb+vec3(.065,.092,.13)*shadow*(1.-alpha),alpha+shadow*(1.-alpha));
}
void main() {
  vec3 ray=normalize(uForward+uRight*uv.x+uUp*uv.y);
  if(uOrbit.z>0.) {
    colour=deck(ray);
    return;
  }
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
    vec3 base=vec3(uOrigin-uWind,0.);
    vec3 origin=base+ray*(850./e);
    vec3 along=ray*(540./e);
    vec3 scale=vec3(.00071,.00088,.0021);
    vec3 shadowStep=uSun*scale*180.;
    for(int i=0;i<16;++i) {
      float h=(float(i)+.5+.7*(jitter-.5))*dh;
      vec3 p=(origin+h*along)*scale;
      float falloff=.24*(1.-profile(h));
      float field=mass(p,.45+falloff);
      float rho=smoothstep(.45,.64,field-falloff);
      if(rho<.005) continue;
      // One probe towards the actual light gives a bright rim and a shaded belly.
      float ahead=mass(p+shadowStep,0.);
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
