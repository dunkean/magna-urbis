/** Street-scale finish over the existing colour, before snow and lighting.
 * The table's material classes are shared with materialGrain. All distances
 * are in metres. No per-building texture or screen-space random phase. */
export const STREET_SURFACE_GLSL = `
vec3 streetSurface(vec3 rgb,vec3 paint,int c,vec3 N,vec3 p,float fp,bool crafted,float gain,float direction){
  bool wall=c>=19;
  bool tiled=c==1||c==2||c==3||c==4||c==11;
  bool mineral=c==5||c==6||c==14||c==15||c==19||c==20||c==22||c==23||c==24||c==27||c==29||c==30;
  bool fibre=c==7||c==8||c==9||c==12||c==13||c==21||c==25||c==26;
  if(!(tiled||mineral||fibre||c==10))return rgb;
  float h=length(N.xz);
  vec2 down=h>.02?N.xz/h:vec2(cos(direction),sin(direction));
  // Match coverGrainMarks on the painted pans, including the flat roof axis.
  vec2 q=vec2(dot(p.xz,vec2(down.y,-down.x)),wall?p.y:dot(p.xz,down)/max(N.y,.2));
  float nearWeight=1.-smoothstep(.035,.14,fp);
  float fine=grainKeep(.065,fp);
  float fleck=fine*grainNoise(q*16.+3.7);
  float patchTone=grainNoise(q*1.35+float(c));
  bool plank=c==21||c==12;
  // Render and masonry have no grain: only fibres and the courses of a roof run one way.
  vec2 along=plank?vec2(1.7,18.):wall&&!fibre?vec2(3.7,3.1):vec2(14.,1.4);
  float streak=grainNoise(q*along+patchTone*.31)*grainKeep(.085,fp);
  // A crafted timber swatch already carries grain along each plank
  // (or across the wall on log cabins). A second fixed axis makes plaid.
  float streakGain=fibre ? .105 : .029;
  if(crafted && plank)streakGain=.012;
  vec3 tone=vec3(1.+.037*patchTone+.045*fleck+streakGain*streak);
  float recess=clamp(dot(paint-rgb,vec3(.3,.59,.11))*11.,0.,1.);

  // Resolve the lap shadow inside the 5 cm grain texels. Only these painted
  // families have this spacing. Crafted pans already have their own courses.
  if(!crafted&&gain>0.&&tiled){
    bool rib=c==2||c==3;
    float stepY=c==4?.2:.4;
    float row=q.y/stepY;
    float across=q.x/.2+(rib?0.:.5*mod(floor(row),2.));
    float end=fract(across);
    float y=(fract(row+.5)-.5)*stepY;
    float aa=max(.002,.36*fp);
    float lap=1.-smoothstep(.009-aa,.009+aa,abs(y));
    float cut=1.-smoothstep(.005-aa,.005+aa,.2*min(end,1.-end));
    float strength=grainKeep(.2,fp)*gain;
    float crown=rib?-.105*cos(6.2831853*(end-.125)):0.;
    tone+=strength*(crown-.19*lap-.125*cut+.018+.08*(1.-smoothstep(0.,.014+aa,abs(y+.018))));
    recess=max(recess,strength*max(lap,cut));
  }
  // Broken hairlines along a warped contour in brittle finishes. Widen
  // their filter with the footprint and fade the line before it aliases.
  if(mineral&&fp<.035){
    float fracture=grainNoise(q*vec2(3.2,2.)+.105*fleck+patchTone*.42);
    float width=.022+fp*3.;
    float crack=(1.-smoothstep(.0,width,abs(fracture)))*smoothstep(.42,.74,patchTone);
    float softness=1.-smoothstep(.006,.035,fp);
#ifdef HOUSE_CLOSE_INSPECTION
    crack*=clamp(.24+.63*exposure,.025,.92);
#endif
    tone-=crack*softness*(c==19||c==24||c==14?.1:.14);
  }
  // Splash marks and rising damp die out at a ragged height. Growth favours
  // sheltered, porous joints. Keep dry earth, glazed and metallic finishes clean.
  // One wall in three or so stands in the wet: a slow noise over the town picks which.
  float wetFoot=wall?smoothstep(.12,.5,grainNoise(p.xz*.055+9.3)):0.;
  float damp=wall&&p.y>-1000.?(1.-smoothstep(.02,.5,p.y+.21*patchTone+.12*streak+.09*fleck))*(.25+.75*wetFoot):0.;
  tone-=damp*vec3(.15,.14,.12);
  if(c==1||c==2||c==4||c==5||c==10||c==11||c==21||c==22||c==23||c==27||c==29){
    float shade=1.-smoothstep(-.3,.65,dot(N,vec3(-.70,.62,-.36)));
    float wet=wall?damp:.42+.58*shade;
    float growth=smoothstep(.48,.91,-patchTone+.28*fleck+.22*streak+.35*recess);
    float moss=wet*growth*(.35+.65*max(recess,shade));
    vec3 olive=vec3(.74,.87,.46)*dot(rgb,vec3(.3,.59,.11));
#ifdef HOUSE_CLOSE_INSPECTION
    moss*=clamp(.38+exposure,.04,1.);
#endif
    rgb=mix(rgb,olive,nearWeight*.78*moss);
  }
  return rgb*mix(vec3(1.),tone,nearWeight);
}
// Shared Extra albedo for the world, the settings turntable and the workshop.
// Texture, wear and relief operate on the city's display-space pigments.
vec3 craftedSurface(vec3 paint,float layer,vec3 N,vec3 p,vec3 chart,float cls,float fp){
  vec3 ink=houseSurface(paint,layer,N,p,chart);
  if(fp<.14 && cls>.5 && cls<30.5)
    ink=streetSurface(ink,paint,int(cls+.5),N,p,fp,true,0.,0.);
  return ink;
}
`;
