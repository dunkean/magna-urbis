import { PLAIN_WEAR, WEAR_CODE, WEAR_STEPS } from '../houseWear';
/** The age of a house, on the finished pigment of each of its faces and before any light (buildingsShader.ts): every material fails in its own way. Distances are metres of the wall or of the roof slope, and every
 * mark fades before it is under the pixel; what is left from afar is its mean tone. Needs BUILDING_GRAIN_GLSL. */
export const WEAR_DECODE_GLSL = `
// The age of the building (houseWear.ts wearCode) over the rest of the channel: x from 0 to 1, or -1 without one; y what is under its render.
vec2 takeWear(inout float packed_){
  float code=floor(packed_/${WEAR_CODE}.);
  if(code<.5)return vec2(-1.,0.);
  packed_-=code*${WEAR_CODE}.;
  float under=floor(code/${WEAR_STEPS + 1}.);
  return vec2((code-under*${WEAR_STEPS + 1}.-1.)/${WEAR_STEPS - 1}.,under);
}`;
/** From about a third of a metre per pixel, and at any distance where `under` says PLAIN_WEAR, no mark is left: the fields are not computed at all. Their thresholds widen as they fade, so that each
 * material goes into the mean of its own marks: the same lines draw both, and nothing jumps in between.
 * Each noise stands here once for every material: Direct3D compiles each call again in place, and one set per material doubled the wait for the first house. */
export const HOUSE_WEAR_GLSL = `
// Not the sine hash of the grain: far from the origin its last bits depend on how each call was compiled, which cut the large fields along the lines of their lattice.
float ageHash(vec2 p){
  vec3 k=fract(p.xyx*.1031);
  k+=dot(k,k.yzx+33.33);
  return fract((k.x+k.y)*k.z);
}
// Four fields in one call, each from -1 to 1 at its own (x,y): the card takes them side by side, and Direct3D compiles one body instead of four.
vec4 ageHashes(vec4 x,vec4 y){
  vec4 a=fract(x*.1031),b=fract(y*.1031),more=a*(b+33.33)+b*(a+33.33)+a*(a+33.33);
  return fract((a+b+2.*more)*(a+more));
}
vec4 ageNoises(vec4 x,vec4 y){
  vec4 i=floor(x),j=floor(y),f=x-i,g=y-j;
  f=f*f*(3.-2.*f);g=g*g*(3.-2.*g);
  return mix(mix(ageHashes(i,j),ageHashes(i+1.,j),f),mix(ageHashes(i,j+1.),ageHashes(i+1.,j+1.),f),g)*2.-1.;
}
float wearCut(float edge,float v,float soft_){return smoothstep(edge-soft_,edge+soft_,v);}
// rgb: the finished pigment; base: the paint of the face; eave: metres under its eaves, where the mesh knows them.
vec3 houseWeathering(vec3 rgb,vec3 base,float cls,vec3 N,vec3 p,float below,float fp,vec2 age){
  const vec3 LUMA=vec3(.3,.59,.11);
  bool plain=age.y>${PLAIN_WEAR - 0.5};
  float wear=age.x,under=plain?1.:age.y,tone=dot(base,LUMA);
  // Just built: clean faces, the drawing without its stains.
  rgb=mix(rgb,base*(.4+.6*dot(rgb,LUMA)/max(.02,tone))*1.02,.5*(1.-smoothstep(.06,.24,wear)));
  float grey=dot(rgb,LUMA),h=length(N.xz);
  // Joinery, trim, and every face of the plainest detail: one tone for the age.
  if(cls<.5){
    float aged=smoothstep(.2,1.,wear);
    rgb=mix(rgb,vec3(grey)*vec3(.97,.94,.88),.38*aged)*(1.-.17*aged);
  }else{
  int c=int(cls+.5);
  bool roof=N.y>.09;
  if(c>18)roof=false;
  // What it is made of: 0 tiles, 1 straw, 2 flat roof, 3 sheet roof, 4 felt, hides and turf; 5 render, 6 earth, 7 brick, 8 stone, 9 wood, 10 concrete, 11 steel, 12 glass, 13 the rest.
  // And its piece: a tile, a brick, a pane, or a piece of what the render covers, the concrete's bars among them.
  int kind=13;
  vec2 unit=vec2(.8);
  if(roof){
    kind=4;
    if(c<6){kind=0;unit=c==4?vec2(.22,.25):c==5?vec2(.4,.55):vec2(.2,.35);}
    if(c==11){kind=0;unit=vec2(.3,.24);}
    if(c==12){kind=0;unit=vec2(.3,.24);}
    if(c>6&&c<10)kind=1;
    if(c==6)kind=2;
    if(c==14)kind=2;
    if(c==15)kind=2;
    if(c==16)kind=3;
  }else{
    if(c==19)kind=5;
    if(c==20)kind=5;
    if(c==25)kind=5;
    if(kind==5)unit=under<.5?vec2(.23,.078):under<1.5?vec2(.34,.2):under<2.5?vec2(1.3,.05):under<3.5?vec2(.4,.13):vec2(.9,.16);
    if(c==24){kind=6;under=3.;unit=vec2(.4,.13);}
    if(c==22){kind=7;unit=vec2(.23,.078);}
    if(c==23){kind=8;unit=vec2(.5,.3);}
    if(c==27){kind=8;unit=vec2(.5,.3);}
    if(c==29){kind=8;unit=vec2(.5,.3);}
    if(c==21)kind=9;
    if(c==26)kind=9;
    if(c==30){kind=10;under=4.;unit=vec2(.9,.16);}
    if(c==16)kind=11;
    if(c==31){kind=12;unit=vec2(1.5,1.6);}
  }
  vec2 down=h>.02?N.xz/h:vec2(1.,0.);
  vec2 q=roof?vec2(dot(p.xz,vec2(down.y,-down.x)),dot(p.xz,down)/max(N.y,.2)):vec2(dot(p.xz,vec2(-down.y,down.x)),p.y);
  float height=roof?50.:p.y,eave=!roof&&below<2.?1.-smoothstep(.1,2.,below):0.;
  // How much of the marks is left, and how far their thresholds spread in exchange.
  float marks=plain?0.:1.-smoothstep(.17,.34,fp),spread=sqrt(1.-marks*marks);
  float near=marks*grainKeep(unit.y,fp),soft_=clamp(1.4*fp,.02,.3),old=smoothstep(.16,.9,wear);
  float wide=0.,hand=0.,fist=0.,runs=0.,mended=0.,lot=0.,own=.5,drip=0.;
  vec2 into=vec2(.5);
  if(marks>0.){
    // One broad field, a hand's breadth, a fist's, and the places somebody mended.
    vec2 shift=vec2(float(c)*2.3+3.*N.x,3.*N.z);
    vec4 field=marks*ageNoises(q.x*vec4(.45,2.2,8.1,.66)+vec4(shift.x,shift.x+11.,5.,71.),q.y*vec4(.55,2.2,8.1,.85)+vec4(shift.y,shift.y+11.,5.,71.));
    wide=field.x;hand=field.y;fist=field.z*grainKeep(.125,fp);
    mended=field.w+.2*hand+.14*fist;
    // The piece under the pixel, its own draw, and the lot it came with; then the runs of the rain.
    float odd=.5*mod(floor(q.y/unit.y),2.);
    vec2 u=vec2(q.x/unit.x+odd,q.y/unit.y),cell=floor(u),batch=(cell-vec2(odd,0.)+.5)*unit*(roof?vec2(.7):vec2(.35,1.7))+41.;
    into=fract(u);
    own=ageHash(cell+2.9);
    field=marks*ageNoises(vec4(q.x*(roof?4.1:5.3)+.25*hand+31.,batch.x,0.,0.),vec4(q.y*.33+31.,batch.y,0.,0.));
    runs=field.x*grainKeep(.19,fp);lot=field.y;
    // What comes down from the eaves, one run at a time.
    float column=floor(q.x/.55),y=q.y/2.6+ageHash(vec2(column,3.)),one=ageHash(vec2(column,floor(y)+3.5));
    float top=.45+.5*fract(one*57.3),fall=top-fract(y),girth=.05+.27*fract(one*13.7)*fract(one*13.7);
    float aside=abs(fract(q.x/.55)-.5-.3*(fract(one*31.9)-.5)+.03*sin(q.y*9.+one*40.));
    drip=(1.-smoothstep(.25*girth,girth,aside))*smoothstep(0.,.02,fall)*(1.-smoothstep(.1,top,fall))*step(1.-.1-.6*old,fract(one*91.1))*(.45+.55*fract(one*7.3))*grainKeep(.28,fp);
  }
  // Water: what the wall drinks under its eaves, and what rises from the ground.
  float wet=old*smoothstep(-.05-.18*spread,.75+.18*spread,runs+.45*wide+.5*eave);
  float rise=(.18+.95*wear)*(1.+.55*wide+.28*hand);
  float damp=smoothstep(.12,.75,wear)*(1.-smoothstep(.35*rise,rise,height))*step(-1000.,height);
  if(roof){
    // Away from the sun the cover never dries.
    float shade=1.-smoothstep(-.1,.75,dot(N,roofSunDirection()));
    float moss=.8*wearCut(mix(1.25,.22,smoothstep(.33,1.,wear)),.5*wide+.45*hand+.45*fist+.5*shade,.14+fp+.4*spread);
    vec3 green=mix(vec3(.37,.40,.20),vec3(.47,.47,.27),.5+.5*fist)*(.55+.9*grey);
    if(kind==0){
      if(c==3)moss*=.2;
      // Shingles go silver, unless they were painted.
      float most=max(base.r,max(base.g,base.b)),dyed=smoothstep(.25,.5,(most-min(base.r,min(base.g,base.b)))/max(.05,most));
      rgb=mix(rgb,vec3(grey)*vec3(.95,.93,.88),(c>=11?mix(.6,.24,dyed):.26)*old);
      rgb*=1.-.17*old*smoothstep(-.3-.68*spread,.7+.68*spread,wide+.5*hand);
      rgb=mix(rgb,vec3(.62,.60,.50)*(.5+.8*grey),.30*old*smoothstep(.15-.26*spread,.6+.26*spread,fist+.45*hand));
      // Single tiles and short runs replaced in another firing, then slipped, then gone down to the boards. The drawing of the tile stays: only its firing is another.
      float other=step(1.-(.03+.5*step(.3,lot))*smoothstep(.12,.45,wear)*.6,own);
      vec3 fresh=c<=3?vec3(1.16,1.06,.98):c>=11?vec3(1.15,1.1,1.02):vec3(1.14,1.14,1.16);
      rgb=mix(rgb,mix(rgb,base*grey/max(.03,tone),.6)*fresh*(.84+.34*fract(own*37.)),.8*other*near);
      float slipped=step(1.-.10*smoothstep(.58,.95,wear),fract(own*61.7))*near;
      rgb*=1.-.55*slipped*(1.-smoothstep(.16,.3,into.y));
      float least=mix(1.35,.50,smoothstep(.6,1.,wear));
      float gone=mix(wearCut(least+.05,.8*lot+.06,.15+.5*spread),step(least,.8*lot+.14*fract(own*17.3)),near);
      vec3 board=mix(vec3(.12,.10,.085),vec3(.41,.34,.26)*(.85+.3*fract(own*5.1)),mix(.45,smoothstep(.20,.24,abs(fract(q.y/.19)-.5)+.1*fist),grainKeep(.19,fp)));
      board=mix(board,vec3(.46,.39,.30),(1.-smoothstep(.06,.09,abs(fract(q.y/.35)-.5)))*grainKeep(.35,fp));
      rgb=mix(rgb,board,.92*gone);
      moss*=1.-gone;
    }else if(kind==1){
      // Straw greys, settles into hollows, and is mended in fresh bundles.
      rgb=mix(rgb,vec3(grey)*vec3(.93,.90,.83),.62*old);
      rgb*=1.-.42*smoothstep(.15-.76*spread,.75+.76*spread,-wide-.35*hand)*smoothstep(.45,.95,wear);
      rgb=mix(rgb,vec3(.74,.62,.38)*(.72+.5*grey),.6*wearCut(.5,mended,.05+fp+.7*spread)*smoothstep(.25,.5,wear));
    }else if(kind==2){
      // Flat roofs: where the water stood, and what grows out of its mud.
      float pool=wearCut(.28,wide+.3*hand,.06+fp+.7*spread),ring=marks*pool*(1.-wearCut(.4,wide+.3*hand,.07+fp));
      rgb*=1.-old*(.22*pool+.13*ring+.08);
      moss=.75*wearCut(mix(1.1,.5,smoothstep(.45,1.,wear)),.5*wide+.35*hand+.6*fist,.08+fp)*grainKeep(.3,fp);
    }else if(kind==3){
      vec3 dull=under>3.5?vec3(.47,.29,.19)*(.7+.6*grey):mix(rgb,vec3(grey)*vec3(1.02,1.06,1.05),.6)*1.05;
      rgb=mix(rgb*(1.-.1*old),dull,clamp(old*(.35+.5*runs+.4*wide),0.,under>3.5?.85:.7));
      moss*=.2;
    }else{
      // Felt, hides and turf: patches of another piece.
      rgb*=1.-old*(.14+.1*wide);
      if(c!=10)rgb=mix(rgb,base*(.82+.4*own),.45*mix(.28,step(.72,fract(own*29.)),marks)*smoothstep(.3,.6,wear));
      if(c>16)moss*=.4;
    }
    rgb=mix(rgb,green,moss);
  }else if(h>.3){
  // What the render covered: brick, rubble, laths, earth, concrete.
  vec3 core=under<.5?vec3(.56,.40,.32):under<1.5?vec3(.56,.52,.45):under<2.5?vec3(.50,.40,.29):under<3.5?vec3(.56,.44,.32):vec3(.55,.54,.51);
  vec3 seam=under>1.5&&under<2.5?vec3(.17,.13,.10):under>3.5?vec3(.50,.27,.15):core*1.12;
  vec2 edge=(.5-abs(into-.5))*unit;
  float gap=under>1.5&&under<2.5?.011:.006,aa=max(.002,.5*fp);
  float joint=1.-smoothstep(gap-aa,gap+aa,under>1.5?edge.y:min(edge.x,edge.y));
  core=mix(core*(.86+.28*mix(.5,own,near)),seam,.82*joint*near)*(1.+.07*fist);
  // Where it has come off.
  float fallen=.58*wide+.34*hand+.24*fist+.42*(1.-smoothstep(.1,1.7,height))+.2*eave;
  float least=mix(1.25,.34,smoothstep(.46,1.,wear));
  if(kind==10)least+=.03;
  if(kind==6)least+=.04-.1*smoothstep(.55,.95,wear);
  float hole=wearCut(least,fallen,soft_+.44*spread),rim=(1.-smoothstep(0.,.05+soft_,fallen-least))*marks*grainKeep(.2,fp);
  float lip=(1.-smoothstep(0.,.22,fallen-least))*marks*grainKeep(.25,fp);
  float block=(1.-smoothstep(.46-fp,.49,max(abs(into.x-.5),abs(into.y-.5))))*near;
  vec3 foot=mix(vec3(1.),vec3(.66,.66,.57),damp);
  if(kind==5){
    rgb*=mix(vec3(1.),vec3(.70,.67,.60),.62*wet)*mix(vec3(1.),foot,.75)*(1.-.19*drip*old)*(1.-.07*old);
    // Newer repairs, in a render that never took the colour of the first.
    float mend=wearCut(.52,mended,.03+soft_+.7*spread)*smoothstep(.3,.5,wear)*(1.-.6*smoothstep(.6,.9,wear));
    rgb=mix(rgb,mix(vec3(tone),base,.55)*.99,.24*mend);
    // The render stands two centimetres proud: its broken edge is pale, and shades the wall under it.
    rgb=mix(rgb,mix(core*mix(1.,.8,wet)*mix(vec3(1.),foot,.6)*(1.-.3*lip),base*.9,.3*rim),hole);
  }else if(kind==6){
    // Raw earth: the foot is eaten, the rain cuts gullies, and each repair keeps its own earth.
    float mend=wearCut(.42,mended,.05+soft_+.7*spread)*smoothstep(.27,.46,wear)*(1.-.5*smoothstep(.6,.9,wear));
    rgb*=mix(vec3(1.),vec3(1.14,1.12,1.08)*(1.+.05*fist),mend);
    float gully=smoothstep(.22-.11*spread,.66+.11*spread,runs+.25*wide+.6*eave)*smoothstep(.3,.75,wear);
    float eaten=smoothstep(.28,.72,wear)*(1.-wearCut(.28+.55*wear,height-.4*wide-.18*hand,.06+soft_+.2*spread));
    rgb*=(1.-.24*gully-.12*wet-.16*drip*smoothstep(.25,.6,wear))*(1.-.28*eaten);
    // The coat of mud is put on again every few years. Left alone it comes off in sheets, down to the bricks of the wall.
    rgb=mix(rgb,base*core/vec3(.56,.44,.32)*(.80-.22*rim),.9*hole);
    rgb*=mix(vec3(1.),foot,.4);
  }else if(kind==7||kind==8){
    bool brick=kind==7;
    // Hollowed joints: what the drawing has dark goes deeper.
    rgb*=1.-.38*old*clamp((tone-grey)*6.,0.,1.);
    // Soot and weather crust where the rain does not wash, in long bands under the eaves and in runs, never in clouds: each brick takes it whole.
    float each=(own-.5)*near;
    float soot=old*smoothstep(.05-.18*spread,.85+.18*spread,.9*runs+.45*lot+.7*eave+.5*each);
    rgb=mix(rgb,vec3(grey)*vec3(.66,.64,.61),.34*soot)*(1.-.27*drip*old);
    // Courses the frost has worked loose: their faces are gone, a darker and rougher red behind.
    float spall=smoothstep(.45,1.,wear)*smoothstep(0.,.42,.42*smoothstep(.5,1.,wear)-.66+.8*lot+.75*each+.25*(1.-smoothstep(.2,1.4,height))+.2*eave);
    rgb*=1.-(brick?vec3(.20,.27,.29):vec3(.17))*spall*grainKeep(unit.x,fp);
    // Salts over the damp line.
    float salts=smoothstep(.28,.55,wear)*smoothstep(.55*rise,.95*rise,height)*(1.-smoothstep(rise,1.5*rise+.2,height))*smoothstep(-.1-.68*spread,.6+.68*spread,hand+.5*fist);
    rgb=mix(rgb,vec3(.80,.78,.73),.33*salts)*mix(vec3(1.),foot,.65);
    // Put in later, one by one and in small lots; then those that fell out.
    float chosen=step(1.-(.012+.5*step(.4,mended))*smoothstep(.3,.6,wear),fract(own*43.1));
    rgb*=mix(vec3(1.),(brick?vec3(1.16,1.05,.97):vec3(1.12,1.11,1.08))*(.92+.2*fract(own*23.)),chosen*block);
    rgb*=(1.-.67*block*step(1.-(brick?.02:.012)*smoothstep(.64,.95,wear),fract(own*71.9)));
  }else if(kind==9){
    // Bare boards turn silver in the sun; paint comes off first where the water stands.
    float paint=smoothstep(.16,.34,max(max(base.r,base.g),base.b)-min(min(base.r,base.g),base.b));
    float bare=wearCut(mix(1.1,-.15,smoothstep(.3,1.,wear)),.5*wide+.45*hand+.3*runs+.4*fist+.4*damp,.1+soft_+.44*spread);
    rgb=mix(rgb,vec3(.60,.585,.555)*(.55+.62*grey),old*mix(.62,.9*bare,paint)*(.72+.28*hand));
    rgb*=(1.-.3*wet*(1.-.4*paint))*mix(vec3(1.),foot,.75);
  }else if(kind==10){
    rgb*=mix(vec3(1.),vec3(.66,.64,.60),.6*wet)*(1.-.34*drip*old)*mix(vec3(1.),foot,.6);
    float rust=smoothstep(.55,.95,wear)*smoothstep(-.22,.1,fallen-least)*smoothstep(0.,.6,runs);
    rgb=mix(mix(rgb,rgb*vec3(.86,.62,.44),.7*rust),core*.86,hole);
  }else if(kind==11){
    // Steel rusts from its edges and its fixings, and weeps.
    float eat=wearCut(mix(1.2,.42,smoothstep(.22,.95,wear)),.3*wide+.42*hand+.65*fist+.5*damp+.45*eave,.16+soft_+.3*spread);
    rgb*=1.-.20*wet;
    rgb=mix(rgb,rgb*vec3(.84,.62,.46),.9*drip*smoothstep(.3,.7,wear));
    rgb=mix(rgb,mix(vec3(.33,.20,.14),vec3(.52,.33,.20),.5+.45*fist)*(.65+.6*grey),.82*eat);
    rgb=mix(rgb,vec3(dot(rgb,LUMA)),.25*old)*(1.-.14*old);
  }else if(kind==12){
    rgb=mix(rgb,vec3(.55,.53,.48),.55*clamp(old*(.4+.35*wide+.25*runs)+.5*damp,0.,1.));
    float lost=.3*smoothstep(.6,1.,wear);
    rgb=mix(rgb,mix(vec3(.25,.22,.17),own>.9?vec3(.47,.38,.28):vec3(.07,.08,.09),marks),.92*mix(lost,step(1.-lost,own),marks));
  }else{
    // Skins, and everything without a family.
    rgb*=(1.-.16*old)*mix(vec3(1.),foot,.7*max(damp,.6*wet));
  }
  }
  }
  return rgb;
}
`;
