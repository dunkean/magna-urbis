// snow.rs: land snow accumulation, melt, drifts and ledge snow.

float snowCover(float temperature, float supply, float slope, float valley) {
  return sm(2.0, -5.0, temperature - 0.8 * valley) * sm(0.12, 0.7, supply) * (1.0 - sm(0.45, 1.25, slope));
}

float perennialSnow(float warmest, float supply, float slope) {
  return sm(2.5, -2.5, warmest) * sm(0.12, 0.7, supply) * (1.0 - sm(0.45, 1.25, slope));
}

// snow_distribution: returns (snow, thin). The ten drift, fine and ledge patterns come from one loop (one inlined pattern):
// three loops of their own cost FXC three noise copies. Each group keeps Rust's gates (window, keep, shed and share).
vec2 snowDistribution(Site site, float snow, vec2 warmTemp, float supply, float exposure, float rock, uint seed, float patchiness) {
  vec2 world = site.world;
  float fp = site.footprint;
  float valley = sm(0.0, -0.10, site.tpi), ridge = sm(0.0, 0.10, site.tpi);
  float slope = length(site.surface.gradient);
  float window = sm(0.0, 0.2, snow) * (1.0 - sm(0.85, 1.0, snow));
  float shed = sm(0.6, 1.25, slope);
  float cover = 0.0, share = 0.0;
  if (shed > 0.0) {
    float level = max(snowCover(warmTemp.y, supply, 0.0, valley), perennialSnow(warmTemp.x + 0.65 * (exposure - 0.5), supply, 0.0));
    cover = sm(0.325, 0.575, level);
    share = cover * mix(0.34, 0.12, sm(1.25, 2.8, slope)) * clamp(1.0 + 0.9 * valley - 0.6 * ridge - 0.5 * (exposure - 0.5), 0.3, 1.8);
  }
  // scale, rotation (cos, sin), weight; salts 723+i (broad), 1793+i (fine), 1841+i (ledges).
  const vec4 P[10] = vec4[10](vec4(640.0, 0.80, 0.60, 0.55), vec4(300.0, 0.31, -0.95, 0.30), vec4(140.0, -0.70, 0.71, 0.15), vec4(60.0, 0.54, 0.84, 0.044), vec4(24.0, -0.91, 0.41, 0.035), vec4(10.0, 0.28, -0.96, 0.027), vec4(4.2, -0.66, -0.75, 0.020), vec4(90.0, 0.62, 0.78, 0.75), vec4(36.0, -0.83, 0.56, 0.5), vec4(14.0, 0.17, -0.99, 0.3));
  float ragged = (0.5 + 1.25 * patchiness) * mix(0.85, 1.3, rock);
  float drift = 0.0, n = 0.0, spread = 0.0, patches = 0.0, variance = 0.0;
  for (int i = 0; i < 10 + uLoopZero; i++) {
    bool ledge = i >= 7;
    if (ledge ? share <= 0.002 : window <= 0.0) continue;
    vec4 q = P[i];
    float keep = 1.0 - sm(q.x * 0.12, q.x * 0.3, fp);
    if (i >= 3 && keep <= 0.0) continue;
    uint salt = seed + uint(i < 3 ? 723 + i : i < 7 ? 1793 + i - 3 : 1841 + i - 7);
    float v = pattern(rot(world, q.yz), q.x, fp, salt);
    if (i < 3) {
      drift += q.w * v;
    } else if (!ledge) {
      float a = q.w * ragged;
      n += a * v;
      spread += a * a * keep * keep;
    } else {
      patches += q.w * v;
      variance += q.w * q.w * keep * keep;
    }
  }
  float bend = 0.0;
  if (window > 0.0) {
    float relief = mix(0.16, 0.24, sm(0.35, 0.9, slope)) * (valley - ridge) - 0.08 * site.surface.gradient.y / max(0.2, slope) * (1.0 - sm(0.35, 0.8, slope));
    bend = (mix(0.12, 0.30, patchiness) * drift + relief + n) * window;
  }
  float cut = sqrt(max(0.015625 - 4.6 * spread, 0.0004));
  float pack = snow + bend;
  float s = sm(0.45 - cut, 0.45 + cut, pack);
  if (shed > 0.0 && share > 0.002) {
    float sd = sqrt(variance);
    float p = clamp(share, 0.001, 0.999);
    float above = 0.5 * log((1.0 - p) / p) * sd;
    float edge = 0.01 + 0.12 * sd;
    float ledges = mix(share, sm(above - edge, above + edge, patches), sd / 0.95);
    s = max(s, min(ledges * shed, cover));
  }
  return vec2(s, (1.0 - sm(0.45, 0.56, pack)) * (1.0 - sm(2.0, 12.0, fp)));
}
