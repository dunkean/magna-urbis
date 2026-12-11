// The tail of cavern.rs render(): water::apply with WaterLook::Cave over the fresh state of C's water passes, then the
// paper ramp, the rock mix and the vault height.

// water/math.rs rgb: a (1 - t) + b t, the water code's own mix.
vec3 cavernWaterMix(vec3 a, vec3 b, float t) {
  return a * (1.0 - t) + b * t;
}

// water/cave.rs pigment: dark mineral water with ripples and a pale rim.
vec3 cavernWaterPigment(vec2 world, float fp, float depth, float coverage) {
  vec3 color = cavernWaterMix(vec3(0.04, 0.11, 0.12), vec3(0.016, 0.055, 0.065), sm(0.0, 4.0, depth));
  float ripples = 1.0 + 0.3 * cavernFbm(vec2(world.x + 77.0, world.y + 301.0), 40.0, fp) + 0.25 * cavernFbm(vec2(world.x + 13.0, 2.3 * world.y + 5.0), 9.0, fp);
  float rim = 1.0 - sm(0.0, 0.9, coverage) * sm(0.0, 3.0, depth);
  return color * ripples + vec3(0.04, 0.17, 0.18) * rim;
}

// water/mod.rs apply_surface without waves (the cave has none): level water and ice over the floor (sea 0, lake 1, river 2).
void cavernSurface(inout Material m, float height, int kind, float liquid, float ice, float foam) {
  float coverage = min(liquid + ice, 1.0);
  if (coverage <= 0.0) return;
  float rough = (kind == 0 ? 0.24 : kind == 1 ? 0.17 : 0.22) * (1.0 - clamp(foam, 0.0, 1.0)) + 0.78 * clamp(foam, 0.0, 1.0);
  m.normal = cavernUnit(m.normal * (1.0 - coverage) + vec3(0.0, 0.0, 1.0) * liquid + vec3(0.0, 0.0, ice));
  m.roughness = m.roughness * (1.0 - coverage) + rough * liquid + 0.54 * ice;
  m.snow *= 1.0 - coverage;
  m.liquid = liquid;
  m.ice = ice;
  m.height = m.height * (1.0 - coverage) + (kind == 0 ? 0.0 : height) * coverage;
}

// mod.rs apply_with_freshwater_pigment for the Cave look after the fresh ice. The cave pigment replaces both the sea colour
// (no sea ice, estuary mix, tone or surf under a cave) and the fresh pigment; one pigment call site serves both.
Material cavernWater(LandSite site, Material base, WaterFresh w, vec4 sheet) {
  if (!w.touched) return base;
  Fresh f = w.f;
  Material m = base;
  m.albedo = w.inland;
  float freeze = 0.0;
  if (f.ice.freeze > 0.001) {
    freeze = f.wet * sheet.a;
    m.albedo = cavernWaterMix(m.albedo, sheet.rgb, freeze);
    f.wet *= 1.0 - sheet.a;
  }
  float sea = waterSeaCover(site);
  bool isSea = sea > 0.0;
  float cover = isSea ? (sea + (1.0 - sea) * f.wet) * waterCrown(site) : f.wet;
  if (isSea) {
    if (cover <= 0.0) return base;
    m = base;
  }
  if (cover > 0.0) {
    vec3 pigment = cavernWaterPigment(site.world, site.footprint, isSea ? max(-site.height, 0.0) : f.depth, cover);
    m.albedo = cavernWaterMix(m.albedo, pigment, cover);
  }
  cavernSurface(m, w.interior ? w.lakeLevel : site.height, isSea ? 0 : w.interior ? 1 : 2, cover, isSea ? 0.0 : freeze, isSea ? 0.0 : f.foam);
  return m;
}

// render()'s paper: the paper-wash appearance maps the luma onto a sepia ramp.
vec3 cavernPaper(vec3 color) {
  float luma = clamp((color.r * 0.3 + color.g * 0.55 + color.b * 0.15) * 2.6, 0.0, 1.0);
  return cavernMix(vec3(0.17, 0.13, 0.10), vec3(0.66, 0.58, 0.44), luma);
}
