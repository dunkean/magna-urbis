// water/recipe.rs WaterLook (Multiscale, Painted) and RiverWidth for the water passes, as uniforms. Kind 0 is Satellite's
// zoned water (no authored look): every hook then keeps C's physical path.
uniform int uWaterLookKind; // 0 none, 1 Multiscale, 2 Painted
uniform int uWaterLookStops; // WaterRamp stop count (2..8)
uniform vec4 uWaterLookRamp[8]; // stop position, rgb
uniform vec4 uWaterLookRiver; // Painted river rgb, WaterRamp band_fraction
uniform vec4 uWaterLookDry; // RiverInks dry rgb, Multiscale lake_ice (< 0 = none)
uniform vec3 uWaterLookBed;
uniform vec3 uWaterLookIce;
uniform vec3 uWaterLookIceLine;

// WaterRamp::sample over the map width.
vec3 waterLookRamp(float distance) {
  float position = max(distance, 0.0) / max(uWaterMapWidth * uWaterLookRiver.w, 1e-30);
  for (int i = 1; i < 8 + uLoopZero; i++) {
    if (i >= uWaterLookStops) break;
    vec4 a = uWaterLookRamp[i - 1], b = uWaterLookRamp[i];
    if (position <= b.x) return mix(a.yzw, b.yzw, sm(a.x, b.x, position));
  }
  return uWaterLookRamp[max(uWaterLookStops - 1, 0)].yzw;
}

// Water::authored_pigment. kind: 0 sea, 1 lake, 2 river (C's composition kinds).
vec3 waterLookPigment(int kind, float bank, float light, LandSite s) {
  if (uWaterLookKind == 2) {
    float luma = max(dot(uWaterFresh.rgb, vec3(0.2126, 0.7152, 0.0722)), 0.05);
    vec3 color = kind == 2 ? uWaterLookRiver.rgb * (1.0 + 0.24 * light) : waterLookRamp(bank);
    return color * mix(vec3(1.0), uWaterFresh.rgb / luma, 0.3 * uWaterFresh.a);
  }
  float depthPx = bank / s.footprint;
  float shelf = 1.0 - sm(0.0, 3.0, depthPx), rim = sm(0.2, 0.9, depthPx) * (1.0 - sm(1.2, 2.4, depthPx));
  vec3 color = waterLookRamp(kind == 0 ? bank : 0.85 * bank);
  color = mix(color, vec3(0.16, 0.33, 0.32), shelf * 0.30);
  color = mix(color, vec3(0.40, 0.55, 0.52), rim * 0.18);
  return color * (1.0 + 0.06 * pattern(s.world, 170.0, s.footprint, waterSeed() + 821u));
}

// The authored fresh pigment as the composition applies it: Multiscale adds the seasonal palette and the foam.
vec3 waterLookFresh(int kind, float bank, float light, float foam, LandSite s) {
  vec3 pigment = waterLookPigment(kind, bank, light, s);
  if (uWaterLookKind == 1) pigment = mix(mix(pigment, uWaterFresh.rgb, uWaterFresh.a), vec3(0.63, 0.74, 0.75), 0.34 * foam);
  return pigment;
}

// The sea distance the authored sea pigment ramps over (Water::sea_color shore()).
float waterLookShore(LandSite s) {
  float depth = max(-s.height, 0.0);
  return mHasCoast() ? max(mCoast(s.world), 0.0) : depth / max(length(s.gradient), 0.004);
}

// Water::bed_ink: the look's bed ink, else the palette bed.
vec3 waterLookBedInk() {
  return uWaterLookKind > 0 ? uWaterLookBed : uWaterBed;
}
