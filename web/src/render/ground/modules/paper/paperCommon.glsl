// Paper family shared helpers (rust/crates/terrain/src/material/{paper.rs, symbols.rs, sampling.rs}). fhash and sm come from noise.

// Sheet colour and seed of the recipe.
uniform vec3 uPaperColor;
uniform uint uPaperSeed;
// 0 no wood symbols, 1 plain marks, 2 scalloped marks (WoodDrawing::Scalloped). 0 without an occupation raster: Rust's
// ForestField::occupation then answers its default (woods -1000) and the symbols never paint.
uniform int uPaperSymbols;
// Plain wood marks keep a legible size at every zoom (paperMarks' density LOD) and stop only from this footprint on;
// scalloped marks keep symbols.rs' true size and vanish from PAPER_SCALLOP_FOOTPRINT on. The mark passes skip there.
const float PAPER_MARK_FOOTPRINT = 128.0;
const float PAPER_SCALLOP_FOOTPRINT = 4.0;

// sampling.rs mix_color (a + (b - a) * t per channel; GLSL mix may round differently).
vec3 paperMix(vec3 a, vec3 b, float t) {
  return a + (b - a) * t;
}

// sampling.rs unit
vec3 paperUnit(vec3 v) {
  return v * (1.0 / sqrt(v.x * v.x + v.y * v.y + v.z * v.z));
}

// symbols.rs texture: value noise on forest_hash with a smoothstep fade.
float paperTexture(vec2 world, float scale, uint seed) {
  vec2 p = world / scale;
  vec2 b = floor(p);
  ivec2 c = ivec2(b);
  vec2 u = vec2(sm(0.0, 1.0, p.x - b.x), sm(0.0, 1.0, p.y - b.y));
  float h00 = float(fhash(ivec3(c, 0), seed) >> 8) / 16777216.0;
  float h10 = float(fhash(ivec3(c + ivec2(1, 0), 0), seed) >> 8) / 16777216.0;
  float h01 = float(fhash(ivec3(c + ivec2(0, 1), 0), seed) >> 8) / 16777216.0;
  float h11 = float(fhash(ivec3(c + ivec2(1, 1), 0), seed) >> 8) / 16777216.0;
  return rmix(rmix(h00, h10, u.x), rmix(h01, h11, u.x), u.y);
}
