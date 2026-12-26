// The sheet up to the wood symbols: hillshade relief, hypsometric ramp, grain and hatching.
// The wood wash comes from paperWoods.

// Hypsometric ramp, at most 8 stops.
uniform int uPaperRampCount;
uniform float uPaperRampAt[8];
uniform vec3 uPaperRampColor[8];
// Datum and ceiling of the display ramp: the recipe's heightRange, else the source grid's min/max.
uniform vec2 uPaperRange;
// Compression of the hypsometric ramp (paper.ts hypsoCurve): t -> log(1 + k t) / log(1 + k), so the map's median land height
// reaches the lowland-to-upland part of the ramp whatever its highest peak; 0 keeps the plain t^0.85.
uniform float uPaperCurve;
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
// The climate zone's mountains (parchment.ts): rock tint and share on steep faces, ledge ink and amount, bed height (m, 0 none).
uniform vec4 uPaperMount;
uniform vec4 uPaperLedge;
uniform float uPaperBed;
// The winter sheet (paper.ts): the date's snow terms (temperature, warm season, supply divisor, precipitation; seasonPalette.ts
// snowTerms), the calendar's low-ground snow in w of uPaperWinterInk (< 0: no winter), its rgb the hatching ink.
uniform vec4 uPaperWinter;
uniform vec4 uPaperWinterInk;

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

vec3 paperAlbedo(float height) {
  float lo = uPaperElevation && !uPaperCoast ? uPaperRange.x : max(uPaperRange.x, 0.0);
  float t = clamp((height - lo) / max(uPaperRange.y - lo, 1.0), 0.0, 1.0);
  if (uPaperElevation) {
    // The first stop is the deep elevation blue, reserved for the sea.
    if (uPaperCoast && uPaperRampCount > 1) t = rmix(uPaperRampAt[1], 1.0, t);
  } else if (uPaperCurve > 0.0) {
    t = log(1.0 + uPaperCurve * t) / log(1.0 + uPaperCurve);
  } else {
    t = t > 0.0 ? pow(t, 0.85) : 0.0;
  }
  return paperRamp(t);
}

// Slope response tuned for the live paper light.
vec3 paperNormal(vec2 gradient) {
  float response = 4.0 * uPaperShade;
  return paperUnit(vec3(-gradient.x * response, -gradient.y * response, 1.0));
}

// Box-filtered coverage of a periodic line over the pixel footprint.
float paperHatchIntegral(float x, float width) {
  float f = floor(x);
  return width * f + min(x - f, width);
}

float paperHatchLine(float phase, float width, float footprint) {
  footprint = max(footprint, 0.001);
  phase -= floor(phase);
  return clamp((paperHatchIntegral(phase + 0.5 * footprint, width) - paperHatchIntegral(phase - 0.5 * footprint, width)) / footprint, 0.0, 1.0);
}

// A pitch (m) of `pixels` to twice that on screen, halved or doubled from `base`: neighbouring tiles of a level agree on it.
float paperScreenPitch(float base, float pixels, float fp) {
  return base * exp2(ceil(log2(pixels * fp / base) - 0.001));
}

// Stippled woods: one ink dot in most cells of a world lattice of about 5 px, closer and larger in the depth of a wood. A dot
// stays inside its cell, so one lookup draws it whole.
vec3 paperStipple(vec3 color, vec2 world, float fp, float woods, float share) {
  float pitch = paperScreenPitch(4.0, 3.6, fp);
  vec2 p = world / pitch, cell = floor(p);
  uint h = fhash(ivec3(ivec2(cell), 1301), uPaperSeed);
  float depth = sm(0.0, max(40.0, 6.0 * pitch), woods);
  if (float((h >> 16u) & 255u) / 256.0 > mix(0.5, 0.92, depth)) return color;
  float radius = mix(0.17, 0.3, depth) * (0.8 + 0.4 * float(h >> 24u) / 256.0);
  vec2 centre = radius + (1.0 - 2.0 * radius) * vec2(float(h & 255u), float((h >> 8u) & 255u)) / 256.0;
  float edge = 0.5 * fp / pitch;
  float dot_ = 1.0 - sm(radius - edge, radius + edge, length(p - cell - centre));
  return paperMix(color, uPaperInk, uPaperEngraving_stipple * share * dot_ * step(0.0, woods));
}

// Hatching of the lee slopes. The conventional north-west engraving direction is fixed
// to the sheet.
vec3 paperHatch(vec3 color, vec2 slope, vec2 world, float fp) {
  float lee = max(-(slope.x + slope.y) * 0.707, 0.0);
  float density = sm(0.04, 0.38, lee);
  if (density == 0.0) return color;
  float width = 0.12 + 0.24 * density;
  float period = uPaperEngraving_fineLines > 0.5 ? paperScreenPitch(uPaperPeriod, 6.0, fp) : uPaperPeriod;
  float line = paperHatchLine((world.x + world.y) / period, width, fp / period);
  float crossing = paperHatchLine((world.x - world.y) / period, width * 0.8, fp / period);
  float ink = uPaperHatch.w * (line * density * 0.65 + crossing * sm(0.52, 1.0, density) * 0.25);
  return paperMix(color, uPaperHatch.rgb, ink);
}

// The snow of level ground at this height (seasonPalette.ts snowSupply and mapGroundSnow), at least the calendar's low snow,
// shed from steep slopes and ragged by the sheet's own texture so its line reads drawn.
float paperSnow(float height, float slope, vec2 world) {
  float lapse = 0.0065 * max(height, 0.0);
  float supply = sm(0.12, 0.7, uPaperWinter.w / max(120.0, uPaperWinter.z - 20.0 * lapse));
  float climatic = sm(0.405, 0.465, max(sm(2.0, -5.0, uPaperWinter.x - lapse), sm(2.5, -2.5, uPaperWinter.y - lapse)) * supply);
  float cover = max(uPaperWinterInk.w, climatic) * (1.0 - 0.55 * sm(0.55, 1.3, slope));
  if (cover <= 0.0) return 0.0;
  return sm(0.28, 0.62, cover + 0.3 * (paperTexture(world, 190.0, uPaperSeed ^ 0x5a0f1u) - 0.5) + 0.1 * (paperTexture(world, 47.0, uPaperSeed ^ 0x5a0f2u) - 0.5));
}

// A parchment winter: a warm white-grey wash that keeps the sheet's own hue, the relief still shading it, and ink hatching on
// the slopes in proportion to their steepness, darker on the lee side, as an engraver marks snowfields. Greying the sheet toward
// its luminance read blue against the yellow parchment around it.
vec3 paperWinter(vec3 color, float height, vec2 gradient, vec2 world, float fp, out float snow) {
  float slope = length(gradient);
  snow = paperSnow(height, slope, world);
  if (snow <= 0.0) return color;
  vec3 wash = paperMix(uPaperColor, vec3(0.955, 0.948, 0.925), 0.8);
  color = paperMix(color, wash, 0.88 * snow);
  float lee = max(-(gradient.x + gradient.y) * 0.707, 0.0);
  float density = sm(0.08, 0.55, slope) * (0.45 + 0.55 * sm(0.02, 0.3, lee));
  if (density <= 0.0) return color;
  float period = max(0.5 * uPaperPeriod, 4.0);
  float line = paperHatchLine((world.x - world.y) / period, 0.1 + 0.22 * density, fp / period);
  return paperMix(color, uPaperWinterInk.rgb, 0.5 * snow * density * line);
}

// The sheet's colour, normal and height before the symbols' marks and the cavern ink. Returns the land share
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
  // Steep faces take the zone's rock tint, and banded ledges where it has them. Both are box-filtered lines or flat tints,
  // whose mean is their width: the same at every tile footprint.
  float face = sm(0.45, 0.9, length(gradient));
  if (face > 0.0 && uPaperMount.a > 0.0) {
    albedo = paperMix(albedo, uPaperMount.rgb, uPaperMount.a * face);
    if (uPaperBed > 0.0) {
      // Ledges follow the contours: the phase is the height, so the lines never shear with the slope direction.
      float z = height / uPaperBed + 0.35 * (paperTexture(world, 6.0 * uPaperBed, uPaperSeed ^ 0x1ed9eu) - 0.5);
      float line = paperHatchLine(z, 0.22, fp * (length(gradient) + 0.3) / uPaperBed);
      albedo = paperMix(albedo, uPaperLedge.rgb, uPaperLedge.a * face * line);
    }
  }
  // Intentionally differs from the old Rust bake_paper, which swapped world and gradient (no hatch where x + y > 0): parity on hatched styles differs here.
  if (uPaperHatch.w > 0.0) albedo = paperHatch(albedo, gradient, world, fp);
  // The woods' wash darkens the snow after it: winter woods read grey through the white.
  float snow = 0.0;
  if (uPaperWinterInk.w >= 0.0) albedo = paperWinter(albedo, height, surface.yz, world, fp, snow);
  if (uPaperSymbols > 0) {
    Occupation o = occAt(world);
    // The snow lying between the trees shows through the wash in proportion to its cover; the marks keep the woods legible.
    // Deep winter woods were the wash's full dark green over a white sheet. Without snow the wash is unchanged.
    if (paperWooded(o, fp)) {
      vec3 washed = paperWash(albedo, o, fp);
      // Where the marks are not painted flat (under modelled trees, past their footprint) the floor takes their mean.
      float share = uPaperSymbols == 3 ? 1.0 : uPaperSymbols == 1 ? 1.0 - paperMarkVisibility(fp) : uPaperSymbols == 2 ? 1.0 - paperScallopVisibility(fp) : 0.0;
      if (share > 0.0) washed = uPaperEngraving_stipple > 0.0 ? paperStipple(washed, world, fp, o.woods, share) : paperWoodMean(washed, o.woods, share);
      albedo = snow > 0.0 ? paperMix(washed, albedo, 0.6 * snow) : washed;
    }
  }
  return land;
}
