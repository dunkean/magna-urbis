// Shared metric charts. The workshop lights linear RGB directly, while
// the city writes it into its cached ground tiles in display space.
export const GRAIN_HASH_GLSL = `float grainHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}`;
export const WEAR_NOISE_GLSL = `float wearNoise(vec2 p){
  vec2 i=floor(p),a=smoothstep(vec2(0.),vec2(1.),fract(p));
  return mix(mix(grainHash(i),grainHash(i+vec2(1,0)),a.x),
             mix(grainHash(i+vec2(0,1)),grainHash(i+vec2(1)),a.x),a.y);
}`;
export const FORECOURT_GLSL = `vec3 forecourt(vec2 p,bool modern){
  // Worn stone setts. Keep joints metric and resolve them gradually at
  // distance. Long-period stains and moss cross individual stone edges.
  vec2 d=fwidth(p);
  float aa=max(d.x,d.y);
  if(modern){
    vec2 gap=abs(fract(p/1.8+.5)-.5)*1.8;
    float seam=1.-smoothstep(.0,.009+aa,min(gap.x,gap.y));
    return vec3(.184,.20,.225)*(.98+.075*wearNoise(p*2.7)-.32*seam);
  }
  float patina=wearNoise(p*.47+vec2(3.2,1.3));
  vec2 q=p+vec2(.012*wearNoise(p*2.7),.015*wearNoise(p*1.95));
  float row=floor(q.y/.245);
  q.x+=.43*grainHash(vec2(row,7.));
  vec2 scale=vec2(.415,.245);
  vec2 blockId=floor(q/scale);
  vec2 corner=abs(fract(q/scale)-.5)*scale-scale*.5+.023;
  float seam=length(max(corner,vec2(0.)))+min(0.,max(corner.x,corner.y))-.016;
  float joint=smoothstep(-aa*.65,.003+aa*.65,seam);
  float value=grainHash(blockId);
  vec3 stone=mix(vec3(.205,.18,.141),vec3(.39,.335,.252),value);
  vec3 soil=mix(vec3(.075,.056,.035),vec3(.084,.104,.041),smoothstep(.37,.79,patina));
  vec3 paving=mix(stone,soil,.8*joint);
  paving=mix(paving,vec3(.278,.244,.193),smoothstep(.02,.13,aa));
  float grit=wearNoise(p*48.)-.5;
  return paving*(.75+.39*patina+.16*wearNoise(p*6.)+.19*grit*(1.-smoothstep(.01,.04,aa)));
}`;
