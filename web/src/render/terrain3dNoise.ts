/** Isolated host wrapper uses its native level(0) and existing detail uniforms.
 * terrain3dDetail returns a delta, for s += terrain3dDetail(world,s). Noise
 * derivatives condition the fractal and provide its lighting normal; envelope
 * derivatives are deliberately omitted, as in the original display refiner. */
export const TERRAIN_3D_NOISE_GLSL = `
float terrain3dBaseHeight(vec2 world) {
  float h=level(0,world).x;return uFloor>0.?max(h,uFloor):h;
}
vec3 terrain3dGradientNoise(vec2 p, uint seed) {
  vec2 cell = floor(p), f = p - cell; vec2 g[4];
  for (int k=0;k<4;k++) {
    uvec2 q=uvec2(ivec2(cell))+uvec2(k&1,k>>1);
    uint h=q.x*374761393u^q.y*668265263u^seed;
    h=(h^(h>>13u))*1274126177u;h^=h>>16u;
    float angle=float(h)/4294967296.0*6.283185307179586;g[k]=vec2(cos(angle),sin(angle));
  }
  float a=dot(g[0],f),b=dot(g[1],f-vec2(1.,0.)),c=dot(g[2],f-vec2(0.,1.)),d=dot(g[3],f-vec2(1.));
  vec2 u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
  float value=a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y;
  vec2 gradient=g[0]+(g[1]-g[0])*u.x+(g[2]-g[0])*u.y+(g[0]-g[1]-g[2]+g[3])*u.x*u.y
    +du*vec2((b-a)+(a-b-c+d)*u.y,(c-a)+(a-b-c+d)*u.x);
  return vec3(value,gradient)*1.4;
}
vec3 terrain3dSurface(vec2 world,float sourceCell,uint seed,vec4 a,vec3 b,int octaveCount) {
  float cell=max(.25,sourceCell);
  float probe=max(.125,cell*.25),radius=cell*4.;
  // The nine heights from one loop (one inlined level() instead of nine): centre, then +-x/+-y at the probe, then
  // n, s, e, w at the radius. The centre alone when it is not above the floor.
  float hv[9];
  for(int k=0;k<9;k++){
    vec2 o=k==0?vec2(0.):k==1?vec2(probe,0.):k==2?vec2(-probe,0.):k==3?vec2(0.,probe):k==4?vec2(0.,-probe):k==5?vec2(0.,-radius):k==6?vec2(0.,radius):k==7?vec2(radius,0.):vec2(-radius,0.);
    hv[k]=terrain3dBaseHeight(world+o);
    if(k==0&&hv[0]<=0.)break;
  }
  float h=hv[0];if(h<=0.)return vec3(h,0.,0.);
  vec2 g=vec2(hv[1]-hv[2],hv[3]-hv[4])/(2.*probe);
  float slope=length(g),n=hv[5],s=hv[6],e=hv[7],w=hv[8];
  float relief=max(max(abs(h-n),abs(h-s)),max(abs(h-e),abs(h-w)))/radius;
  float crest=smoothstep(.002,.025,(h-(n+s+e+w)*.25)/radius)*smoothstep(.04,.2,max(slope,relief));
  float mountain=smoothstep(.04,.2,slope);if(a.x==0.||(crest==0.&&mountain==0.))return vec3(h,g);
  vec2 downhill=g/max(slope,1e-6),accumulated=vec2(0.),residualGradient=vec2(0.);float wavelength=cell*8.*a.w,residual=0.;
  for(int k=0;k<12;k++) {
    if(k>=(uQuality>0?2:min(12,max(1,octaveCount+4)))||wavelength<.125)break;
    float angle=.37+float(k)*2.399963229728653,c=cos(angle),sn=sin(angle),ratio=wavelength/cell;
    vec3 v=terrain3dGradientNoise(vec2(world.x*c-world.y*sn,world.x*sn+world.y*c)/wavelength,seed+uint(k*7919));
    float rounded=sqrt(v.x*v.x+.0025),signal=v.x*.45+(.24-rounded)*.55;
    vec2 d=vec2(v.y*c+v.z*sn,-v.y*sn+v.z*c)*(.45-.55*v.x/rounded);
    float broad=smoothstep(1.4,3.5,ratio),fine=1.-smoothstep(.045,.12,ratio);
    float envelope=broad*crest+fine*mountain*3.+(1.-max(broad,fine))*mountain*.015;
    float slopeWeight=pow(max((broad>.5?max(slope,relief):slope)+b.y,1e-6),b.x);
    accumulated+=d*(broad+fine*.15);
    float weight=1./(1.+.65*dot(accumulated,accumulated))/(1.+1.5*abs(dot(d,downhill)));
    float hurst=pow(max(ratio,1.),clamp(a.y,.7,1.3)-1.)*pow(min(ratio,1.),max(0.,a.y-1.));
    float amplitude=wavelength*a.x*hurst*envelope*slopeWeight*weight;
    residual+=signal*amplitude;residualGradient+=d*(amplitude/wavelength);
    wavelength/=clamp(a.z+.5,1.5,2.5);
  }
  float shore=b.z>0.?clamp(h/b.z,0.,1.):1.;
  return vec3(h+residual*shore,g+residualGradient*shore);
}
vec3 terrain3dDetail(vec2 world,vec3 base) {
  return terrain3dSurface(world,uSourceCell,uSeed,uDetailA,uDetailB,uOctaves)-base;
}
`;
