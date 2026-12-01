// View-independent land fields, baked once per world revision by the "world" pass (world.pass.glsl) and sampled by the tile passes.
// Each texel holds raw (unfaded) noises at full detail; the tile applies the footprint fades of land.rs itself, so a tile only
// differs from Rust by the bilinear reconstruction of these smooth fields and by half-float quantisation.
//   uWorld0 = substrate tones: m1 (regional 64 km), m2 (regional2 48 km), pv (province 900 km), reach (20 km)
//   uWorld1 = lithology planeNoise values at 9000 / 6100 / 1900 m, environment province (180 + 690 km, both kept)
//   uWorld2 = environment noise3 at 2400 / 670 m (mosaic) and 900 m (mottle)
uniform highp sampler2D uWorld0;
uniform highp sampler2D uWorld1;
uniform highp sampler2D uWorld2;
uniform vec4 uWorldRect; // origin x, origin y, width (m), unused

vec2 worldUv(vec2 world) {
  return (world - uWorldRect.xy) / uWorldRect.z;
}

vec4 worldSubstrate(vec2 world) {
  return texture(uWorld0, worldUv(world));
}

vec4 worldLithology(vec2 world) {
  return texture(uWorld1, worldUv(world));
}

vec4 worldMosaic(vec2 world) {
  return texture(uWorld2, worldUv(world));
}
