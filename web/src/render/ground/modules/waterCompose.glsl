// Final water stage (pass water-compose): sea colour mixing, estuaries, surf, fresh-water optics and the level water surface.

// Water::fresh_tone: seasonal suspended sediment and the world-scale reach palette.
vec3 waterTone(vec3 water, float share, vec2 world, float fp, uint seed) {
  float weight = uWaterFresh.a;
  if (share <= 0.0 || weight <= 0.0) return water;
  float blend = sm(-0.55, 1.25, pattern(world, 2600.0, fp, seed + 903u) + 0.22 * pattern(world, 420.0, fp, seed + 904u));
  vec3 tone = mix(uWaterFresh.rgb, uWaterReach, blend) * (0.83 + 0.85 * dot(water, vec3(0.213, 0.715, 0.072)));
  return mix(water, tone, share * min(weight + 0.12, 0.88));
}

vec3 waterSediment(vec3 water, float shallow, float cover, vec2 world, float fp, uint seed) {
  float sediment = sm(-0.075, 0.23, water.r - water.b);
  vec3 bed = mix(vec3(0.47, 0.49, 0.33), vec3(0.63, 0.46, 0.28), sediment) + clamp(pattern(world, 2.8, fp, seed + 908u), -1.2, 1.2) * vec3(0.075, 0.067, 0.05);
  return mix(water, bed, shallow * mix(sqrt(shallow), 0.88, sediment) * (0.6 - 0.18 * sediment) * cover);
}

// Water::lake_surface: wind lanes on open water.
vec3 waterLakeSurface(vec3 color, float distance, float cover, vec2 world, float fp, uint seed) {
  float open = sm(150.0, 600.0, distance);
  if (open <= 0.0) return color;
  float n = pattern(vec2(dot(world, vec2(0.8, 0.6)), 3.0 * dot(world, vec2(-0.6, 0.8))), 1800.0, 3.0 * fp, seed + 781u);
  vec3 drift = color * (1.0 + 0.05 * n * open);
  return mix(color, mix(drift, drift * vec3(1.03, 1.06, 1.07) + 0.01, 0.6 * sm(0.25, 0.75, n) * open), cover);
}

// mod.rs apply_surface: level water and ice over the ground (sea 0, lake 1, river 2).
void waterSurface(inout Material m, float height, int kind, float liquid, float ice, float foam, vec2 slope) {
  float coverage = min(liquid + ice, 1.0);
  if (coverage <= 0.0) return;
  m.normal = normalize(m.normal * (1.0 - coverage) + normalize(vec3(-slope, 1.0)) * liquid + vec3(0.0, 0.0, ice));
  m.roughness = m.roughness * (1.0 - coverage) + mix(kind == 0 ? 0.24 : kind == 1 ? 0.17 : 0.22, 0.78, clamp(foam, 0.0, 1.0)) * liquid + 0.54 * ice;
  m.snow *= 1.0 - coverage;
  m.liquid = liquid;
  m.ice = ice;
  // Sea-level and fresh-water surfaces are level at the sample; an overhanging crown keeps its canopy elevation.
  m.height = mix(m.height, kind == 0 ? 0.0 : height, coverage);
}

// mod.rs apply_with_freshwater_pigment after the fresh ice: the sea branch and Water::physical_fresh share one straight path, so each
// helper (optics, tone, sediment, surf, apply_surface) is inlined once; FXC compile time grows with every inlined copy.
// surf: water-surf's swell, foam and wave slope; estuaryShare: its estuary share (both zero off the sea).
Material waterCompose(LandSite site, Material base, WaterFresh w, vec4 sheet, vec4 iced, vec4 surf, float estuaryShare) {
  uint seed = waterSeed();
  vec2 world = site.world;
  float fp = site.footprint;
  Fresh f = w.f;
  float freeze = 0.0;
  Material m = base;
  m.albedo = w.inland;
  if (f.ice.freeze > 0.001) {
    freeze = f.wet * sheet.a;
    m.albedo = mix(m.albedo, sheet.rgb, freeze);
    f.wet *= 1.0 - sheet.a;
  }
  float sea = waterSeaCover(site), depth = max(-site.height, 0.0);
  bool isSea = sea > 0.0;
  int kind = isSea ? 0 : w.interior ? 1 : 2;
  float cover = f.wet, estuary = 0.0, liquid = f.wet, ice = freeze, foam = f.foam;
  vec2 slope = vec2(0.0);
  if (isSea) {
    cover = (sea + (1.0 - sea) * f.wet) * waterCrown(site);
    if (cover <= 0.0) return base;
    m = base;
    estuary = estuaryShare;
    liquid = (1.0 - iced.a) * cover;
    ice = cover * iced.a;
  }
  if (cover > 0.0) {
    // Sea: the iced sea colour, with river optics mixed in at estuaries. Fresh: its own optics, with river optics at lake inlets.
    float share = isSea ? (estuary > 0.002 ? estuary * (1.0 - iced.a) : 0.0) : (f.inlet > 0.002 ? f.inlet : 0.0);
    vec3 pigment = iced.rgb;
    for (int j = isSea ? 1 : 0; j < 2 + uLoopZero; j++) {
      // An authored look replaces the optics (B: authored_pigment for the estuary river and the fresh water).
      vec3 optics = waterLookOn() ? (isSea ? waterLookEstuary() : waterLookFreshPigment()) : waterOptical(j == 0 ? kind : 2, j == 0 ? f.depth : 8.0, cover, site);
      pigment = j == 0 ? optics : share > 0.0 ? mix(pigment, optics, share) : pigment;
    }
    vec3 color = mix(m.albedo, pigment, cover);
    // The authored looks (B) skip the physical lake surface, tone, sediment and stream response; the sea keeps its surf.
    bool authored = waterLookOn();
    if (!isSea && w.interior && !authored) color = waterLakeSurface(color, w.lakeDistance, cover, world, fp, seed);
    if (!authored) color = waterTone(color, isSea ? estuary * liquid : cover, world, fp, seed);
    if (isSea) {
      // Coast::apply on this colour: the swell scales with its darkness, then the breaking foam.
      float dark = (1.0 - sm(0.42, 0.68, dot(color.rg, vec2(0.3, 0.55)) + 0.15 * color.b)) * mix(0.2, 1.0, sm(-0.02, 0.1, color.b - color.r));
      color = mix(color + surf.x * dark * vec3(0.85, 0.95, 1.0), vec3(0.84, 0.88, 0.87), min(0.7 * surf.y, 0.7) * liquid);
      foam = surf.y;
      slope = surf.zw;
    } else if (!authored) {
      float stream = kind == 2 ? cover : cover * f.inlet;
      // Lake sediment, then the running stream (sheen, its own sediment, foam): one sediment call site.
      for (int j = 0; j < 2 + uLoopZero; j++) {
        if (j == 0 ? !(kind == 1 && f.transmission > 0.002) : stream <= 0.0) continue;
        float shallow = f.transmission, amount = cover;
        if (j == 1) {
          float sheen = pattern(vec2(0.28 * dot(world, vec2(0.89, 0.46)), dot(world, vec2(-0.46, 0.89))), 18.0, fp, seed + 907u);
          color = mix(color, vec3(0.51, 0.62, 0.65), stream * (0.035 + 0.085 * sm(0.05, 1.45, sheen)));
          shallow = clamp((f.light + 0.105) / 0.26, 0.0, 1.0);
          color *= 1.0 - 0.12 * stream * (1.0 - shallow);
          amount = stream;
        }
        color = waterSediment(color, shallow, amount, world, fp, seed);
        if (j == 1) color += vec3(0.74, 0.91, 1.0) * 0.15 * f.foam * stream;
      }
      // Recover the dark running ribbon where the texel mixes clear water, wet banks and the land light response.
      color *= 1.0 - vec3(0.11, 0.08, 0.105) * f.fitRiver * stream;
    }
    m.albedo = color;
  }
  waterSurface(m, site.height, kind, liquid, ice, foam, slope);
  return m;
}
