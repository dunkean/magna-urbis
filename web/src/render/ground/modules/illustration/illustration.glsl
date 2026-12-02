// brushes/mod.rs render() and brushes/wash.rs color(): the Illustration sheet's watercolour wash under the foreground stamps.
// Everything is per pixel. The widest query is surrounding_relief's eight height taps at 3 x (map width / 65), sampled from the
// tile's height pyramid level, so no world pass or Rust precompute is needed.
uniform vec3 uIllusPaper;
uniform vec4 uIllusWash; // wash present, ink atlas, climate temperature, rainfall
uniform vec2 uIllusSeed; // u32 as two 16-bit halves

uint illusSeed() {
  return uint(uIllusSeed.x) | (uint(uIllusSeed.y) << 16);
}

// wash.rs hash (forest_hash on the z = 0 plane) and pigment_hash, as fractions of 2^32.
float illusHash(ivec2 c, uint seed, bool pigment) {
  uvec2 v = uvec2(c);
  uint h = v.x * 0x9e3779b9u ^ v.y * 0x85ebca6bu ^ seed;
  if (pigment) {
    h = (h ^ (h >> 15)) * 0x2c1b3c6du;
    return float(h ^ (h >> 13)) / 4294967296.0;
  }
  h = (h ^ (h >> 16)) * 0x7feb352du;
  h = (h ^ (h >> 15)) * 0x846ca68bu;
  return float(h ^ (h >> 16)) / 4294967296.0;
}

// wash.rs noise_with: smoothstep value noise (Rust mixes in f64; f32 here).
float illusNoise(vec2 p, uint seed, bool pigment) {
  vec2 f = floor(p), t = p - f;
  ivec2 c = ivec2(f);
  t = t * t * (3.0 - 2.0 * t);
  float top = illusHash(c, seed, pigment) * (1.0 - t.x) + illusHash(c + ivec2(1, 0), seed, pigment) * t.x;
  float bottom = illusHash(c + ivec2(0, 1), seed, pigment) * (1.0 - t.x) + illusHash(c + 1, seed, pigment) * t.x;
  return top * (1.0 - t.y) + bottom * t.y;
}

// wash.rs over(): the colour (0..255) shaded, greyed to ink on the ink atlas, laid over the paper.
vec3 illusOver(vec3 color, float shade, float alpha) {
  color *= shade;
  if (uIllusWash.y > 0.0) color = vec3(255.0 - (255.0 - dot(color, vec3(0.3, 0.59, 0.11))) * 0.55);
  vec3 c = clamp(color / 255.0, 0.0, 1.0);
  return uIllusPaper + (c - uIllusPaper) * clamp(alpha, 0.0, 1.0);
}

// Grid::brush_texel / ByteTexture::brush_texel: the nearest texel, or none outside the grid.
bool illusTexel(vec4 rect, int n, vec2 at, out ivec2 texel) {
  vec2 p = (at - rect.xy) / rect.z * float(n);
  texel = ivec2(p);
  return all(greaterThanEqual(p, vec2(0.0))) && all(lessThan(p, vec2(float(n))));
}

// Inputs::wet: sea, lake shore field or painted lake coverage.
bool illusWet(vec2 at) {
  if (mHasCoast() && mCoast(at) > 0.0) return true;
  ivec2 t;
  if (mHasLake() && illusTexel(uLakeRect, textureSize(uLake, 0).x, at, t) && texelFetch(uLake, t, 0).r > 0.0) return true;
  return uHasLakeCoverage && mLakeLand(at) > 96.0 / 255.0;
}

// Landuse::from_occupation over the occupation bytes [_, woods, class, _]: 0 open, 1 field, 2 meadow, 3 pasture, 4 orchard,
// 5 garden, 6 commons, 7 built, 8 marsh, 9 woods.
int illusLanduse(uvec4 b) {
  uint cls = b.z;
  return cls >= 7u && cls <= 9u ? 7 : cls == 1u ? 1 : cls == 3u ? 3 : cls == 4u ? 4 : cls == 5u ? 5 : b.y > 128u ? 9 : cls == 2u ? 2 : cls == 6u ? 6 : cls == 10u ? 8 : 0;
}

// wash.rs cover(): woods, mountain, dryness and snow of open ground (the wash reads neither wet nor temperature).
vec4 illusCover(float height, float slope, float relief, float tpi) {
  float t = uIllusWash.z - 0.0065 * height;
  float valley = sm(0.0, -0.12, tpi), ridge = sm(0.0, 0.12, tpi);
  float humid = uIllusWash.w / max(20.0 * t + 280.0, 120.0) * (1.0 + 0.7 * valley - 0.18 * ridge);
  float rock = 0.83909965, rockEff = rock * (0.55 + 0.45 * sm(0.3, 1.3, humid));
  float exposure = clamp(sm(rockEff * 0.5, rockEff * 1.3, slope) + 0.35 * ridge - 0.3 * valley, 0.0, 1.0);
  float hot = t + 6.0;
  float woods = (sm(0.65, 2.1, humid) * sm(5.5, 13.5, hot + 0.8 * valley) * (1.0 - sm(rock * 0.9, rock * 1.6, slope)) * (1.0 - 0.22 * ridge) + 0.14 * valley * sm(2.0, 10.0, hot) * sm(0.4, 1.2, humid)) * (1.0 - exposure);
  float rugged = sm(100.0, 850.0, relief);
  float mountain = max(sm(850.0, 2600.0, height) * (0.45 + 0.55 * rugged), sm(0.2, 0.65, slope) * rugged) * (1.0 - 0.94 * valley);
  return vec4(clamp(woods, 0.0, 1.0), clamp(mountain, 0.0, 1.0), 1.0 - sm(0.35, 1.0, humid), sm(2.5, -2.5, hot) * sm(60.0, 400.0, uIllusWash.w));
}

vec3 illusColor(vec2 at, float height, vec2 gradient, int lod, float fp) {
  // Inputs::contains is half-open on the source rectangle.
  bool inside = all(greaterThanEqual(at, uHeightRect.xy)) && all(lessThan(at, uHeightRect.xy + uHeightRect.z));
  if (uIllusWash.x <= 0.0 || !inside || height <= 0.0 || illusWet(at)) return uIllusPaper;
  ivec2 t;
  int landuse = mHasOccupation() && illusTexel(uOccupationRect, textureSize(uOccupation, 0).x, at, t) ? illusLanduse(texelFetch(uOccupation, t, 0)) : 0;
  if (landuse == 7) return uIllusPaper;
  if (mHasOccupation() && mHasLandDetail() && illusTexel(uLandDetailRect, textureSize(uLandDetail, 0).x, at, t)) {
    uvec4 d = texelFetch(uLandDetail, t, 0);
    if (d.w > 0u) {
      // wash.rs holding(): crop tone, ploughed furrows across the strip, a slow pigment band and the darker strip edge.
      int crop = min(int(d.x) * 60 / 2295, 6);
      vec3 tone = crop == 0 ? vec3(176, 190, 112) : crop == 1 ? vec3(198, 200, 112) : crop == 2 ? vec3(224, 204, 120) : crop == 3 ? vec3(230, 190, 104) : crop == 4 ? vec3(210, 168, 92) : crop == 5 ? vec3(196, 178, 120) : vec3(150, 116, 78);
      vec3 base = landuse == 4 ? vec3(158, 172, 96) : landuse == 5 ? vec3(150, 163, 92) : tone;
      float angle = atan(float(d.z) / 127.5 - 1.0, float(d.y) / 127.5 - 1.0) * 0.5;
      float s = sin(angle), c = cos(angle);
      float across = -at.x * s + at.y * c;
      float furrow = landuse == 4 ? 1.0 : 0.5 + 0.5 * sin(across * 3.14159265 / 7.0) * (1.0 - sm(3.0, 14.0, fp));
      float band = illusNoise(vec2(across / 22.0, (at.x * c + at.y * s) / 140.0), 523u, true);
      return illusOver(base, (0.94 + 0.06 * furrow) * (0.93 + 0.12 * band) * (0.82 + 0.18 * float(min(d.w, 40u)) / 40.0), 0.93);
    }
  }
  vec2 uv = at * 90.0 / uHeightRect.z;
  float brush = 0.6 * illusNoise(vec2(uv.x * 1.7 + uv.y * 0.4, uv.y * 4.5), 17u, true) + 0.4 * illusNoise(uv * 0.35, 91u, true);
  float shade = 0.9 + 0.2 * brush;
  if (landuse != 0) {
    vec3 color = landuse == 1 ? vec3(214, 190, 112) : landuse == 5 ? vec3(150, 163, 92) : landuse == 4 ? vec3(158, 172, 96) : landuse == 2 ? vec3(156, 178, 98) : landuse == 3 ? vec3(168, 182, 108) : landuse == 6 ? vec3(164, 154, 104) : landuse == 8 ? vec3(116, 146, 116) : vec3(86, 112, 62);
    float alpha = landuse == 1 || landuse == 4 || landuse == 5 ? 0.75 : landuse == 2 ? 0.6 : landuse == 3 || landuse == 6 ? 0.55 : 0.62;
    // Field, garden and orchard wash flat (cultivated, not pasture); the others take the brush shade and alpha.
    bool tended = landuse == 1 || landuse == 4 || landuse == 5;
    return illusOver(color, tended ? 1.0 : shade, tended ? alpha : alpha * (0.75 + 0.35 * brush));
  }
  float pitch = uHeightRect.z / 65.0, slope = length(gradient);
  // surrounding_relief: eight taps at three pitches on the tile's pyramid level, east first and counter-clockwise.
  float low = height, high = height, sum = 0.0;
  for (int k = 0; k < 8 + uLoopZero; k++) {
    float diagonal = 0.70710678;
    vec2 dir = k == 0 ? vec2(1.0, 0.0) : k == 1 ? vec2(diagonal) : k == 2 ? vec2(0.0, 1.0) : k == 3 ? vec2(-diagonal, diagonal) : k == 4 ? vec2(-1.0, 0.0) : k == 5 ? vec2(-diagonal) : k == 6 ? vec2(0.0, -1.0) : vec2(diagonal, -diagonal);
    float h = mHeightSurface(at + dir * pitch * 3.0, lod).x;
    low = min(low, h);
    high = max(high, h);
    sum += h;
  }
  vec4 cover = illusCover(height, slope, high - low, (height - sum / 8.0) / (pitch * 3.0));
  float woods = cover.x;
  if (mHasForest()) {
    // ForestField::brush_cover: the nearest stand texel of the point clamped into the stand grid.
    vec2 p = clamp(at, uForestRect.xy, uForestRect.xy + uForestRect.z - byteCell(uForest, uForestRect) * 0.5);
    woods = illusTexel(uForestRect, textureSize(uForest, 0).x, p, t) ? float(texelFetch(uForest, t, 0).r) / 255.0 : 0.0;
  }
  float glade = sm(0.28, 0.55, illusNoise(at / (pitch * 11.0), illusSeed() ^ 1409u, false));
  if (woods * glade > 0.4) return illusOver(vec3(86, 112, 62), shade, 0.62 * min((woods * glade - 0.4) * 2.5, 1.0) * (0.7 + 0.4 * brush));
  float heath = illusNoise(uv * 0.8, 313u, true) > 0.62 ? 1.0 : 0.0;
  float dry = sm(0.45, 0.9, cover.z), snow = sm(0.3, 0.7, cover.w);
  float rock = max(sm(0.25, 0.6, cover.y), sm(0.4, 0.8, slope));
  vec3 open = vec3(156.0 + 40.0 * dry + 8.0 * heath, 176.0 + 6.0 * dry - 22.0 * heath, 100.0 + 28.0 * dry + 16.0 * heath);
  vec3 color = open + (vec3(166, 160, 142) - open) * rock;
  color += (vec3(236, 236, 234) - color) * snow;
  return illusOver(color, shade, (0.42 + 0.26 * brush) * (1.0 - 0.35 * rock));
}
