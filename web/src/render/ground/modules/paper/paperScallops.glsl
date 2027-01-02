// Engraved scalloped wood marks. The original Rust
// code mixes f64 hashes into the marks; the integer parts are reproduced exactly with uint arithmetic, the rest in f32.

// ((brush_hash(seed, 0, 0, 101) as u64 * 0x7fff_ffff) >> 32) as u32, computed on the CPU.
uniform uint uPaperScallopSalt;
uniform ivec2 uPaperScallopShapes; // broadleaf, needle
// species_noise lattice hashes (f64 sin, so precomputed): one texture per octave (frequency 1 and 3.1 per 420 m) and
// their integer lattice origins (xy for the first, zw for the second).
uniform highp sampler2D uPaperSpecies1;
uniform highp sampler2D uPaperSpecies3;
uniform ivec4 uPaperSpeciesOrigin;

// Lattice hash as the raw u32 (the value is h / 2^32, so comparisons can stay on the integers).
uint paperFieldHash(ivec2 c, uint salt) {
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + salt * 2246822519u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return h ^ (h >> 16);
}

float paperUnitHash(uint h) {
  return float(h) / 4294967296.0;
}

// h * m as (high, low) words for m < 2^16 (GLSL ES 3.00 has no umulExtended): floors of h / 2^32 * m stay exact.
uvec2 paperWide(uint h, uint m) {
  uint low = (h & 0xffffu) * m;
  uint high = (h >> 16) * m;
  uint lo = (high << 16) + low;
  return uvec2((high >> 16) + (lo < low ? 1u : 0u), lo);
}

// The f64 candidate point of a cell: (cell + field_hash) * SPACING.
vec2 paperScallopPoint(ivec2 c) {
  return vec2(c) * PAPER_SPACING + vec2(float(paperFieldHash(c, uPaperScallopSalt)), float(paperFieldHash(c, uPaperScallopSalt + 7u))) * (PAPER_SPACING / 4294967296.0);
}

// floor(point * 1000 + 0.5) as i64 as u32 for one axis of a candidate point, exactly: 6000 * cell + round(6000 * h / 2^32).
uint paperMillimetres(int cell, uint h) {
  uvec2 w = paperWide(h, 6000u);
  return uint(cell) * 6000u + w.x + (w.y >= 0x80000000u ? 1u : 0u);
}

// Brush hash on integer millimetres.
uint paperBrushHash(uint seed, uint x, uint y, uint salt) {
  uint h = (seed ^ x) * 0x85ebca6bu;
  h = (h ^ y ^ salt) * 0xc2b2ae35u;
  return h ^ (h >> 16);
}

// One species_noise octave: bilinear smoothstep interpolation of the precomputed lattice hashes.
float paperSpeciesOctave(highp sampler2D lattice, ivec2 origin, vec2 p) {
  vec2 b = floor(p);
  vec2 t = p - b;
  vec2 u = t * t * (3.0 - 2.0 * t);
  ivec2 i = clamp(ivec2(b) - origin, ivec2(0), textureSize(lattice, 0) - 2);
  float top = texelFetch(lattice, i, 0).r * (1.0 - u.x) + texelFetch(lattice, i + ivec2(1, 0), 0).r * u.x;
  float bottom = texelFetch(lattice, i + ivec2(0, 1), 0).r * (1.0 - u.x) + texelFetch(lattice, i + 1, 0).r * u.x;
  return top * (1.0 - u.y) + bottom * u.y;
}

float paperSpeciesNoise(vec2 point) {
  return 0.65 * paperSpeciesOctave(uPaperSpecies1, uPaperSpeciesOrigin.xy, point / 420.0) + 0.35 * paperSpeciesOctave(uPaperSpecies3, uPaperSpeciesOrigin.zw, point * 3.1 / 420.0);
}

// Size class of a cell (also the cheap reach bound of the search).
float paperScallopScale(ivec2 c) {
  float size = paperUnitHash(paperFieldHash(c, uPaperScallopSalt + 23u));
  return size > 0.94 ? 1.35 + (size - 0.94) * 4.0 : 0.72 + 0.55 * size * size;
}

PaperMark paperScallopMark(ivec2 c) {
  uint salt = uPaperScallopSalt;
  vec2 point = paperScallopPoint(c);
  Occupation o = occAt(point);
  float scale = paperScallopScale(c);
  uint pickHash = paperFieldHash(c, salt + 29u);
  float pick = paperUnitHash(pickHash);
  float depth = sm(0.0, 7.5 * max(o.cell, 0.01), o.woods);
  // render/vegetation/placement.ts: classes and the way width rule on the scallop's broadleaf crown radius.
  if (o.woods < 6.1 * scale || !placementPaperGate(o, 6.1 * scale) || pick >= uPaperDensity * (0.65 + 0.35 * depth)) return paperNoMark();
  if (!paperMarkRooted(paperUnitHash(paperFieldHash(c, salt + PAPER_ROCK_DRAW)), point)) return paperNoMark();
  // A higher-priority neighbour closer than 4.5 m suppresses this candidate.
  uint priority = paperFieldHash(c, salt + 17u);
  for (int i = 0; i < 9 + uLoopZero; i++) {
    ivec2 n = c + ivec2(i % 3 - 1, i / 3 - 1);
    if (paperFieldHash(n, salt + 17u) >= priority) continue;
    vec2 d = point - paperScallopPoint(n);
    if (d.x * d.x + d.y * d.y < 20.25) return paperNoMark();
  }
  bool needle = false;
  if (uPaperTrees.x > 0.0) {
    // (pick * 53.3).fract() with pick = h / 2^32: ((h * 533) mod (10 * 2^32)) / (10 * 2^32).
    uvec2 w = paperWide(pickHash, 533u);
    float fraction = (float(w.x % 10u) + float(w.y) / 4294967296.0) / 10.0;
    needle = fraction < clamp(uPaperTrees.x + (paperSpeciesNoise(point) - 0.5) * 1.3, 0.0, 1.0);
  }
  int variant = int(paperWide(pickHash, 24u).x);
  uint brush = paperBrushHash(uPaperSeed, paperMillimetres(c.x, paperFieldHash(c, salt)), paperMillimetres(c.y, paperFieldHash(c, salt + 7u)), 83u);
  uint tone = paperWide(brush, 12u).x;
  vec3 fill = paperMix(uPaperFill, uPaperInk, needle ? 0.22 + float(tone % 4u) * 0.04875 : 0.06 + float(tone % 4u) * 0.075);
  float radius = scale * (needle ? 4.7 * (0.92 + 0.16 * paperUnitHash(paperFieldHash(ivec2(variant, 307), 1u))) : 6.1);
  return PaperMark(true, point, radius, needle ? PAPER_NEEDLE : PAPER_BROADLEAF, fill, float(pickHash & 255u) / 256.0);
}

vec3 paperScallopPaint(PaperMark m, vec3 color, vec2 world, float fp, float visible) {
  return paperCrown(color, 2, m.kind == PAPER_NEEDLE ? uPaperScallopShapes.y : uPaperScallopShapes.x, int(m.variant * 256.0 + 0.5), (world - m.centre) / m.radius, m.fill, uPaperScallops_snow, m.radius, fp, visible);
}

// The cache's (centre y, centre x) order; the cell index keeps equal keys totally ordered.
bool paperBefore(vec3 a, vec3 b) {
  return a.x < b.x || (a.x == b.x && (a.y < b.y || (a.y == b.y && a.z < b.z)));
}

// WoodSymbols::paint, scalloped drawing: the 7 x 7 cells around this pixel's cell, painted in the cache's order (centre y,
// then x). Candidates beyond the paint reach are left out first (they could not paint); the rest are visited by
// repeated minimum selection, so the heavy mark body is inlined once and no array is sorted.
vec3 paperScallops(vec3 color, vec2 world, float fp, float visible) {
  ivec2 cell = ivec2(floor(world / PAPER_SPACING));
  uvec2 near = uvec2(0u);
  for (int i = 0; i < 49 + uLoopZero; i++) {
    ivec2 c = cell + ivec2(i % 7 - 3, i / 7 - 3);
    vec2 d = abs(world - paperScallopPoint(c));
    // Largest radius of this candidate (needle radii stay below 6.1 * scale) and paint_scalloped's reach test.
    float r = paperScallopScale(c) * 6.1;
    if (max(d.x, d.y) >= 1.32 * r + max(0.5 * fp, 0.02 * r) + 0.01) continue;
    if (i < 32) near.x |= 1u << uint(i);
    else near.y |= 1u << uint(i - 32);
  }
  // Each round paints the first remaining candidate and drops it from the set.
  for (int visit = 0; visit < 49 + uLoopZero; visit++) {
    if (near == uvec2(0u)) break;
    vec3 best = vec3(1e30);
    int first = 0;
    for (int i = 0; i < 49 + uLoopZero; i++) {
      uvec2 bit = i < 32 ? uvec2(1u << uint(i), 0u) : uvec2(0u, 1u << uint(i - 32));
      if ((near & bit) == uvec2(0u)) continue;
      vec2 p = paperScallopPoint(cell + ivec2(i % 7 - 3, i / 7 - 3));
      vec3 key = vec3(p.y, p.x, float(i));
      if (paperBefore(key, best)) {
        best = key;
        first = i;
      }
    }
    near &= ~(first < 32 ? uvec2(1u << uint(first), 0u) : uvec2(0u, 1u << uint(first - 32)));
    PaperMark m = paperScallopMark(cell + ivec2(first % 7 - 3, first / 7 - 3));
    if (m.alive) color = paperScallopPaint(m, color, world, fp, visible);
  }
  return color;
}
