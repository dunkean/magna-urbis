// Painted map helpers shared by its passes: painted_map.rs pigments, water wash and crown laying, tree_brushes.rs brush choice
// (Flora::pick) and atlas sampling (Atlas::level / Atlas::sample). Rust's mix / mix_color are a + (b - a) t: prmix / rmix.
uniform vec3 uPaintGrass, uPaintMoss, uPaintDryGrass, uPaintStone, uPaintTown, uPaintSand, uPaintSeaDeep, uPaintSeaMiddle, uPaintSeaShallow;
uniform vec3 uPaintWaterLine, uPaintFieldInk, uPaintOrchard, uPaintWood, uPaintCrownInk, uPaintCrownMean;
uniform vec3 uPaintCrops[4];
uniform vec3 uPaintCrowns[4];
uniform vec4 uPaintShape; // grain, beach width, shelf width, crown spacing
uniform vec4 uPaintRows; // row spacing, sea lines, forest (0/1), summer
uniform vec4 uPaintFlora; // water visible in w
uniform vec4 uPaintMix; // vegetationMix.ts: the zone's first uPaintedFlora row, its woods' openness, deciduous trees shed their leaves (0/1)
uniform vec2 uPaintSeed; // u32 as two 16-bit halves
uniform bool uPaintModelledTrees;
uniform vec3 uPaintHerb; // the season's herb colour over its summer colour (climate.ts)
uniform vec3 uPaintAutumn[3]; // vegetationShade.ts PAINTED_AUTUMN: gold, rust, red
uniform vec3 uPaintSpring;
uniform vec2 uPaintSeasonTone; // vegetationSeasonTone: autumn turn, spring flush
uniform highp sampler2D uVegetationMasks; // vegetationAtlas.ts loadVegetationMasks('painted')
uniform highp sampler2D uPaintedFlora;

const float PAINT_SHADOW = 0.66;
// Painted snow: a warm paper white, never blue.
const vec3 PAINT_SNOW = vec3(0.925, 0.93, 0.915);
const vec2 PAINT_SHADE_SIDE = vec2(0.6, 0.8) * 0.8; // SHADE_SIDE * SHADOW_REACH
const int PAINT_FAMILY_ROW = 66; // vegetationMix.ts VEGETATION_FAMILY_ROW

uint paintSeed() {
  return uint(uPaintSeed.x) | (uint(uPaintSeed.y) << 16);
}

vec3 prmix(vec3 a, vec3 b, float t) {
  return a + (b - a) * t;
}

// Rust f32::round: half away from zero.
float pround(float x) {
  return sign(x) * floor(abs(x) + 0.5);
}

// painted_map.rs wash: smoothstep value noise over forest_hash gradients.
float paintWash(vec2 p, uint seed) {
  vec2 a = floor(p), u = p - a;
  u = u * u * (3.0 - 2.0 * u);
  ivec2 c = ivec2(a);
  float h00 = float(fhash(ivec3(c, 0), seed) & 1023u) / 511.5 - 1.0, h10 = float(fhash(ivec3(c + ivec2(1, 0), 0), seed) & 1023u) / 511.5 - 1.0;
  float h01 = float(fhash(ivec3(c + ivec2(0, 1), 0), seed) & 1023u) / 511.5 - 1.0, h11 = float(fhash(ivec3(c + 1, 0), seed) & 1023u) / 511.5 - 1.0;
  return rmix(rmix(h00, h10, u.x), rmix(h01, h11, u.x), u.y);
}

// Painter::pigment, its lattice turned by an angle of its salt: unturned, the mottle, bloom and grain lattices all lined up
// with the map axes and the wash read as a regular grid.
float paintPigment(vec2 at, vec2 size, uint salt, float fp) {
  float fade = 1.0 - sm(0.22, 0.64, fp / min(size.x, size.y));
  if (fade == 0.0) return 0.0;
  float turn = float((salt * 0x9e3779b9u) >> 24) * 0.0245437;
  return paintWash(rot(at, vec2(cos(turn), sin(turn))) / size, paintSeed() + salt) * fade;
}

// The three ground pigment noises of a pixel (Painter::pigment at the mottle, bloom and grain scales; painted.params.ts).
float paintBloom(vec2 at, float fp) {
  return paintPigment(at, vec2(uPaintedPigment_bloomWavelength), uPaintedPigment_bloomSalt, fp);
}

// The mottle in coordinates warped by the bloom, so its patches meander instead of repeating as round blots.
float paintMottle(vec2 at, float bloom, float fp) {
  return paintPigment(at + vec2(0.7, -0.45) * (0.5 * uPaintedPigment_mottleWavelength * bloom), vec2(uPaintedPigment_mottleWavelength), uPaintedPigment_mottleSalt, fp);
}

float paintGrain(vec2 at, float fp) {
  return paintPigment(at, vec2(uPaintedPigment_grainWavelength), uPaintedPigment_grainSalt, fp);
}

float paintLine(float distance, float width, float aa) {
  return (1.0 - sm(max(width - aa, 0.0), width + aa, abs(distance))) * min(width / aa, 1.0);
}

// Painter::water_wash: sea and freshwater pigment by distance from the shore, with footprint-filtered contour lines.
vec3 paintWaterWash(vec2 at, float distance, float shelf, float fp) {
  uint seed = paintSeed();
  float scale = min(shelf / uPaintShape.z, 1.0);
  float broad = pattern(at, uPaintedWash_broadWavelength * scale, fp, seed + uPaintedWash_broadSalt), bloom = pattern(at, uPaintedWash_bloomWavelength * scale, fp, seed + uPaintedWash_bloomSalt);
  float pigment = pattern(at, uPaintedWash_pigmentWavelength * scale, fp, seed + uPaintedWash_pigmentSalt);
  float shallow = sm(0.0, shelf * 0.96, distance + 22.0 * scale * bloom);
  float deep = sm(shelf * 0.52, shelf * 4.1, distance + scale * (84.0 * broad + 23.0 * bloom));
  // Broad soft washes carry the variation; the fine pigment stays faint so open water reads calm, not speckled.
  vec3 wash = prmix(prmix(uPaintSeaShallow, uPaintSeaMiddle, shallow), uPaintSeaDeep, deep) + (0.042 * broad + 0.02 * bloom + (0.003 + 0.25 * uPaintShape.x) * pigment);
  float aa = max(0.66 * fp, 0.5 * scale), stroke = sqrt(scale), ink = 0.0;
  for (int k = 0; k < 4 + uLoopZero; k++) {
    // The offshore lines wander with the washes and thin out in places, as a hand keeps them only roughly parallel.
    float wander = float(k) * scale * (7.0 * broad + 3.5 * bloom);
    float edge = (k == 0 ? 4.0 * stroke : shelf * (k == 1 ? 0.24 : k == 2 ? 0.55 : 1.03)) + wander;
    float width = stroke * (k == 0 ? 1.8 : k == 1 ? 1.55 : k == 2 ? 1.4 : 1.25) * (k == 0 ? 1.0 : 0.75 + 0.5 * sm(-0.4, 0.4, bloom + 0.5 * broad));
    ink += (k == 0 ? 0.72 : k == 1 ? 0.52 : k == 2 ? 0.43 : 0.36) * paintLine(distance - edge, max(width, aa * 0.25), aa);
  }
  return prmix(wash, uPaintWaterLine, min(ink * uPaintRows.y, 1.0));
}

// forest.rs ByteTexture::edge through holding_edge: signed holding-edge distance, or 1e9 where the raster says no edge is near.
float paintHoldingEdge(vec2 at) {
  if (!mHasOccupation() || !mHasLandDetail() || !rectContains(uLandDetailRect, at)) return 1e9;
  float edge = mLandDetailLevel(at, 0).a;
  return edge > 0.0 && edge < 1.0 ? (2.0 * edge - 1.0) * max(2.5 * byteCell(uLandDetail, uLandDetailRect), 6.0) : 1e9;
}

struct Brush {
  int index;
  vec2 turn;
  bool mirror;
  float crown; // the family's crown diameter and height (m), vegetationAtlas.ts VEGETATION_DIMENSIONS
  float height;
  vec3 tint;
  bool sheds; // a deciduous specimen of a zone whose trees shed their leaves: out of season it shows its bare wood
  int hue;    // its autumn hue
};

float paintFraction(uint bits, int shift) {
  return float((bits >> shift) & 255u) / 256.0;
}

// vegetationMix.ts vegetationPick: the family of the zone's table row, its specimen, turn, tint and season. setting: 0 woods,
// 1 scrub, 2 marsh, 3 orchard, 4 hedge; a woods tree of needle share `needle` takes the zone's needle row (5).
Brush paintPick(int setting, float needle, uint hash) {
  uint more = fhash(ivec3(int(hash), 7, 0), 0x7ee5u);
  int row = int(uPaintMix.x) + (setting == 0 && paintFraction(hash, 8) < needle ? 5 : setting);
  vec2 head = texelFetch(uPaintedFlora, ivec2(4, row), 0).xy;
  int count = int(head.x);
  float choice = paintFraction(hash, 16) * head.y;
  int family = int(texelFetch(uPaintedFlora, ivec2(count - 1, row), 0).x);
  for (int k = 0; k < 4 + uLoopZero; k++) {
    if (k >= count) break;
    vec2 entry = texelFetch(uPaintedFlora, ivec2(k, row), 0).xy;
    if (choice < entry.y) {
      family = int(entry.x);
      break;
    }
    choice -= entry.y;
  }
  vec4 data = texelFetch(uPaintedFlora, ivec2(0, PAINT_FAMILY_ROW + family), 0);
  vec4 tint = texelFetch(uPaintedFlora, ivec2(1, PAINT_FAMILY_ROW + family), 0);
  float angle = (paintFraction(more, 8) - 0.5) * 0.6;
  return Brush(int(data.x) + int(more % uint(data.y)), vec2(cos(angle), sin(angle)), (more & 65536u) != 0u, data.z, tint.w, tint.rgb, data.w > 0.0 && uPaintMix.z > 0.0, int(((more >> 20) & 255u) % 3u));
}

// vegetationShade.ts vegetationRadius: a crown of the family's diameter, 80 % to 120 % by f.
float paintRadius(Brush brush, float f) {
  return 0.5 * brush.crown * (0.8 + 0.4 * f);
}

// vegetationShade.ts vegetationCellSide: the world side of the specimen's mask cell for a crown radius.
float paintSide(Brush brush, float radius) {
  return 128.0 / 96.0 * max(brush.crown, brush.height) * 2.0 * radius / brush.crown;
}

// The mask level whose cell fits the crown's pixel size.
int paintLevel(Brush brush, float radius, float fp) {
  return vegLevel(paintSide(brush, radius) / fp);
}

// The top view's masks of a specimen at crown-local coordinates (crown radius 1), turned and mirrored like its 3D tree.
bool paintMasks(int level, Brush brush, vec2 local, float radius, out vec4 main, out vec4 detail) {
  vec2 turned = vec2(local.x * brush.turn.x + local.y * brush.turn.y, local.y * brush.turn.x - local.x * brush.turn.y) * radius / paintSide(brush, radius);
  return vegMasks(uVegetationMasks, level, brush.index, 0, 0.5 + (brush.mirror ? turned.yx : turned), main, detail);
}

// The coverage a specimen keeps for its foliage share `retained` (vegShade's: foliage over wood over the bare crown's twigs).
float paintCoverage(vec4 main, vec4 detail, float retained) {
  float fc = main.b * retained, wood = detail.r + VEG_TWIGS * main.b * (1.0 - retained) * (1.0 - detail.r);
  return fc + wood * (1.0 - fc);
}

vec3 paintCrown(int i) {
  return i == 0 ? uPaintCrowns[0] : i == 1 ? uPaintCrowns[1] : i == 2 ? uPaintCrowns[2] : uPaintCrowns[3];
}

// The tree's leaf colour (vegetationShade.ts vegLeaf, as its 3D tree): the family tint varied by the look's crown pigment `color`,
// its autumn hue and spring green when it sheds its leaves.
vec3 paintLeafColor(Brush brush, int color) {
  return vegLeaf(brush.tint, paintCrown(color), uPaintCrownMean, brush.sheds, uPaintAutumn[brush.hue], uPaintSpring, uPaintSeasonTone.x, uPaintSeasonTone.y);
}

// A specimen's pixel, premultiplied (vegShade, as its 3D tree): its foliage share by its leaf-fall draw against the foliage,
// the bare wood under it, the look's wood and half its crown ink, snow on the lit foliage.
vec4 paintCrownColour(Brush brush, int color, float retained, float snow, vec4 main, vec4 detail) {
  return vegShade(main, detail, paintLeafColor(brush, color), uPaintWood, uPaintCrownInk * 0.5, retained, snow, PAINT_SNOW);
}

// A crown pixel (premultiplied) laid over a colour.
vec3 paintLay(vec3 color, vec4 crown, float opacity) {
  return prmix(color, crown.rgb / max(crown.a, 1e-4), crown.a * opacity);
}
