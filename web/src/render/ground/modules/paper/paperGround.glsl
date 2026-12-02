// paper.rs bake_paper up to the wood symbols: hillshade relief, hypsometric ramp, grain, hatching (hypsometry.rs,
// hillshade.rs). The wood wash (symbols.rs) comes from paperWoods.

// hypsometry.rs ramp, at most 8 stops (validated in Rust).
uniform int uPaperRampCount;
uniform float uPaperRampAt[8];
uniform vec3 uPaperRampColor[8];
// Datum and ceiling of the display ramp: the recipe's heightRange, else the source grid's min/max.
uniform vec2 uPaperRange;
uniform bool uPaperElevation;
// A coast grid is read (source.rs paper(): never with a cavern ink).
uniform bool uPaperCoast;
// shade > 0 or a hatch: the relief normal and gradient are used.
uniform bool uPaperRelief;
uniform float uPaperShade;
// Grain amount and scale in metres (max(width / 1024, 0.4)).
uniform vec2 uPaperGrain;
// Hatch ink and amount (0 = no hatch); period in metres (max(width / 250, 5)).
uniform vec4 uPaperHatch;
uniform float uPaperPeriod;

// hypsometry.rs color_at
vec3 paperRamp(float t) {
  float low = uPaperRampAt[0];
  vec3 color = uPaperRampColor[0];
  if (t <= low) return color;
  for (int i = 1; i < uPaperRampCount; i++) {
    float high = uPaperRampAt[i];
    vec3 next = uPaperRampColor[i];
    if (t <= high) return paperMix(color, next, (t - low) / (high - low));
    low = high;
    color = next;
  }
  return color;
}

// paper.rs PaperRecipe::albedo
vec3 paperAlbedo(float height) {
  float lo = uPaperElevation && !uPaperCoast ? uPaperRange.x : max(uPaperRange.x, 0.0);
  float t = clamp((height - lo) / max(uPaperRange.y - lo, 1.0), 0.0, 1.0);
  if (uPaperElevation) {
    // The first stop is the deep elevation blue, reserved for the sea.
    if (uPaperCoast && uPaperRampCount > 1) t = rmix(uPaperRampAt[1], 1.0, t);
  } else {
    t = t > 0.0 ? pow(t, 0.85) : 0.0;
  }
  return paperRamp(t);
}

// hillshade.rs normal: slope response tuned for the live paper light.
vec3 paperNormal(vec2 gradient) {
  float response = 4.0 * uPaperShade;
  return paperUnit(vec3(-gradient.x * response, -gradient.y * response, 1.0));
}

// paper.rs hatch_line: box-filtered coverage of a periodic line over the pixel footprint.
float paperHatchIntegral(float x, float width) {
  float f = floor(x);
  return width * f + min(x - f, width);
}

float paperHatchLine(float phase, float width, float footprint) {
  footprint = max(footprint, 0.001);
  phase -= floor(phase);
  return clamp((paperHatchIntegral(phase + 0.5 * footprint, width) - paperHatchIntegral(phase - 0.5 * footprint, width)) / footprint, 0.0, 1.0);
}

// paper.rs Hatch::paint(color, [east, south], [x, y], fp, period). The conventional north-west engraving direction is fixed
// to the sheet.
vec3 paperHatch(vec3 color, vec2 slope, vec2 world, float fp) {
  float lee = max(-(slope.x + slope.y) * 0.707, 0.0);
  float density = sm(0.04, 0.38, lee);
  if (density == 0.0) return color;
  float width = 0.12 + 0.24 * density;
  float line = paperHatchLine((world.x + world.y) / uPaperPeriod, width, fp / uPaperPeriod);
  float crossing = paperHatchLine((world.x - world.y) / uPaperPeriod, width * 0.8, fp / uPaperPeriod);
  float ink = uPaperHatch.w * (line * density * 0.65 + crossing * sm(0.52, 1.0, density) * 0.25);
  return paperMix(color, uPaperHatch.rgb, ink);
}

// paper.rs bake_paper, the per-pixel closure before the symbols' marks and the cavern ink. Returns the land share
// (0 outside the height grid or at sea: the sample is then final).
float paperGround(vec2 world, float fp, out vec3 albedo, out vec3 normal, out float height) {
  albedo = uPaperColor;
  normal = vec3(0.0, 0.0, 1.0);
  height = 0.0;
  if (!mHeightContains(world)) return 0.0;
  float land = uPaperCoast ? clamp(0.5 - mCoast(world) / fp, 0.0, 1.0) : 1.0;
  // PaperRelief::sample and ::height read the same filtered pyramid levels.
  vec3 surface = mHeightFiltered(world, mHeightLodOf(fp));
  height = surface.x;
  if (land == 0.0) return 0.0;
  vec2 gradient = vec2(0.0);
  if (uPaperRelief) {
    normal = paperNormal(surface.yz);
    gradient = surface.yz;
  }
  if (uPaperRampCount > 0) albedo = paperAlbedo(height);
  float grain = uPaperGrain.y;
  if (uPaperGrain.x > 0.0 && fp < grain * 3.0) {
    float strength = uPaperGrain.x * (1.0 - sm(grain, grain * 3.0, fp));
    float fleck = 2.0 * paperTexture(world, grain, uPaperSeed) - 1.0;
    albedo = albedo * (1.0 + strength * fleck);
  }
  // Intentionally differs from the old Rust bake_paper, which swapped world and gradient (no hatch where x + y > 0): parity on hatched styles differs here.
  if (uPaperHatch.w > 0.0) albedo = paperHatch(albedo, gradient, world, fp);
  if (uPaperSymbols > 0) {
    Occupation o = occAt(world);
    if (paperWooded(o, fp)) albedo = paperWash(albedo, o, fp);
  }
  return land;
}
