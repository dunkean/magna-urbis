// occupation.rs holding_position + holding: crop holdings on the land-detail raster, as their own pass ("land-holding").

vec3 fieldTone(float crop, float green, float date) {
  const float AT[10] = float[10](0.0, 0.07, 0.14, 0.21, 0.32, 0.43, 0.70, 0.79, 0.89, 1.0);
  const vec3 RAMP[10] = vec3[10](vec3(0.31, 0.25, 0.19), vec3(0.39, 0.32, 0.24), vec3(0.44, 0.40, 0.31), vec3(0.55, 0.49, 0.36), vec3(0.0), vec3(0.53, 0.51, 0.32), vec3(0.45, 0.47, 0.34), vec3(0.40, 0.45, 0.25), vec3(0.33, 0.44, 0.22), vec3(0.31, 0.39, 0.21));
  float ripe = sm(0.42, 0.5, date) * (1.0 - sm(0.62, 0.68, date));
  vec3 wheat = mix(vec3(0.58, 0.51, 0.32), vec3(0.60, 0.54, 0.37), ripe);
  vec3 color = RAMP[9];
  for (int i = 0; i < 9 + uLoopZero; i++) {
    if (crop < AT[i + 1]) {
      color = mix(i == 4 ? wheat : RAMP[i], i == 3 ? wheat : RAMP[i + 1], (crop - AT[i]) / (AT[i + 1] - AT[i]));
      break;
    }
  }
  return mix(winterCrop(crop), color, green);
}

vec3 yellowCrop(float crop, float date) {
  // Rapeseed then sunflower phenology: (start, end) dates and the colour reached.
  const vec2 AT[9] = vec2[9](vec2(0.12, 0.22), vec2(0.28, 0.32), vec2(0.40, 0.45), vec2(0.58, 0.63), vec2(0.78, 0.88), vec2(0.30, 0.40), vec2(0.45, 0.50), vec2(0.60, 0.66), vec2(0.76, 0.84));
  const vec3 TO[9] = vec3[9](vec3(0.33, 0.42, 0.21), vec3(0.58, 0.57, 0.31), vec3(0.47, 0.46, 0.29), vec3(0.55, 0.49, 0.36), vec3(0.28, 0.32, 0.20), vec3(0.35, 0.42, 0.23), vec3(0.53, 0.50, 0.31), vec3(0.37, 0.33, 0.24), vec3(0.42, 0.36, 0.27));
  vec3 rape = vec3(0.28, 0.32, 0.20), sun = vec3(0.35, 0.29, 0.21);
  for (int i = 0; i < 5 + uLoopZero; i++) rape = mix(rape, TO[i], sm(AT[i].x, AT[i].y, date));
  for (int i = 5; i < 9 + uLoopZero; i++) sun = mix(sun, TO[i], sm(AT[i].x, AT[i].y, date));
  return mix(rape, sun, sm(0.555, 0.585, crop));
}

Holding holding(OccSite site, float green, vec3 bare, float dry) {
  vec2 world = site.world;
  float fp = site.footprint;
  float cell = byteCell(uLandDetail, uLandDetailRect);
  float sd = edgeDistance(world);
  vec2 at = world;
  if (fp < cell * 2.0 && abs(sd) < cell * 1.2) {
    vec2 grad = vec2(0.0);
    for (int i = 0; i < 3 + uLoopZero; i++) {
      vec2 dir = i == 0 ? vec2(0.0, 1.0) : vec2(i == 1 ? -0.8660254 : 0.8660254, -0.5);
      grad += mLandDetailLevel(world + dir * cell * 0.5, 0).a * dir;
    }
    float magnitude = length(grad);
    if (magnitude * 4.0 * detailEdgeRange() / (1.5 * cell) > 0.5) at = world + grad / magnitude * (cell * 1.2 - sd);
  }
  float edge = max(sd, 0.0);
  float lod = max(log2(fp / cell), 0.0);
  vec4 t = mLandDetailSample(at, lod);
  Holding h = Holding(mix(bare, vec3(0.39, 0.36, 0.22), 0.5), 0.94, vec2(0.0), false, 0.0, edge);
  if (t.a <= 0.0) return h;
  float cropByte = t.r;
  h.hasCrop = true;
  h.crop = cropByte;
  uint salt = site.seed + 977u;
  float patchy = noise3(vec3(world / 70.0, cropByte * 23.0), salt);
  float soil = noise3(vec3(world / 23.0, cropByte * 23.0), salt + 1u);
  float crop = clamp(cropByte + patchy * 0.012, 0.0, 1.0);
  vec3 color = mix(fieldTone(crop, green, site.date), fieldDry(crop, green, bare), dry);
  float yellow = sm(0.45, 0.52, crop) * (1.0 - sm(0.62, 0.69, crop));
  if (yellow > 0.0) color = mix(color, yellowCrop(crop, site.date), yellow);
  float mottle = sm(0.25, 0.9, 0.5 + 0.5 * sin(cropByte * 157.0 + 1.3));
  color *= 1.0 + mottle * (0.025 * patchy + 0.02 * soil);
  float ridge = (1.0 - sm(2.4, 5.0, fp)) * (1.0 - sm(0.16, 0.24, crop)) * sm(0.35, 0.75, 0.5 + 0.5 * sin(cropByte * 97.0 + 0.4));
  float row = 1.0 - sm(0.35, 0.95, fp);
  if (ridge > 0.0 || row > 0.0) {
    float angle = 0.5 * atan(t.b * 2.0 - 1.0, t.g * 2.0 - 1.0);
    vec2 across = vec2(-sin(angle), cos(angle));
    float u = dot(world, across);
    float phase = u * 6.2831855 / 10.0;
    color *= 1.0 + 0.018 * cos(phase) * ridge;
    float slope = -sin(phase) * 0.04 * ridge;
    if (row > 0.0) {
      float v = dot(world, vec2(across.y, -across.x));
      float wander = noise3(vec3(v / 70.0, u / 240.0, 0.0), salt + 2u) * 3.0;
      float rp = (u + wander * 0.2) * 3.3069;
      float grain = noise3(vec3(u * 2.4, v * 0.35, 0.0), salt + 3u);
      color *= 1.0 + row * (0.06 * cos(rp) + 0.05 * grain);
      slope -= sin(rp) * 0.14 * row;
    }
    h.slope = across * slope;
  }
  float speck = 1.0 - sm(0.25, 0.7, fp);
  if (speck > 0.0) color *= 1.0 + speck * 0.05 * surf(world, 1.0 / 1.7, salt + 4u);
  float close = 1.0 - sm(0.7, 2.6, fp);
  if (close > 0.0) {
    float balk = close * sm(-0.15, 0.35, patchy) * (1.0 - sm(0.12, 0.55, edge + 0.15 * soil));
    color = mix(color, mix(vec3(0.33, 0.31, 0.21), vec3(0.32, 0.38, 0.22), green) * (1.0 + 0.08 * patchy), balk * 0.45);
    h.roughness = mix(0.94, 0.86, balk);
  }
  float limit = (1.0 - sm(0.0, max(fp * 0.8, 1.2), edge)) * (1.0 - close) * (1.0 - sm(14.0, 40.0, fp));
  if (limit > 0.0) {
    float contrast = sm(0.04, 0.15, abs(mLandDetailSample(world, lod + 1.5).r - cropByte));
    color *= 1.0 - 0.1 * limit * contrast * sm(-0.3, 0.3, soil + 0.5 * patchy);
  }
  h.color = color;
  return h;
}

// The holding of this pixel, with the OccSite and colour inputs occupation.rs paint() would pass it.
Holding landHolding(vec2 world, LandGround g) {
  Holding none = Holding(vec3(0.0), 0.94, vec2(0.0), false, 0.0, 0.0);
  if (!g.inside || !mHasForestField() || !mHasLandDetail() || !rectContains(uLandDetailRect, world)) return none;
  float T = temperature(), R = rainfall();
  OccSite site = OccSite(world, bakeFootprint(), landSeed(), uClimateSeason.x, R / max(20.0 * T + 280.0, 120.0), g.wet, g.snow, g.flr, g.micro, g.groundGradient);
  float dry = (1.0 - sm(0.8, 2.0, site.humidity)) * (1.0 - site.wet);
  return holding(site, 0.5 - 0.5 * cos(site.date * 6.2831855), g.open / clamp(site.micro, 0.35, 1.65), dry);
}
