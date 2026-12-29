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

/** Body of the dry-grass branch in WORLD_BANK_VS. Variant and phase are
 * stable per plant. The field flag leaves the patch and row sampling intact. */
export const MEADOW_TUFT_GLSL = `
      float t=blade.z, a=shape.z+blade.w;
      vec2 dir=vec2(cos(a),sin(a));
      bool crop=shape.y>3.125;
      bool centre=blade.x==0.;
      bool broad=!crop&&variant>.81;
      bool ear=centre&&!crop&&variant<.055&&plant.w>.18&&tint.a<.2;
      float vigor=fract(blade.x*4.31+variant);
      float spread=fract(blade.x*3.17+variant);
      float h=plant.w*(centre?1.:.57+.53*vigor);
      float bend=.50+.63*variant;
      float width=(.009+.009*variant)*(1.-.78*t);
      if(broad){
        // A low rosette, broad at the shoulder and turning down at the tip.
        width=.011+.022*t;
        h*=1.-.45*t*t;
      }else if(crop){
        // Young leaves flank a tighter, upright shoot in the planted rows.
        bend=.29+.21*variant;
        width=.010+.007*vigor;
        h*=centre?1.:.85;
      }
      if(centre){
        bend*=.23;
        spread*=.15;
        if(ear){
          h*=1.34+.20*fract(shape.z);
          width=t>.8?.016:.0038;
        }
      }
      float rib=centre&&blade.y==0.&&t<1.?width*.8:0.;
      vec2 root=dir*(shape.x*.55*spread);
      vec2 local=root+dir*(shape.x*bend*t*t+rib);
      local+=vec2(-dir.y,dir.x)*blade.y*width+vec2(.056,-.021)*t*t*(crop?.42:1.);
      // Seat the separate roots on the same local slope as the contact pass.
      vec2 gradient=(mod(floor(shape.w/vec2(1.,256.)),256.)-128.)/64.;
      pos.xy+=local*fade;
      pos.z+=((h*t-.047)*uRelief.y+dot(gradient,root)*uRelief.x)*fade;
      float back=.85+.19*dot(dir,uSun.xy);
      colour=tint.rgb*mix(.41,1.29,t)*back;
      colour+=vec3(.11,.072,.022)*t*t*step(.77,fract(shape.z+blade.x));
      if(ear&&t>.8){
        float hue=fract(shape.z*2.37);
        vec3 husk=hue<.19?vec3(.60,.36,.51):hue<.42?vec3(.73,.41,.23):vec3(.87,.75,.43);
        colour=mix(colour,husk*back*(blade.y==0.?1.12:.9),.84);
      }
      colour=mix(colour,vec3(.86,.87,.82),tint.a*t);
`;
