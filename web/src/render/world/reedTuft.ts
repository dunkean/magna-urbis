/** A plume reuses the next blade in the full nine-blade clump. Its base
 * sits on the last straight section of the stem. Heights relative to the
 * plant's natural height, widths in metres. The second stem is shorter. */
export const REED_PANICLES = [
  { blade: 0, shoulder: 0.58, base: 0.86, crown: 0.97, tip: 1.12, width: 0.046 },
  { blade: 4, shoulder: 0.48, base: 0.71, crown: 0.79, tip: 0.91, width: 0.035 },
] as const;

/** Insert after the ordinary bank colour, before paper, night and haze.
 * The first indexed mesh is clump(9, 2), five vertices per blade. Only
 * reeds have a radius/height ratio below .35 (bankPlants.ts FLORA). */
export const REED_TUFT_GLSL = `
  if(uExtra&&uPaper.a<=0.&&uRelief.y>.5&&gl_VertexID<45&&shape.x<.35*plant.w&&metre>20.){
    float reach=distance(vec3(place,ground),uEye);
    if(reach<34.){
      float detail=(1.-smoothstep(12.,34.,reach))*smoothstep(20.,36.,metre);
      float variety=fract(shape.z*2.71+shape.w*3.13);
      float facing=dot(dir,uSun.xy);
      vec2 wind=vec2(cos(shape.z),sin(shape.z))*(.035+.13*shape.w)*plant.w;
      // Leaf fans have a dark sheath, a bright folded shoulder and a
      // curling, sometimes dry tip. Shorter outer leaves dip into the water.
      float droop=smoothstep(.38,.96,v);
      float lift=plant.w*(.58+.39*u);
      float rise=lift*(t-.39*droop*t*t);
      float halfWidth=(.018+.016*v)*(1.+.64*t);
      vec2 delta=dir*shape.x*(.10+.29*v+(.43+.56*droop)*t*t)+wind*t*t;
      delta+=across*blade.y*halfWidth;
      vec3 pigment=tint.rgb*(.37+1.06*t)*(.93+.19*facing+.17*blade.y);
      pigment=mix(pigment,vec3(.69,.51,.24),.65*t*t*smoothstep(.62,.95,v));

      // Some stands are entirely green, others have one or two flowering
      // stems. Keep their colour and lean stable when the camera moves.
      int leaf=gl_VertexID/5;
      bool firstPair=leaf==${REED_PANICLES[0].blade}||leaf==${REED_PANICLES[0].blade + 1};
      bool secondPair=leaf==${REED_PANICLES[1].blade}||leaf==${REED_PANICLES[1].blade + 1};
      if((firstPair&&variety>.22)||(secondPair&&variety>.72)){
        bool plume=(leaf&1)==1;
        vec4 levels=firstPair?vec4(${reedLevels(0)}):vec4(${reedLevels(1)});
        float plumeWidth=firstPair?${REED_PANICLES[0].width}:${REED_PANICLES[1].width};
        float axis=shape.z+(firstPair?0.:2.81);
        vec2 radial=vec2(cos(axis),sin(axis));
        vec2 foot=radial*shape.x*(firstPair?.14:.32);
        vec2 lean=wind+radial*shape.x*(firstPair?.22:.49);
        // Bring the two blades together before lifting the panicle. During
        // the lift its foot tracks the piecewise-linear stem, even in wind.
        float joinWeight=smoothstep(0.,.44,detail);
        float bloom=smoothstep(.44,1.,detail);
        float stalk=t<.25?0.:t<.75?levels.x:levels.z;
        float head=t<.25?levels.y:t<.75?levels.z:levels.w;
        float z=plume?mix(stalk,head,bloom):stalk;
        float flex=.46*min(z,levels.x)+1.32*max(0.,z-levels.x);
        vec2 orient=vec2(-radial.y,radial.x);
        float rib=.011;
        if(plume){
          rib=mix(rib,t<.25?.008:plumeWidth,bloom);
          orient+=radial*(.39*bloom);
        }
        delta=foot+lean*flex+orient*blade.y*rib;
        rise=plant.w*z;
        pigment=tint.rgb*mix(.49,1.19,t);
        if(plume){
          vec3 husk=mix(vec3(.48,.25,.16),vec3(.88,.74,.46),fract(shape.z*1.83));
          pigment=mix(pigment,husk*(.78+.45*t+.13*blade.y),bloom);
        }
        detail=joinWeight;
      }
      vec3 reed=vec3(place+delta*stand,ground+(rise-.08)*stand*uRelief.y);
      pos=mix(pos,reed,detail);
      colour=mix(colour,mix(pigment,vec3(.84,.88,.90),tint.a*t),detail);
      gl_Position=stand<=0.?vec4(2.,2.,2.,1.):uProjection*vec4(pos,1.);
    }
  }
`;

function reedLevels(index: 0 | 1): string {
  const { shoulder, base, crown, tip } = REED_PANICLES[index];
  return [shoulder, base, crown, tip].join(',');
}
