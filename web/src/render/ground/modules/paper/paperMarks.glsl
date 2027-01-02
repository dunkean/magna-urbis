// Plain wood marks and the stand mosaic that spaces them.

// The widest mark (7.8 m) over the brush span, with its cast shadow at the longest reach (paper.params.ts shadowReach <= 0.5).
// It stays under the 12.9 m every mark of the 5 x 5 cells around a pixel is sure to cover (PAPER_SPACING 6).
const float PAPER_MAX_TREE_REACH = 12.4;
// Away from the northwest light, as the Painted map's crown shadow (paintedCommon.glsl PAINT_SHADE_SIDE).
const vec2 PAPER_SHADE_SIDE = vec2(0.6, 0.8);
// Density LOD: up to this footprint (a mean crown about 12 px wide) the marks keep their true size; beyond it the lattice and the crowns double per octave
// of footprint, so a crown stays 6 to 12 px wide and the symbols thin out as on an engraved map.
const float PAPER_MARK_TRUE = 1.0;

// forest.rs PATCH_CDF as a uniform array: indexing it at run time then reads a constant buffer, not a D3D indexable temporary.
uniform float uPaperPatchCdf[17];
// The parchment brush atlas (paperBrushes.ts: R ink, G crown fill; four levels of 8..64 px cells, 16 columns) and the brush
// range (first, count) of each mark family, the zone's (vegetationMix.ts vegetationMarks): 0 woods, 1 needle, 2 leafless, 3 palm,
// 4 shrub, 5 the woods' second family.
uniform highp sampler2D uPaperBrushes;
uniform vec2 uPaperBrushFamily[6];
uniform int uPaperBrushRows;
const float PAPER_BRUSH_SPAN = 0.92;
const int PAPER_SHRUB = 4;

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

// vegetation/placement.ts bankOverhang: how far (m) the crown of a mark may overhang the watercourse it stands by, -1 away from
// one. Water has no class in the occupation, only a gap between the wood and the wood or open ground of the other bank.
float paperBankOverhang(Occupation o, vec2 centre) {
  if (o.woods >= 12.0 || -o.open - o.woods <= 0.5 * o.cell) return -1.0;
  vec2 e = vec2(o.cell, 0.0);
  vec2 g = vec2(mOccupationLevel(centre + e.xy, 0).y - mOccupationLevel(centre - e.xy, 0).y, mOccupationLevel(centre + e.yx, 0).y - mOccupationLevel(centre - e.yx, 0).y);
  vec2 water = -g / max(length(g), 1e-5);
  float overhang = 2.0;
  for (int i = 0; i < 4 + uLoopZero; i++) {
    // Signed (open, wood) distances in metres.
    vec2 far = (mOccupationLevel(centre + water * (o.woods + 5.0 + 4.0 * float(i)), 0).xy * 255.0 - 128.0) * o.cell / 16.0;
    if (i == 0) overhang = clamp(-far.y, 2.0, 5.0);
    if (max(far.x, far.y) > 0.0) return overhang;
  }
  return -1.0;
}

// The crowns that may reach over water, as the layer above the water repaints them (directGround.glsl): the cover at this
// pixel of the marks rooted on a bank. Reset by the caller, added to by paperMarks.
float paperBankCrown = 0.0;
bool paperMarkOnBank = false;

// The wood mark of a cell. `reach` (metres from `world`) rejects the cell before the occupation lookups when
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
  float crownRadius = size < 0.22 ? rmix(3.2, 5.6, size / 0.22) : rmix(5.6, 7.8, (size - 0.22) / 0.78);
  float radius = crownRadius * scale;
  Occupation o = occAt(centre);
  // Enlarged overview symbols represent a stand. The wood distance saturates at just under eight raster cells.
  float inside = min(radius * 1.2, max(crownRadius * 1.2, 4.0 * o.cell));
  // render/vegetation/placement.ts: classes and the way width rule on the mark's true crown radius (as its 3D tree).
  if (o.woods <= 0.0 || !placementPaperGate(o, crownRadius)) return paperNoMark();
  // vegetation/placement.ts markRootDepth: the trunk of a bank tree keeps the raster's error from the water.
  float overhang = paperBankOverhang(o, centre);
  if (o.woods < (overhang < 0.0 ? inside : min(inside, max(radius - overhang, 0.6 * o.cell)))) return paperNoMark();
  vec2 mosaic = paperMosaic(centre, uPaperSeed);
  float standDepth = min(24.0 * scale, max(24.0, 7.5 * o.cell));
  // A wood thins out towards open ground; on a bank it stays full to the water (paintedTrees3d.ts marks).
  if (mosaic.y >= rmix(0.78, 0.95, overhang < 0.0 ? sm(0.0, standDepth, o.woods) : 1.0)) return paperNoMark();
  if (!paperMarkRooted(paperByte(fhash(ivec3(cell, int(PAPER_ROCK_DRAW)), salt), 0u), centre)) return paperNoMark();
  paperMarkOnBank = o.woods < inside;
  float pick = paperByte(species, 24u);
  bool needle = uPaperTrees.x > 0.0 && paperByte(species, 8u) < clamp(uPaperTrees.x + 0.9 * mosaic.x, 0.0, 1.0);
  bool palm = !needle && pick < uPaperTrees.y;
  bool larch = needle && pick < uPaperTrees.z;
  bool deciduous = larch || (!needle && !palm);
  bool bare = deciduous && paperByte(placement, 24u) >= uPaperSeason.x;
  // Heath and the small crowns of a stand's edge are shrubs.
  bool shrub = !needle && !palm && (o.cls == 6 || (size < 0.12 && o.woods < 18.0 * scale));
  int kind = bare ? PAPER_BARE : needle ? PAPER_NEEDLE : palm ? PAPER_PALM : shrub ? PAPER_SHRUB : PAPER_BROADLEAF;
  float tone = paperByte(fhash(ivec3(cell, 1203), salt), 0u);
  vec3 fill = paperMix(uPaperFill, uPaperInk, 0.06 + 0.32 * tone);
  if (deciduous && !bare) {
    vec3 fall = larch || pick < 0.34 ? uPaperMarks_autumnGold : pick < 0.68 ? uPaperMarks_autumnRust : uPaperMarks_autumnRed;
    fill = paperMix(fill, fall, 0.6 * uPaperSeason.y);
    fill = paperMix(fill, uPaperMarks_spring, 0.32 * uPaperSeason.w);
  }
  return PaperMark(true, centre, radius, kind, fill, paperByte(species, 16u));
}

// One brush of the atlas at crown-local coordinates (crown radius 1): (ink, fill), bilinear within its cell, zero outside.
vec2 paperBrush(int level, int brush, vec2 local) {
  vec2 uv = 0.5 + local * (0.5 * PAPER_BRUSH_SPAN);
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return vec2(0.0);
  int cell = 8 << level;
  ivec2 origin = ivec2(brush % 16 * cell, brush / 16 * cell + uPaperBrushRows * 8 * ((1 << level) - 1));
  vec2 g = uv * float(cell) - 0.5, g0 = floor(g), t = g - g0;
  ivec2 a = origin + clamp(ivec2(g0), 0, cell - 1), b = origin + clamp(ivec2(g0) + 1, 0, cell - 1);
  vec2 p = texelFetch(uPaperBrushes, a, 0).rg, q = texelFetch(uPaperBrushes, ivec2(b.x, a.y), 0).rg, r = texelFetch(uPaperBrushes, ivec2(a.x, b.y), 0).rg, u = texelFetch(uPaperBrushes, b, 0).rg;
  return mix(mix(p, q, t.x), mix(r, u, t.x), t.y);
}

// Mark::paint with the parchment brushes: the family of the mark's kind (a woods mark now and then of the zone's second family), a
// variant and a turn of its own. The atlas ink carries the branches and canopy relief. Shade those within the foliage,
// using the same leaf and ink pigments and paper wash as the profile.
vec3 paperMarkPaint(PaperMark m, vec3 color, vec2 world, float fp, float visible) {
  vec2 local = (world - m.centre) / m.radius;
  vec2 shadowOffset = PAPER_SHADE_SIDE * uPaperMarks_shadowReach;
  float extent = 1.0 / PAPER_BRUSH_SPAN + fp / m.radius;
  bool inCrown = max(abs(local.x), abs(local.y)) <= extent;
  if (!inCrown && (uPaperMarks_shadow <= 0.0 || max(abs(local.x - shadowOffset.x), abs(local.y - shadowOffset.y)) > extent)) return color;
  int family = m.kind == PAPER_NEEDLE ? 1 : m.kind == PAPER_BARE ? 2 : m.kind == PAPER_PALM ? 3 : m.kind == PAPER_SHRUB ? 4 : fract(m.variant * 5.3) < 0.18 ? 5 : 0;
  vec2 range = uPaperBrushFamily[family];
  int brush = int(range.x) + int(fract(m.variant * 7.13) * range.y), shape = drawnShape(brush);
  if (shape >= 0) {
    if (paperMarkOnBank && length(local) < 1.0) paperBankCrown = max(paperBankCrown, visible);
    return paperCrown(color, 1, shape, int(m.variant * 256.0 + 0.5), local, m.fill, uPaperMarks_snow, m.radius, fp, visible);
  }
  float turn = fract(m.variant * 3.71) * 6.2831855;
  vec2 cs = vec2(cos(turn), sin(turn));
  int level = clamp(int(floor(log2(2.0 * m.radius / (PAPER_BRUSH_SPAN * fp) / 8.0) + 0.75)), 0, 3);
  // The cast shadow first, under the crown: its silhouette one level softer, as a light wash of the ink.
  if (uPaperMarks_shadow > 0.0) {
    vec2 s = local - shadowOffset;
    float shade = paperBrush(max(level - 1, 0), brush, vec2(cs.x * s.x + cs.y * s.y, cs.x * s.y - cs.y * s.x)).y;
    color = paperMix(color, uPaperInk, visible * uPaperMarks_shadow * (m.kind == PAPER_BARE ? 0.6 : 1.0) * shade);
  }
  if (!inCrown) return color;
  vec2 b = paperBrush(level, brush, vec2(cs.x * local.x + cs.y * local.y, cs.x * local.y - cs.y * local.x));
  if (b.y <= 0.0) return color;
  if (paperMarkOnBank) paperBankCrown = max(paperBankCrown, visible * b.y);
  if (m.kind == PAPER_BARE) return paperMix(color, uPaperInk, visible * b.y);
  float ink = b.x / b.y;
  float shade = sm(-0.75, 0.8, local.x + local.y);
  float snow = uPaperSeason.z * (1.0 - shade) * 0.65;
  vec3 pigment = paperMix(m.fill, uPaperInk, 0.36 + 0.2 * shade);
  float textureLight = clamp(1.0 + 2.8 * (0.46 - ink), 0.27, 1.45);
  vec3 fill = paperMix(pigment * textureLight, uPaperMarks_snow, snow);
  return paperMix(color, paperTreeWash(fill, uPaperColor), visible * b.y);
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
    float reach = PAPER_MAX_TREE_REACH * scale;
    PaperMark m = paperMark(cell + ivec2(k % 5 - 2, k / 5 - 2), world, reach + fp + 0.01, scale);
    if (m.alive) color = paperMarkPaint(m, color, world, fp, visible * weight);
  }
  return color;
}
