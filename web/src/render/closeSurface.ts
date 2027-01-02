import { WEAR_NOISE_GLSL } from './forecourt';

// Material response shared by the inspection camera and the tilted map.
// Inputs are the same metric chart and sRGB pigment. Output is linear RGB.
export const CLOSE_MATERIAL_STATE = `vec3 reliefNormal;
float cavity=1., reliefDepth=.016, gloss=.03, roofRelief=0.;
`;
export const CLOSE_MATERIAL_GLSL = `${WEAR_NOISE_GLSL}
vec3 closeSurface(vec3 paint,float layer,vec3 n,vec3 vp,vec3 chart,int cls,float fp){
  vec3 originalPaint=paint;
  // Each family of classes has its own statement. A condition mixing a flag with several class
  // tests crashes the NVIDIA Vulkan driver (see forestCrown in ground/modules/crowns.glsl).
  bool straw=cls==7 || cls==8;
  bool thatch=straw || cls==9;
  bool earth=cls==24 || cls==14;
  bool lime=cls==19 || cls==15;
  bool metal=cls==16 || cls==31;
  if(premium){
    if(cls>0 && cls<=13 && cls!=6 && n.y>.09){
      roofRelief=cls>=7 && cls<=10 ? .58 : 1.;
      // Bend pigment and height together. The chart is in metres, so
      // courses stay registered while the camera moves along a slope.
      if(cls<=5 || cls==11){
        vec2 q=chart.xy;
        chart.xy+=(.78+.26*exposure)*vec2(.029*(wearNoise(q*.81)-.5),
          .048*(wearNoise(q*vec2(.93,.46)+3.7)-.5));
      }
    }
    bool hard=cls==19 || cls==22 || cls==23 || cls==24 || cls==27 || cls==29 || cls==30;
    reliefDepth=metal?.006:hard?.032:straw?.038:cls<19?.024:.014;
    gloss=metal?.23:hard?.037:cls<19?.074:.045;
  }
  if(premium && thatch){
    // Coherent straw bundles flow downhill even on long, uninterrupted pans.
    float clump=wearNoise(chart.xy*vec2(3.2,.39)+1.4);
    chart.x+=.053*(clump-.5);
    chart.y+=.072*(wearNoise(chart.xy*vec2(1.7,.45))-.5);
    paint*=mix(vec3(.71,.66,.59),vec3(1.02,.96,.85),clump);
    gloss=.012;
  }
  if(premium && (earth || lime)){
    // Broad efflorescence and rain wash must not repeat every three
    // metres. Anchor the patina to the building, even across a UV seam.
    vec2 pos=abs(n.y)>.68 ? vp.xz : vec2(vp.x*n.z-vp.z*n.x,-vp.y);
    float field=wearNoise(pos*.74+.28*wearNoise(pos*2.7));
    float wash=wearNoise(pos*vec2(6.7,.85)+.32*field);
    float dust=smoothstep(.33,.86,.72*field+.28*wash);
    if(medina && earth) dust=.43+.31*(dust-.5);
    // Light enough for the wall next to it, which a coarser level draws without it, to stay the same wall.
    paint*=mix(vec3(.945,.92,.895),vec3(1.03,1.045,1.06),dust);
    reliefDepth=earth?.018:.009;
    gloss=earth?.007:.018;
  }
  vec3 skin=craftedSurface(paint,layer,n,vp,chart,float(cls),fp);
  if(premium && medina && earth){
    skin=mix(paint,skin,.69);
    reliefNormal=normalize(mix(n,reliefNormal,.70));
  }
  bool panel=metal || cls==30;
  if(premium && modernStudio && panel){
    reliefNormal=normalize(mix(n,reliefNormal,.39));
    skin=mix(paint,skin,.83);
  }
  if(premium && cls>0 && cls<31 && fp<.042){
    // Grain smaller than an atlas texel, filtered in metres. Avoid
    // embossing the pigment of every wall as though it were cut stone.
    bool stone=cls==22 || cls==23 || cls==29 || cls==30;
    bool mineral=earth || lime || stone;
    bool fibre=thatch || cls==11;
    vec2 frequency=fibre ? vec2(155.,6.) : vec2(104.,104.);
    vec2 q=chart.xy*frequency;
    vec2 footprint=fwidth(q);
    float keep=1.-smoothstep(.42,1.7,max(footprint.x,footprint.y));
    float pores=wearNoise(q)-.5;
    float grit=wearNoise(q*.39+3.1)-.5;
    float strength=mineral?.168:fibre?.215:.073;
    float detail=pores*keep+.54*grit*(1.-smoothstep(.013,.042,fp));
    if(medina && earth) detail*=.35;
    if(modernStudio)detail*=.32;
    skin*=1.+strength*detail;
    vec3 gx=cross(dFdy(vp),n),gy=cross(n,dFdx(vp));
    float det=dot(dFdx(vp),gx);
    vec3 slope=dFdx(detail)*gx+dFdy(detail)*gy;
    if(abs(det)>1e-10)reliefNormal=normalize(reliefNormal-slope/det*(mineral?.0019:.00094));
  }
  vec3 ink=pow(max(skin,vec3(0.)),vec3(2.2));
  if(exposure < -1.) return ink;
  // Grain and tool marks belong to the stock, even when it is new.
  // Exposure controls bleaching, runoff and dirt, never texture opacity.
  float age=exposure<0. ? .07 : .31+.69*exposure;
  vec3 p=vp;
  vec2 uv=abs(n.y)>.72 ? p.xz : vec2(p.x*n.z-p.z*n.x,p.y*.37);
  float patches=wearNoise(uv*.52)+.42*wearNoise(uv*1.7)+.21*wearNoise(uv*5.);
  float streak=wearNoise(uv*vec2(5.,1.35));
  float damp=(1.-smoothstep(.0,1.4,p.y+.38*patches))*.47;
  float stain=smoothstep(.72,1.35,patches+.16*streak)*.35+damp;
  if(modernStudio || medina)age*=.55;
  float grey=dot(ink,vec3(.21,.72,.07));
  if(cls==20 || cls==21 || cls==11){
    float run=wearNoise(uv*vec2(16.,2.)+.56*streak);
    float bleach=smoothstep(.15,.94,.46*patches+.41*run+.17*streak);
    // Silver the exposed boards but retain honey in protected areas.
    float silver=age*(.13+.66*bleach);
    // Shingles painted red keep their dye: bleached, they turned pink.
    float most=max(originalPaint.r,max(originalPaint.g,originalPaint.b));
    if(cls==11)silver*=1.-.85*smoothstep(.45,.58,(most-min(originalPaint.r,min(originalPaint.g,originalPaint.b)))/max(.05,most));
    ink=mix(ink,vec3(1.04,1.,.94)*grey,silver);
    ink*=mix(vec3(.71,.64,.58),vec3(1.07,1.08,1.11),bleach);
    ink*=1.-age*(damp*.65+.24*smoothstep(.46,.93,run));
  }
  // Stains only darken: the pigment keeps its hue, which the age of the house changes (houseWearShader.ts).
  return ink*(1.-age*stain);
}`;
