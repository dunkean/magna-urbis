// symbols.rs plain wood marks (WoodSymbols::mark, Mark::paint) and forest.rs stand_mosaic.

const float PAPER_MAX_TREE_REACH = 9.6;

// forest.rs PATCH_CDF as a uniform array: indexing it at run time then reads a constant buffer, not a D3D indexable temporary.
uniform float uPaperPatchCdf[17];

// symbols.rs byte
float paperByte(uint h, uint shift) {
  return float((h >> shift) & 255u) / 256.0;
}

// forest.rs draw
float paperDraw(uint h, uint shift) {
  return (float((h >> shift) & 255u) + 0.5) / 256.0;
}

// forest.rs forest_noise, value only.
float paperForestNoise(vec2 point, ivec2 offset, uint seed) {
  vec2 base = floor(point);
  vec2 p = point - base;
  ivec2 c = ivec2(base) + offset;
  uint s = seed ^ 0x6a09e667u;
  uint ha = fhash(ivec3(c, 991), s), hb = fhash(ivec3(c + ivec2(1, 0), 991), s), hc = fhash(ivec3(c + ivec2(0, 1), 991), s), hd = fhash(ivec3(c + 1, 991), s);
  vec2 a = vec2(paperDraw(ha, 0u), paperDraw(ha, 8u)) * 2.0 - 1.0, b = vec2(paperDraw(hb, 0u), paperDraw(hb, 8u)) * 2.0 - 1.0;
  vec2 cc = vec2(paperDraw(hc, 0u), paperDraw(hc, 8u)) * 2.0 - 1.0, d = vec2(paperDraw(hd, 0u), paperDraw(hd, 8u)) * 2.0 - 1.0;
  float n00 = a.x * p.x + a.y * p.y, n10 = b.x * (p.x - 1.0) + b.y * p.y, n01 = cc.x * p.x + cc.y * (p.y - 1.0), n11 = d.x * (p.x - 1.0) + d.y * (p.y - 1.0);
  float k = n00 - n10 - n01 + n11;
  float u = quintic(p.x), v = quintic(p.y);
  return n00 + u * (n10 - n00) + v * (n01 - n00) + u * v * k;
}

// forest.rs stand_mosaic: (glade, threshold).
vec2 paperMosaic(vec2 world, uint seed) {
  float fine = paperForestNoise(world / uPaperMarks_mosaicFineWavelength, ivec2(0), seed);
  float broad = uPaperMarks_mosaicBroadWavelength;
  float n = paperForestNoise(vec2((world.x * 0.83 + world.y * -0.21) / broad + 43.1, (world.x * 0.39 + world.y * 1.27) / broad - 17.7), ivec2(7919, -4421), seed);
  float glade = 0.5 * fine + 0.866 * n;
  float index = clamp(glade * 0.6 + 0.5, 0.0, 1.0) * 16.0;
  int i = min(int(index), 15);
  float low = uPaperPatchCdf[i];
  return vec2(glade, low + (uPaperPatchCdf[i + 1] - low) * (index - float(i)));
}

// symbols.rs WoodSymbols::mark. `reach` (metres from `world`) rejects the cell before the occupation lookups when
// Mark::paint would leave this pixel untouched anyway.
PaperMark paperMark(ivec2 cell, vec2 world, float reach) {
  uint salt = uPaperSeed ^ uPaperMarks_salt;
  uint placement = fhash(ivec3(cell, 1201), salt);
  uint species = fhash(ivec3(cell, 1202), salt);
  if (paperByte(species, 0u) >= uPaperDensity) return paperNoMark();
  vec2 centre = (vec2(cell) + 0.15 + 0.7 * vec2(paperByte(placement, 0u), paperByte(placement, 8u))) * PAPER_SPACING;
  if (max(abs(world.x - centre.x), abs(world.y - centre.y)) > reach) return paperNoMark();
  float size = paperByte(placement, 16u);
  float radius = size > 0.94 ? 7.8 : 4.7 + 3.5 * size * size;
  Occupation o = occAt(centre);
  if (o.woods < radius * 1.2 || o.clearing || paperMarkless(o.cls)) return paperNoMark();
  vec2 mosaic = paperMosaic(centre, uPaperSeed);
  if (mosaic.y >= rmix(0.78, 0.95, sm(0.0, 24.0, o.woods))) return paperNoMark();
  float pick = paperByte(species, 24u);
  bool needle = uPaperTrees.x > 0.0 && paperByte(species, 8u) < clamp(uPaperTrees.x + 0.9 * mosaic.x, 0.0, 1.0);
  bool palm = !needle && pick < uPaperTrees.y;
  bool larch = needle && pick < uPaperTrees.z;
  bool deciduous = larch || (!needle && !palm);
  bool bare = deciduous && paperByte(placement, 24u) >= uPaperSeason.x;
  int kind = bare ? PAPER_BARE : needle ? PAPER_NEEDLE : palm ? PAPER_PALM : PAPER_BROADLEAF;
  float tone = paperByte(fhash(ivec3(cell, 1203), salt), 0u);
  vec3 fill = paperMix(uPaperFill, uPaperInk, 0.06 + 0.32 * tone);
  if (deciduous && !bare) {
    vec3 fall = larch || pick < 0.34 ? uPaperMarks_autumnGold : pick < 0.68 ? uPaperMarks_autumnRust : uPaperMarks_autumnRed;
    fill = paperMix(fill, fall, 0.6 * uPaperSeason.y);
    fill = paperMix(fill, uPaperMarks_spring, 0.32 * uPaperSeason.w);
  }
  return PaperMark(true, centre, radius, kind, fill, paperByte(species, 16u));
}

// symbols.rs Mark::paint
vec3 paperMarkPaint(PaperMark m, vec3 color, vec2 world, float fp, float visible) {
  float x = (world.x - m.centre.x) / m.radius, y = (world.y - m.centre.y) / m.radius;
  if (max(abs(x), abs(y)) > PAPER_MAX_TREE_REACH / m.radius + fp / m.radius) return color;
  float edge = max(0.42 * fp / m.radius, 0.025);
  float radial = sqrt(x * x + y * y);
  float dist;
  if (m.kind == PAPER_BROADLEAF) {
    float skew = (m.variant - 0.5) * 0.45;
    dist = min(min(min(min(length(vec2(x + 0.31, y + skew)) - 0.57, length(vec2(x - 0.31, y + 0.12)) - 0.55), length(vec2(x - skew, y + 0.38)) - 0.52), length(vec2(x - 0.24 - skew, y - 0.31)) - 0.51), length(vec2(x + 0.21, y - 0.27)) - 0.56);
  } else if (m.kind == PAPER_NEEDLE) {
    float angle = atan(y, x) + 6.2831855 * m.variant;
    float teeth = 8.0 + floor(3.0 * m.variant);
    dist = radial - (0.61 + 0.07 * cos(angle * teeth));
  } else if (m.kind == PAPER_BARE) {
    float branch = abs(abs(x) + 0.48 * y + 0.08);
    float fork = abs(abs(x) + 0.9 * y + 0.21);
    dist = max(min(min(abs(x), branch), fork) - 0.045, radial - 0.76);
  } else {
    float angle = atan(y, x) + m.variant;
    float frond = abs(sin(angle * 3.5)) * radial;
    dist = max(frond - 0.15, radial - 0.92);
  }
  float coverage = 1.0 - sm(-edge, edge, dist);
  float line = sm(-0.08 - edge, -0.08 + edge, dist);
  float shade = sm(-0.75, 0.8, x + y);
  float snow = uPaperSeason.z * (1.0 - shade) * 0.65;
  float core = m.kind == PAPER_NEEDLE ? 0.35 * (1.0 - sm(0.14, 0.24, radial)) : 0.0;
  vec3 fill = paperMix(paperMix(m.fill, uPaperInk, 0.4 * shade + core), uPaperMarks_snow, snow);
  vec3 symbol = m.kind == PAPER_BARE ? uPaperInk : paperMix(fill, uPaperInk, 0.68 * line);
  return paperMix(color, symbol, 0.9 * visible * coverage);
}

// WoodSymbols::paint, plain drawing: the marks of the 5 x 5 cells around this pixel's cell, in the cache's push order
// (rows, then columns). One flattened loop, one inlined mark body.
vec3 paperMarks(vec3 color, vec2 world, float fp, float visible) {
  ivec2 cell = ivec2(floor(world / PAPER_SPACING));
  // Mark::paint's reach in metres, with a margin so the exact test in paperMarkPaint decides.
  float reach = PAPER_MAX_TREE_REACH + fp + 0.01;
  for (int i = 0; i < 25 + uLoopZero; i++) {
    PaperMark m = paperMark(cell + ivec2(i % 5 - 2, i / 5 - 2), world, reach);
    if (m.alive) color = paperMarkPaint(m, color, world, fp, visible);
  }
  return color;
}
