// Shared bake API. Mirrors rust/crates/terrain/src/material/{planes.rs, tile.rs}.
// Loop convention: ANGLE unrolls a loop whose bound is a constant, and FXC (D3D11) then compiles every copy of the
// inlined body (minutes for crown neighbourhoods). Keep loops rolled with a uniform bound: `i < uCount` (clamped on the
// CPU), or `i < 4 + uLoopZero` for a fixed count, never `i < 25` with `if (i >= uCount) break;`, which is unrolled.

// Per-draw uniforms. A world pass draws its whole texture with uBakePixel = 0 and uBakeMetres = its texel size. The padded tile starts at signed pixel uBakePixel (gutter included) on the level grid of uBakeMetres metres per pixel, anchored at the source origin.
uniform vec2 uBakeOrigin;
uniform ivec2 uBakePixel;
uniform float uBakeMetres;
// Map-wide HeightEncoding: min, span.
uniform vec2 uBakeHeight;
// Always 0 (the GL default; never set): see the loop convention.
uniform int uLoopZero;
// ForestField presence (any of forest / occupation / landDetail / beach ingested, source.rs): a world fact passes need
// without sampling any of those grids.
uniform bool uHasForestField;

bool mHasForestField() {
  return uHasForestField;
}

struct Material {
  vec3 albedo;
  float canopy;
  vec3 normal;
  float height;
  float liquid;
  float ice;
  float snow;
  float roughness;
};

// planes.rs MaterialSample::default()
Material materialDefault() {
  return Material(vec3(0.0), 0.0, vec3(0.0, 0.0, 1.0), 0.0, 0.0, 0.0, 0.0, 0.88);
}

// Rust's mix (a + (b - a) * t) rounds differently from GLSL mix; ported maths uses this one.
float rmix(float a, float b, float t) {
  return a + (b - a) * t;
}

// Row y of the tile texture is the north-first row y of the Rust planes, so gl_FragCoord needs no flip.
ivec2 bakePixel() {
  return ivec2(gl_FragCoord.xy);
}

// tile.rs Tile::world: pixel centres, gutter included.
vec2 bakeWorld() {
  return uBakeOrigin + (vec2(uBakePixel + bakePixel()) + 0.5) * uBakeMetres;
}

float bakeFootprint() {
  return uBakeMetres;
}

