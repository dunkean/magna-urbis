// View-independent land fields, baked once per world revision by the "world" pass (world.pass.glsl) and sampled by the tile passes.
// Each texel holds raw (unfaded) noises at full detail; the tile applies the footprint fades of land.rs itself, so a tile only
// differs from Rust by the bilinear reconstruction of these smooth fields and by half-float quantisation.
// Half floats packed in integer words (packHalf2x16): RGBA32UI and RG32UI render in core WebGL2, RGBA16F needs
// EXT_color_buffer_float. Read with a manual bilinear, the weights of LINEAR + CLAMP_TO_EDGE.
//   uWorld0 (RGBA32UI) = substrate tones m1 (regional 64 km), m2 (regional2 48 km), pv (province 900 km), reach (20 km);
//                        lithology planeNoise values at 9000 / 6100 / 1900 m; unused
//   uWorld1 (RG32UI)   = environment province (180 + 690 km), environment noise3 at 2400 / 670 m (mosaic) and 900 m (mottle)
uniform highp usampler2D uWorld0;
uniform highp usampler2D uWorld1;
uniform vec4 uWorldRect; // origin x, origin y, width (m), unused

// The four texels around a world position and the weights between them. texelFetch: these are called under
// data-dependent branches, where implicit derivatives would force FXC to flatten.
struct WorldTaps {
  ivec2 a;
  ivec2 b;
  vec2 f;
};

WorldTaps worldTaps(vec2 world, ivec2 size) {
  vec2 t = (world - uWorldRect.xy) / uWorldRect.z * vec2(size) - 0.5;
  vec2 c = floor(t);
  WorldTaps taps;
  taps.f = t - c;
  taps.a = clamp(ivec2(c), ivec2(0), size - 1);
  taps.b = clamp(ivec2(c) + 1, ivec2(0), size - 1);
  return taps;
}

vec4 worldHalves(uvec2 word) {
  return vec4(unpackHalf2x16(word.x), unpackHalf2x16(word.y));
}

// Substrate tones and lithology bands (.xyz) at a world position.
void worldSite(vec2 world, out vec4 substrate, out vec4 lithology) {
  WorldTaps t = worldTaps(world, textureSize(uWorld0, 0));
  uvec4 w00 = texelFetch(uWorld0, t.a, 0), w10 = texelFetch(uWorld0, ivec2(t.b.x, t.a.y), 0);
  uvec4 w01 = texelFetch(uWorld0, ivec2(t.a.x, t.b.y), 0), w11 = texelFetch(uWorld0, t.b, 0);
  substrate = mix(mix(worldHalves(w00.xy), worldHalves(w10.xy), t.f.x), mix(worldHalves(w01.xy), worldHalves(w11.xy), t.f.x), t.f.y);
  lithology = mix(mix(worldHalves(w00.zw), worldHalves(w10.zw), t.f.x), mix(worldHalves(w01.zw), worldHalves(w11.zw), t.f.x), t.f.y);
}

// Environment province (.x) and mosaic, mosaic 670 m and mottle (.yzw) at a world position.
vec4 worldEnvironment(vec2 world) {
  WorldTaps t = worldTaps(world, textureSize(uWorld1, 0));
  vec4 w00 = worldHalves(texelFetch(uWorld1, t.a, 0).xy), w10 = worldHalves(texelFetch(uWorld1, ivec2(t.b.x, t.a.y), 0).xy);
  vec4 w01 = worldHalves(texelFetch(uWorld1, ivec2(t.a.x, t.b.y), 0).xy), w11 = worldHalves(texelFetch(uWorld1, t.b, 0).xy);
  return mix(mix(w00, w10, t.f.x), mix(w01, w11, t.f.x), t.f.y);
}
