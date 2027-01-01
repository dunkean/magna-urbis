import { TUFT } from './sward';
import { CROP } from './cropPlants';

/** Seven blades in the bank layer's (seed, side, height share, direction)
 * layout. Six outer leaves bend once. The centre has a folded tip, usable
 * as a seed head or a furled shoot without a second instance or draw. */
export function meadowTuftMesh(): { vertices: number[]; indices: number[] } {
  const vertices: number[] = [],
    indices: number[] = [];
  for (let k = 1; k <= 6; k++) {
    const first = vertices.length / 4,
      seed = k / 7,
      angle = k * 2.399963,
      bend = k % 2 ? 0.43 : 0.56;
    for (const t of [0, bend]) for (const side of [-1, 1]) vertices.push(seed, side, t, angle);
    vertices.push(seed, 0, 1, angle);
    indices.push(first, first + 1, first + 3, first, first + 3, first + 2, first + 2, first + 3, first + 4);
  }
  const stem = vertices.length / 4;
  for (const t of [0, 0.43, 0.76]) for (const side of [-1, 1]) vertices.push(0, side, t, 0);
  for (const side of [-1, 0, 1]) vertices.push(0, side, 0.89, 0);
  vertices.push(0, 0, 1, 0);
  // The rib at 7 shares its neighbours with both the stem and the point.
  for (const i of [0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4, 4, 5, 7, 4, 7, 6, 5, 8, 7, 6, 7, 9, 7, 8, 9]) indices.push(stem + i);
  return { vertices, indices };
}

/** Body of the ground cover branch in WORLD_BANK_VS. Cereal plants use
 * the same triangles as meadow tufts, with the variant byte for heading. */
export const MEADOW_TUFT_GLSL = `
      float t=blade.z, a=shape.z+blade.w;
      vec2 dir=vec2(cos(a),sin(a));
      vec2 gradient=(mod(floor(shape.w/vec2(1.,256.)),256.)-128.)/64.;
      if(shape.y>=${CROP.rice}){
        bool rice=shape.y==${CROP.rice};
        bool grain=rice||shape.y==${CROP.terrace};
        bool sun=shape.y==${CROP.sunflower};
        bool rape=shape.y==${CROP.rape};
        bool centre=blade.x==0.;
        float id=round(blade.x*7.);
        float vigor=fract(shape.z*.53+id*.43);
        vec2 side=vec2(-dir.y,dir.x);
        vec2 stem=vec2(cos(shape.z),sin(shape.z));
        float width=.007;
        float rise=t*plant.w;
        vec2 local=vec2(0.);
        vec3 leaf=tint.rgb*vec3(.84,1.08,.87);
        colour=leaf*mix(.49,1.25,t);
        if(grain){
          // Thin basal leaves around a bowed panicle. Two shorter culms
          // have their bend at the shoulder of their grain clusters.
          bool culm=id==3.||id==6.;
          if(centre)culm=true;
          if(culm){
            float s=centre?t:t==0.?0.:t==1.?1.:.79;
            float load=variant*smoothstep(.72,1.,s);
            float tip=smoothstep(.71,.81,s);
            width=(rice?.009:.006)+(rice?.038:.022)*tip*variant;
            local=dir*plant.w*((centre?.063:.135)*s*s+.18*load);
            rise=plant.w*(s-(rice?.265:.16)*load)*(centre?1.:.77+.14*vigor);
            vec3 hull=mix(vec3(.63,.71,.24),vec3(.89,.71,.31),smoothstep(.45,.99,variant));
            colour=mix(leaf*mix(.54,1.16,s),hull*(blade.y==0.?1.13:.9+.12*blade.y),tip*variant);
            localPos=vec3(blade.y,s,variant);
          }else{
            width=(rice?.025:.021)*mix(.83,1.28,t);
            local=dir*shape.x*(.09+1.24*t*t);
            rise*=.71+.28*vigor-.25*t*t;
          }
        }else if(centre){
          // The folded tip forms the flower. The sunflower's raised
          // central seed disc sits inside its ring of golden petals.
          float bloom=smoothstep(.71,.88,t)*variant;
          float span=sun?.135:rape?.064:.036;
          width=(sun?.013:.007)+bloom*span;
          local=stem*plant.w*.07*t;
          if(t>.8&&t<1.&&blade.y==0.)local+=stem*span*.42*bloom;
          vec3 petals=sun||rape?vec3(.99,.78,.096):shape.y==${CROP.clover}?vec3(.84,.49,.69):vec3(.95,.91,.79);
          if(sun&&blade.y==0.&&t<1.)petals=vec3(.26,.139,.058);
          colour=mix(colour,petals,bloom);
        }else{
          // Blades join the same tilted stalk at successively higher nodes.
          float joint=.1+id*(sun?.107:rape?.095:.064);
          float lengthM=shape.x*(sun?1.67:1.28)*(.71+.31*vigor);
          local=stem*plant.w*.07*joint+dir*lengthM*t;
          width=mix(.005,lengthM*(rape?.31:.49),smoothstep(.03,.41,t));
          rise=plant.w*joint+lengthM*t*(1.18-.96*t);
          colour=leaf*(.55+.48*t+.24*vigor+.12*blade.y);
          if(rape)colour=mix(colour,vec3(.94,.78,.18),variant*step(.91,t)*step(3.,id));
        }
        local+=side*blade.y*width;
        pos.xy+=local*fade;
        pos.z+=((rise-.032)*uRelief.y+.67*max(0.,dot(gradient,local))*uRelief.x)*fade;
        colour=mix(colour*(.91+.19*dot(dir,uSun.xy)),vec3(.86,.87,.82),tint.a*t);
      }else if(shape.y==${TUFT.crop}){
        // Pair outer ribbons 1..3 (culms) with 4..6 (ears). The culm
        // point forms a raised glume on the ear. The centre already has
        // a folded head, so a single instance bears four distinct ears.
        float id=round(blade.x*7.);
        float stalk=id>3.?id-3.:id;
        float axis=shape.z+2.0943951*stalk;
        vec2 radial=vec2(cos(axis),sin(axis));
        float rand=fract(shape.z*.73+stalk*.38);
        float head=id==0.?t:id>3.?(t==0.?.76:t==1.?1.:.89):(t==0.?0.:t==1.?.91:.76);
        float shoulder=1.-smoothstep(.0,.13,abs(head-.89));
        float halfWidth=.007+variant*.015*shoulder;
        vec2 foot=radial*shape.x*(id==0.?0.:.45);
        vec2 wind=vec2(.075,-.025)*plant.w*(.57+.86*rand);
        vec2 offset=foot+(wind+radial*shape.x*(.29+.34*rand))*head*head;
        offset+=vec2(-radial.y,radial.x)*blade.y*halfWidth;
        if(blade.y==0.) offset+=radial*shoulder*halfWidth*.78;
        float rise=plant.w*head*(id==0.?1.:.79+.2*rand);
        pos.xy+=offset*fade;
        pos.z+=((rise-.039)*uRelief.y+dot(gradient,foot)*uRelief.x)*fade;
        float light=.92+.15*dot(radial,uSun.xy);
        vec3 husk=tint.rgb*vec3(1.01,1.,1.16)+vec3(.037,.038,.053);
        localPos=vec3(blade.y,head,variant);
        colour=mix(tint.rgb*mix(.48,1.12,head),husk*(blade.y==0.?1.14:.96+.11*blade.y),variant*smoothstep(.72,.88,head))*light;
        colour=mix(colour,vec3(.86,.87,.82),tint.a*head);
      }else{
      bool shrub=shape.y==${TUFT.shrub};
      bool grazed=shape.y==${TUFT.grazed};
      bool rush=shape.y==${TUFT.rush};
      bool sedge=shape.y==${TUFT.sedge};
      bool meadow=shape.y==${TUFT.meadow};
      bool turf=meadow||shape.y==${TUFT.plain}.;
      bool centre=blade.x==0.;
      bool broad=variant>.81;
      bool flower=meadow&&variant<.039&&tint.a<.2;
      bool ear=centre&&variant<(meadow?.14:.055)&&plant.w>.18&&tint.a<.2;
      float vigor=fract(blade.x*4.31+variant);
      float spread=fract(blade.x*3.17+variant);
      float h=plant.w*(centre?1.:.57+.53*vigor);
      float bend=.50+.63*variant;
      float width=(.009+.009*variant)*(1.-.78*t);
      if(turf)width*=1.24;
      if(rush||sedge){
        // Hummocks fold back towards the mud. On the pool margin a few
        // straight rushes rise above the splayed and broken leaves.
        ear=rush&&centre&&variant>.42;
        bend=rush?.22+.39*spread:.67+.51*spread;
        width=rush?.0085:.015+.011*t;
        if(!centre){
          if(rush&&vigor<.27) h*=1.-.49*step(.8,t);
          if(sedge) h*=1.-.51*t*t*spread;
        }
      }else if(grazed){
        ear=centre&&plant.w>.25&&variant<.31;
        width=.013+.008*vigor;
        bend=.29+.42*spread;
        if(!ear) h*=1.-.29*t;
      }else if(broad){
        // A low rosette, broad at the shoulder and turning down at the tip.
        width=.011+.022*t;
        h*=1.-.45*t*t;
      }
      if(centre){
        bend*=.23;
        spread*=.15;
        if(ear){
          h*=rush?1.06:1.34+.20*fract(shape.z);
          width=t>.8?(flower?.031:.016):.0038;
        }
      }
      float rib=centre&&blade.y==0.&&t<1.?width*.8:0.;
      vec2 root=dir*(shape.x*.55*spread);
      vec2 local=root+dir*(shape.x*bend*t*t+rib);
      vec2 wind=meadow?vec2(.6,.8)*plant.w*(.08+.21*variant):vec2(.056,-.021);
      local+=vec2(-dir.y,dir.x)*blade.y*width+wind*t*t;
      float rise=h*t;
      if(shrub){
        // The six outer ribbons share three woody forks. Paired blades
        // have different bend parameters but meet at the same joint.
        float branch=floor(blade.x*3.5-.25);
        float axis=shape.z+2.0944*branch;
        vec2 radial=vec2(cos(axis),sin(axis));
        vec2 side=vec2(-radial.y,radial.x);
        root=vec2(0.);
        if(centre){
          local=vec2(-dir.y,dir.x)*blade.y*mix(.024,.068,t)+dir*rib;
          rise=plant.w*t;
        }else{
          float fork=step(.2,t),tip=step(.8,t);
          float split=mod(round(blade.x*7.),2.)*2.-1.;
          local=shape.x*(radial*(.39*fork+.35*tip)+side*.36*split*tip);
          local+=(side+radial*.48*split)*blade.y*mix(.013,.072,fork);
          rise=plant.w*(.12+.05*branch+.38*fork+tip*(.19+.23*vigor));
        }
      }
      // Seat the separate roots on the same local slope as the contact pass.
      pos.xy+=local*fade;
      // Uphill blades bend above the surface even on exaggerated relief.
      float lift=turf?.82*max(0.,dot(gradient,local-root)):0.;
      pos.z+=((rise-(grazed?.024:.047))*uRelief.y+(dot(gradient,root)+lift)*uRelief.x)*fade;
      float back=.85+.19*dot(dir,uSun.xy);
      colour=tint.rgb*mix(.41,1.29,t)*back;
      colour+=vec3(.11,.072,.022)*t*t*step(.77,fract(shape.z+blade.x));
      if(shrub){
        vec3 woody=vec3(.21,.145,.082);
        vec3 leaf=tint.rgb*vec3(.83,.88,.71)*(.88+.26*vigor+.16*blade.y);
        vec3 petals=fract(variant*2.)>.49?vec3(.67,.38,.59):vec3(.91,.67,.15);
        float bloom=step(.5,variant)*step(.82,t)*smoothstep(.07,.53,vigor);
        colour=mix(woody,mix(leaf,petals,bloom),smoothstep(.04,.51,t))*back;
      }else if(rush||sedge){
        colour=mix(vec3(.18,.145,.083),tint.rgb*mix(.69,1.39,t)*back,smoothstep(.04,.52,t));
        if(ear&&t>.8)colour=vec3(.44,.232,.119)*back*(.85+.24*blade.y);
      }else if(ear&&t>.8){
        float hue=fract(shape.z*2.37);
        vec3 husk=hue<.19?vec3(.60,.36,.51):hue<.42?vec3(.73,.41,.23):vec3(.87,.75,.43);
        if(flower) husk=hue<.24?vec3(.67,.55,.88):hue<.51?vec3(.98,.74,.15):vec3(.96,.92,.78);
        colour=mix(colour,husk*back*(blade.y==0.?1.12:.9),.84);
      }
      colour=mix(colour,vec3(.86,.87,.82),tint.a*t);
      }
`;
