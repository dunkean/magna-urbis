// symbols.rs plain wood marks (WoodSymbols::mark, Mark::paint) and forest.rs stand_mosaic.

const float PAPER_MAX_TREE_REACH = 9.6;
// Density LOD: up to this footprint (a mean crown about 12 px wide) the marks keep their true size; beyond it the lattice and the crowns double per octave
// of footprint, so a crown stays 6 to 12 px wide and the symbols thin out as on an engraved map.
const float PAPER_MARK_TRUE = 1.0;

// forest.rs PATCH_CDF as a uniform array: indexing it at run time then reads a constant buffer, not a D3D indexable temporary.
uniform float uPaperPatchCdf[17];
// The parchment's vegetation masks (vegetationAtlas.ts loadVegetationMasks('paper'), the 3D trees' too), the specimen range
// (first, count) and the real size (crown diameter, height m) of each mark family, the zone's (vegetationMix.ts
// vegetationMarks): 0 woods, 1 needle, 2 leafless, 3 palm, 4 shrub, 5 the woods' second family.
uniform highp sampler2D uVegetationMasks;
uniform vec2 uPaperBrushFamily[6];
uniform vec2 uPaperBrushSize[6];
const int PAPER_SHRUB = 4;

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
// `scale` is the LOD lattice factor (1 at true size): each level draws its own marks.
PaperMark paperMark(ivec2 cell, vec2 world, float reach, float scale) {
  uint salt = uPaperSeed ^ uPaperMarks_salt ^ (uint(scale) - 1u) * 0x9e3779b9u;
  uint placement = fhash(ivec3(cell, 1201), salt);
  uint species = fhash(ivec3(cell, 1202), salt);
  if (paperByte(species, 0u) >= uPaperDensity) return paperNoMark();
  vec2 centre = (vec2(cell) + 0.15 + 0.7 * vec2(paperByte(placement, 0u), paperByte(placement, 8u))) * PAPER_SPACING * scale;
  if (max(abs(world.x - centre.x), abs(world.y - centre.y)) > reach) return paperNoMark();
  float size = paperByte(placement, 16u);
  float radius = (size > 0.94 ? 7.8 : 4.7 + 3.5 * size * size) * scale;
  Occupation o = occAt(centre);
  if (o.woods < radius * 1.2 || o.clearing || paperMarkless(o.cls)) return paperNoMark();
  vec2 mosaic = paperMosaic(centre, uPaperSeed);
  if (mosaic.y >= rmix(0.78, 0.95, sm(0.0, 24.0 * scale, o.woods))) return paperNoMark();
  float pick = paperByte(species, 24u);
  bool needle = uPaperTrees.x > 0.0 && paperByte(species, 8u) < clamp(uPaperTrees.x + 0.9 * mosaic.x, 0.0, 1.0);
  bool palm = !needle && pick < uPaperTrees.y;
  bool larch = needle && pick < uPaperTrees.z;
  bool deciduous = larch || (!needle && !palm);
  // A deciduous mark keeps its specimen and sheds its foliage by its leaf-fall draw: bare wood in winter, as its 3D tree.
  float retained = vegRetained(deciduous, paperByte(placement, 24u), uPaperSeason.x);
  // Heath and the small crowns of a stand's edge are shrubs.
  bool shrub = !needle && !palm && (o.cls == 6 || (size < 0.12 && o.woods < 18.0 * scale));
  int kind = needle ? PAPER_NEEDLE : palm ? PAPER_PALM : shrub ? PAPER_SHRUB : PAPER_BROADLEAF;
  float tone = paperByte(fhash(ivec3(cell, 1203), salt), 0u);
  vec3 fall = larch || pick < 0.34 ? uPaperMarks_autumnGold : pick < 0.68 ? uPaperMarks_autumnRust : uPaperMarks_autumnRed;
  vec3 fill = vegLeaf(paperMix(uPaperFill, uPaperInk, 0.06 + 0.32 * tone), vec3(1.0), vec3(1.0), deciduous, fall, uPaperMarks_spring, uPaperSeason.y, uPaperSeason.w);
  return PaperMark(true, centre, radius, kind, fill, paperByte(species, 16u), size, scale, retained);
}

// Mark::paint with the shared specimens: the family of the mark's kind (a woods mark now and then of the zone's second family), a
// variant and a turn of its own, drawn at its family's real size and coloured as its 3D tree (vegetationShade.ts vegShade).
vec3 paperMarkPaint(PaperMark m, vec3 color, vec2 world, float fp, float visible) {
  int family = m.kind == PAPER_NEEDLE ? 1 : m.kind == PAPER_PALM ? 3 : m.kind == PAPER_SHRUB ? 4 : fract(m.variant * 5.3) < 0.18 ? 5 : 0;
  vec2 dims = uPaperBrushSize[family];
  float radius = 0.5 * dims.x * (m.size > 0.94 ? 1.3 : 0.8 + 0.4 * m.size * m.size) * m.scale;
  vec2 offset = world - m.centre;
  if (max(abs(offset.x), abs(offset.y)) > 1.15 * radius + fp) return color;
  vec2 range = uPaperBrushFamily[family];
  int brush = int(range.x) + int(fract(m.variant * 7.13) * range.y);
  float turn = fract(m.variant * 3.71) * 6.2831855;
  vec2 cs = vec2(cos(turn), sin(turn));
  float side = 128.0 / 96.0 * max(dims.x, dims.y) * 2.0 * radius / dims.x;
  vec4 main, detail;
  if (!vegMasks(uVegetationMasks, vegLevel(side / fp), brush, 0, 0.5 + vec2(cs.x * offset.x + cs.y * offset.y, cs.x * offset.y - cs.y * offset.x) / side, main, detail)) return color;
  vec4 c = vegShade(main, detail, m.fill, paperMix(uPaperFill, uPaperInk, 0.55), uPaperInk, m.retained, 0.65 * uPaperSeason.z, uPaperMarks_snow);
  return c.a > 0.0 ? paperMix(color, c.rgb / c.a, 0.9 * visible * c.a) : color;
}

// WoodSymbols::paint, plain drawing: the marks of the 5 x 5 cells around this pixel's cell, in the cache's push order
// (rows, then columns), on the LOD level of the footprint; over the last part of each octave the next, coarser level fades
// in as this one fades out. One flattened loop over both levels, one inlined mark body.
vec3 paperMarks(vec3 color, vec2 world, float fp, float visible) {
  float octave = max(log2(fp / PAPER_MARK_TRUE), 0.0);
  float level = floor(octave);
  float next = sm(0.6, 1.0, octave - level);
  for (int i = 0; i < 50 + uLoopZero; i++) {
    int lv = i / 25;
    float weight = lv == 0 ? 1.0 - next : next;
    if (weight <= 0.0) continue;
    float scale = exp2(level + float(lv));
    ivec2 cell = ivec2(floor(world / (PAPER_SPACING * scale)));
    int k = i - 25 * lv;
    // Mark::paint's reach in metres, with a margin so the exact test in paperMarkPaint decides.
    PaperMark m = paperMark(cell + ivec2(k % 5 - 2, k / 5 - 2), world, PAPER_MAX_TREE_REACH * scale + fp + 0.01, scale);
    if (m.alive) color = paperMarkPaint(m, color, world, fp, visible * weight);
  }
  return color;
}
