// The Underdark's land-use classes on the cave floor (style/landClasses.ts UNDERDARK_LAND_CLASSES, ui/landDetail.ts
// landClassRaster): fungal groves by cutting stage, lichen grazing round the cave farms, fishponds along the lakes. Each
// repaints the lit floor of cavernGround and sets the fungus caps cavernCaps grows on it; the class fades in from its
// boundary over a few metres.

uniform vec3 uCavernClass; // class raster ids (low five bits): fungal grove, lichen grazing, cave fishpond

struct CavernStand {
  vec3 color; // lit floor colour
  float grove; // grove share (cavernGround)
  float density; // cap density
  vec2 spacing; // the two cap lattices (m)
  float stand; // grove floor of the land-use stand
};

// The floor and its caps at `world`: g the lit floor and grove share, `clear` Occupation::cave_clearance.
CavernStand cavernStand(vec2 world, float fp, vec4 g, float clear) {
  CavernStand s = CavernStand(g.rgb, g.a, uCavernFungi * clear, vec2(31.0, 19.0), 0.0);
  float inside;
  int raw = mLandClass(world, inside);
  float lc = float(raw & 31), stage = float(raw >> 5);
  if (lc == 0.0 || inside <= 0.0) return s;
  float soft = sm(0.0, max(fp, 3.0), inside);
  // The floor's light (directional light, occlusion) carried onto the class albedo.
  float light = clamp(dot(g.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.24, 0.3, 1.6);
  vec3 c = g.rgb;
  if (lc == uCavernClass.x) {
    // Fungal grove: dark spore litter under close caps; regrowth lighter, smaller and sparser; a cut stand pale chips and
    // a few young shoots.
    float litter = cavernFbm(world + vec2(37.0, 911.0), 24.0, fp);
    vec3 duff = (stage == 2.0 ? vec3(0.3, 0.25, 0.19) : vec3(0.14, 0.1, 0.13)) * (1.0 + 0.5 * litter) * light;
    s.color = cavernMix(c, duff, (stage == 1.0 ? 0.4 : 0.7) * soft);
    s.grove = mix(g.a, 1.0, soft);
    s.density = mix(s.density, (stage == 0.0 ? 5.0 : stage == 1.0 ? 2.5 : 0.8) * clear, soft);
    s.spacing = stage == 0.0 ? vec2(14.0, 9.0) : vec2(9.0, 6.0);
    s.stand = soft;
  } else if (lc == uCavernClass.y) {
    // Lichen grazing: a mottled pale-ochre and grey-green carpet, grazed down to the floor in patches, a few faint tracks
    // and rare luminous specks.
    float mottle = cavernFbm(world + vec2(-71.0, 403.0), 18.0, fp);
    vec3 lichen = cavernMix(vec3(0.38, 0.35, 0.23), vec3(0.27, 0.33, 0.25), sm(-0.15, 0.15, mottle)) * (1.0 + 0.5 * cavernFbm(world * 2.3, 3.0, fp)) * light;
    lichen = cavernMix(lichen, c, 0.65 * sm(0.05, 0.2, cavernFbm(world + vec2(613.0, -29.0), 70.0, fp)));
    float track = (1.0 - sm(0.0, 0.005 + 0.003 * fp, abs(cavernNoise(world / 150.0 + vec2(5.3, 1.7)) - 0.5))) * sm(0.62, 0.7, cavernNoise(world / 400.0 + vec2(-3.1, 8.9)));
    lichen = cavernMix(lichen, vec3(0.32, 0.29, 0.25) * light, 0.35 * track);
    // Round specks, one chance per 1.5 m cell (a step on the raw hash drew whole square cells).
    vec2 sc = floor(world / 1.5), sf = world / 1.5 - sc - 0.5;
    lichen += vec3(0.1, 0.3, 0.26) * step(0.985, cavernHash(sc + 41.0)) * (1.0 - sm(0.1, 0.1 + max(0.05, fp / 1.5), length(sf))) * (1.0 - sm(0.8, 2.0, fp));
    s.color = cavernMix(c, lichen, 0.9 * soft);
    s.density *= 1.0 - soft;
  } else if (lc == uCavernClass.z) {
    // Fishponds: dark still water in level basins, a faint luminous rim inside the earth dikes between them and along the
    // class boundary; their mean tone once the basins are under a few pixels.
    vec2 q = mat2(0.94, 0.34, -0.34, 0.94) * world;
    vec2 e = vec2(12.0, 9.0) - abs(q - vec2(24.0, 18.0) * floor(q / vec2(24.0, 18.0) + 0.5));
    float bank = min(min(e.x, e.y), inside);
    float dike = 1.0 - sm(1.0, 1.0 + max(fp, 0.3), bank);
    float rim = (1.0 - sm(0.2, 0.9 + fp, abs(bank - 1.7))) * (1.0 - dike);
    vec3 water = vec3(0.025, 0.05, 0.06) * (1.0 + 0.4 * cavernFbm(world, 30.0, fp));
    vec3 pond = cavernMix(cavernMix(water, vec3(0.15, 0.42, 0.4), 0.45 * rim), vec3(0.25, 0.22, 0.18) * light, dike);
    s.color = cavernMix(c, cavernMix(pond, vec3(0.07, 0.09, 0.09), sm(4.0, 12.0, fp)), soft);
    s.density *= 1.0 - soft;
  }
  return s;
}
