// Painted map helpers shared by its passes: pigments, water wash and crown laying, brush choice
// (Flora::pick) and atlas sampling (Atlas::level / Atlas::sample). Rust's mix / mix_color are a + (b - a) t: prmix / rmix.
uniform vec3 uPaintGrass, uPaintMoss, uPaintDryGrass, uPaintStone, uPaintStrata, uPaintTown, uPaintSand, uPaintSeaDeep, uPaintSeaMiddle, uPaintSeaShallow;
uniform vec3 uPaintWaterLine, uPaintFieldInk, uPaintOrchard, uPaintWood, uPaintCrownInk, uPaintCrownMean;
uniform vec3 uPaintCrops[4];
uniform vec3 uPaintCrowns[4];
uniform vec3 uPaintCrownTints[4];
uniform vec4 uPaintShape; // grain, beach width, shelf width, crown spacing
uniform vec4 uPaintRows; // row spacing, sea lines, forest (0/1), summer
uniform vec4 uPaintFlora; // water visible in w
uniform vec3 uPaintMix; // vegetationMix.ts: zone's first uPaintedFlora row, deciduous leafless in winter (0/1), leafless family id
uniform vec2 uPaintSeed; // u32 as two 16-bit halves
uniform bool uPaintModelledTrees;
uniform vec3 uPaintHerb; // the season's herb colour over its summer colour (climate.ts)
uniform highp sampler2D uPaintedAtlas;
uniform highp sampler2D uPaintedFlora;

const float PAINT_SHADOW = 0.66;
// Painted snow: a warm paper white, never blue.
const vec3 PAINT_SNOW = vec3(0.925, 0.93, 0.915);
// Wavelength (m) of the winter drifts that collect the snow of the woods into sheets (paintedTrees.glsl).
const float PAINT_SNOW_DRIFT = 260.0;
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

// Smoothstep value noise over forest_hash gradients.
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
