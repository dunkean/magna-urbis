/** Optional close inspection in HouseView. All lengths are in scene metres.
 * The view-depth pass reuses the visible mesh and camera, including section
 * cuts and the stairwell. No shadow or AO is painted into the roof artwork. */
export const INSPECTION_GLSL = `
uniform highp sampler2D cameraDepth;
uniform vec2 depthRange;
uniform mat4 view;

float ambientVisibility(vec3 normal){
  vec2 viewport=vec2(textureSize(cameraDepth,0));
  vec2 uv=gl_FragCoord.xy/viewport;
  float z=1./gl_FragCoord.w;
  vec3 right=vec3(view[0][0],view[1][0],view[2][0]);
  vec3 up=vec3(view[0][1],view[1][1],view[2][1]);
  // One pixel of the projected ray at unit depth.
  vec3 stepX=2.*right/(viewport.x*dot(right,right));
  vec3 stepY=2.*up/(viewport.y*dot(up,up));
  vec3 ray=(vp-eye)/z;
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

float filteredSun(){
  // Soft penumbra around posts, eaves and projecting trim. Use an extra
  // slope bias so a sloping roof cannot cast stripes across itself.
  float bias=.00026+.00046*(1.-max(0.,dot(normalize(vn),light)));
  vec2 v=vec2(1.,0.);
  float result=0.;
  for(int i=0;i<20;i++){
    float r=sqrt((float(i)+.5)/20.);
    result+=texture(shade,vec3(vs.xy+v*r*3.1/3072.,vs.z-bias));
    v=mat2(-.73737,.67549,-.67549,-.73737)*v;
  }
  return result/20.;
}

vec3 forecourt(vec2 p){
  // Worn stone setts. Keep joints metric and resolve them gradually at
  // distance. Long-period stains and moss cross individual stone edges.
  vec2 d=fwidth(p);
  float aa=max(d.x,d.y);
  if(modernStudio){
    vec2 gap=abs(fract(p/1.8+.5)-.5)*1.8;
    float seam=1.-smoothstep(.0,.009+aa,min(gap.x,gap.y));
    return vec3(.184,.20,.225)*(.98+.075*wearNoise(p*2.7)-.32*seam);
  }
  float patina=wearNoise(p*.47+vec2(3.2,1.3));
  vec2 q=p+vec2(.012*wearNoise(p*2.7),.015*wearNoise(p*1.95));
  float row=floor(q.y/.245);
  q.x+=.43*floorHash(vec2(row,7.));
  vec2 scale=vec2(.415,.245);
  vec2 blockId=floor(q/scale);
  vec2 corner=abs(fract(q/scale)-.5)*scale-scale*.5+.023;
  float seam=length(max(corner,vec2(0.)))+min(0.,max(corner.x,corner.y))-.016;
  float joint=smoothstep(-aa*.65,.003+aa*.65,seam);
  float value=floorHash(blockId);
  vec3 stone=mix(vec3(.205,.18,.141),vec3(.39,.335,.252),value);
  vec3 soil=mix(vec3(.075,.056,.035),vec3(.084,.104,.041),smoothstep(.37,.79,patina));
  vec3 paving=mix(stone,soil,.8*joint);
  paving=mix(paving,vec3(.278,.244,.193),smoothstep(.02,.13,aa));
  float grit=wearNoise(p*48.)-.5;
  return paving*(.75+.39*patina+.16*wearNoise(p*6.)+.19*grit*(1.-smoothstep(.01,.04,aa)));
}

vec3 inspectLight(vec3 c,vec3 n,float lit,float d){
  vec3 V=normalize(eye-vp);
  float ao=ultra ? ambientVisibility(normalize(vn)) : 1.;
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
  float spec=pow(max(0.,dot(n,normalize(light+V))),gloss>.1?48.:24.);
  float rim=pow(1.-clamp(dot(n,V),0.,1.),4.);
  vec3 a=cavity*(c*(diffuse*ao+sun*d*lit*mix(.52,1.,ao)) + sun*spec*gloss*(1.+rim)*lit*d*ao);
  if(vf.z==16.){
    vec3 reflected=reflect(-V,n);
    float glass=smoothstep(-.28,.58,reflected.y+.09*wearNoise(vp.xy*4.));
    vec3 sky=mix(vec3(.09,.083,.061),vec3(.29,.50,.70),glass);
    a=mix(a,sky*ao,.23+.53*rim);
  }
  vec2 screen=ultra ? gl_FragCoord.xy/vec2(textureSize(cameraDepth,0))-.5 : vec2(0.);
  if(modernStudio) return clamp(a*(1.-.18*dot(screen,screen)),0.,1.);
  a*=1.17-.34*dot(screen,screen);
  // Gentle filmic shoulder in linear space preserves coloured highlights.
  return clamp(a*(1.22*a+.32)/(a*(1.14*a+.57)+.26),0.,1.);
}
`;
