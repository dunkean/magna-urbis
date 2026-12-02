// The packed LandEnv intermediate: two RGBA32UI words written by land-env and read by land-ground (samplers uEnv0..1).
// Unit shares as unorm8, the four unbounded fields as halves; clay and perennial snow are not read after the environment.

void envPack(LandEnv e, out uvec4 w0, out uvec4 w1) {
  Environment v = e.env;
  Landforms u = v.units;
  w0 = uvec4(pk4(vec4(v.sand, v.bare, v.mineral, v.organic)), pk4(vec4(v.rock, v.grass, v.snow, v.thinSnow)), pk4(vec4(v.tone, v.wet, u.sand, u.gravel)), pk4(vec4(u.pavement, u.pan, u.rim, u.wash)));
  w1 = uvec4(pk4(vec4(v.regionalForest, e.beach, e.tended)), packHalf2x16(vec2(v.temperature, v.moisture)), packHalf2x16(vec2(v.slope, v.mottle)), pk4(vec4(e.diagnostic, 0.0)));
}
