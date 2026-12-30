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

// Long harvesting passes inside a holding. Derive their frame from its
// unfiltered angle alone: the crop tone varies within a strip and across
// mips. Neither that nor a change of tile may move a row by a metre.
vec3 fieldBands(vec3 color, vec2 world, vec2 across, float angleByte, float grain, float date, float fp, float edge, uint seed) {
  uint frame = fhash(ivec3(int(angleByte), 491, 0), seed);
  vec3 r = vec3(uvec3(frame, frame >> 8, frame >> 16) & 255u) / 255.0;
  float width = 12.0 + 15.0 * r.x;
  float visible = 1.0 - sm(0.23, 0.88, fp / width);
  if (visible <= 0.0) return color;
  float along = dot(world, vec2(across.y, -across.x));
  float bend = (1.4 + 4.2 * r.y) * sin(along * 0.009 + 6.283185 * r.z);
  float u = (dot(world, across) + bend) / width + r.y;
  // Blend neighbours at their actual common boundary. A broad band is
  // still readable after its narrow division has fallen below a pixel.
  float boundary = floor(u + 0.5);
  float d = (u - boundary) * width;
  float aa = max(0.34, 0.55 * fp);
  uint pair = fhash(ivec3(int(boundary), 492, 0), frame);
  uint prev = fhash(ivec3(int(boundary) - 1, 492, 0), frame);
  float tone = mix(float(prev & 255u), float(pair & 255u), sm(-aa, aa, d)) / 255.0;
  float seam = (1.0 - sm(0.0, 0.49 + aa, abs(d))) * min(1.0, 0.62 / aa);
  float growing = sm(0.15, 0.37, date) * (1.0 - sm(0.64, 0.72, date));
  float strength = visible * sm(0.2, 1.65 + 0.35 * fp, edge);
  float contrast = mix(0.105, 0.22, grain * growing) * (0.65 + 0.55 * r.z);
  vec3 strip = color * (1.0 + contrast * (tone - 0.5) - 0.086 * seam);
  // In some cereal fields a delayed strip stays olive among the straw.
  float late = (1.0 - sm(0.04, 0.23, tone)) * grain * growing * sm(0.39, 0.51, date);
  strip = mix(strip, vec3(0.415, 0.45, 0.255), 0.46 * late);
  return mix(color, strip, strength);
}

Holding holding(OccSite site, float green, vec3 bare, float dry) {
  vec2 world = site.world;
  float fp = site.footprint;
  CropSample cropSample = sampleCrop(world, fp);
  float sd = cropSample.edge;
  float edge = max(sd, 0.0);
  Holding h = Holding(mix(bare, vec3(0.39, 0.36, 0.22), 0.5), 0.94, vec2(0.0), false, 0.0, sd);
  if (!cropSample.present) return h;
  float cropByte = cropSample.tone;
  h.hasCrop = true;
  h.crop = cropByte;
  uint salt = site.seed + 977u;
  // Noise may change the light on a crop, never which crop occupies the plot.
  float crop = cropByte;
  // Same climatic shift as the raised ears in world/groundCover.ts.
  float date = site.date - 0.062 * uClimateSeason.w - 0.036 * sm(2.0, 12.0, uClimateYear.x);
  float inside;
  int landClass = mLandClass(world, inside);
  vec3 field = fieldTone(crop, green, site.date);
  // Wheat and barley, then rye and oats, on either side of the oilseeds.
  float grain = sm(0.24, 0.30, crop) * (1.0 - sm(0.43, 0.51, crop) + sm(0.62, 0.70, crop) - sm(0.79, 0.87, crop));
  if (landClass == 0) {
    float gold = sm(0.40, 0.51, date);
    vec3 stalk = mix(vec3(0.395, 0.452, 0.251), vec3(0.675, 0.607, 0.407), gold);
    stalk = mix(stalk, vec3(0.548, 0.475, 0.336), sm(0.62, 0.69, date));
    field = mix(field, stalk, grain * green * (0.79 - 0.39 * sm(0.43, 0.70, crop)));
    field = mix(field, vec3(0.428, 0.337, 0.266), 0.38 * (1.0 - sm(0.07, 0.19, crop)));
  }
  vec3 color = mix(field, fieldDry(crop, green, bare), dry);
  float yellow = sm(0.45, 0.52, crop) * (1.0 - sm(0.62, 0.69, crop));
  if (yellow > 0.0) color = mix(color, yellowCrop(crop, landClass == 0 ? date : site.date), yellow);
  float ridge = (1.0 - sm(2.4, 5.0, fp)) * (1.0 - sm(0.16, 0.24, crop)) * sm(0.35, 0.75, 0.5 + 0.5 * sin(cropByte * 97.0 + 0.4));
  float row = 1.0 - sm(0.35, 0.95, fp);
  // Cereal furrows would cross contour walls and ripple flooded rice beds.
  if (fp < 24.0 && !terraceClass(landClass) && !paddyClass(landClass)) {
    vec2 across = cropAcross(cropSample);
    if (landClass == 0) color = fieldBands(color, world, across, cropSample.angleByte, grain, date, fp, edge, salt);
    float u = dot(world, across);
    float phase = u * 6.2831855 / 10.0;
    color *= 1.0 + 0.018 * cos(phase) * ridge;
    float slope = -sin(phase) * 0.04 * ridge;
    if (row > 0.0) {
      float rp = u * 3.3069;
      color *= 1.0 + row * 0.06 * cos(rp);
      slope -= sin(rp) * 0.14 * row;
    }
    h.slope = across * slope;
  }
  float speck = 1.0 - sm(0.25, 0.7, fp);
  if (speck > 0.0) color *= 1.0 + speck * 0.016 * surf(world, 1.0 / 1.7, salt + 4u);
  // Both 3D fields belong to the margins alone. Each axis of noise3
  // contributes at most 0.5 before scaling: the nearer lattice plane
  // carries the larger interpolation weight. Thus |noise3| <= 7.875.
  float close = 0.0, limit = 0.0, outer = 0.0;
  float aa = max(0.29, 0.55 * fp);
  bool margin = false;
  if (landClass != 0) {
    close = 1.0 - sm(0.7, 2.6, fp);
    limit = (1.0 - sm(0.0, max(fp * 0.8, 1.2), edge)) * (1.0 - close) * (1.0 - sm(14.0, 40.0, fp));
    margin = (close > 0.0 && edge < 2.0) || limit > 0.0;
  } else if (fp < 36.0) {
    // At a junction the unsigned distance can miss a sub-cell headland
    // between adjacent plots. Filter the soil line at the precision of
    // the parcel grid even when the camera resolves individual furrows.
    // Keep fine parcels and authored classes at their original precision.
    float cell = byteCell(uLandDetail, uLandDetailRect);
    aa = max(aa, 0.6 * cell * sm(1.0, 3.0, cell));
    outer = (2.0 * mLandDetailLevel(world, 0).b - 1.0) * detailEdgeRange();
    margin = outer < 4.0 + aa;
  }
  float patchy = 0.0, soil = 0.0;
  if (margin) {
    patchy = noise3(vec3(world / 70.0, cropByte * 23.0), salt);
    soil = noise3(vec3(world / 23.0, cropByte * 23.0), salt + 1u);
  }
  if (landClass != 0) {
    // Keep the existing parcel margins beneath authored class marks.
    if (close > 0.0) {
      float balk = close * sm(-0.15, 0.35, patchy) * (1.0 - sm(0.12, 0.55, edge + 0.15 * soil));
      color = mix(color, mix(vec3(0.33, 0.31, 0.21), vec3(0.32, 0.38, 0.22), green) * (1.0 + 0.08 * patchy), balk * 0.45);
      h.roughness = mix(0.94, 0.86, balk);
    }
    if (limit > 0.0) {
      float lod = max(log2(fp / byteCell(uLandDetail, uLandDetailRect)), 0.0);
      float contrast = sm(0.04, 0.15, abs(mLandDetailSample(world, lod + 1.5).r - cropByte));
      color *= 1.0 - 0.1 * limit * contrast * sm(-0.3, 0.3, soil + 0.5 * patchy);
    }
  } else if (fp < 36.0) {
    // Narrow soil line between strips. A wider unploughed margin only
    // follows the outer parcel limit (blue), never the internal strips.
    float fade = 1.0 - sm(12.0, 36.0, fp);
    float earth = (1.0 - sm(0.04, 0.42 + aa, edge)) * min(1.0, 0.72 / aa) * fade;
    float width = 1.55 + 0.28 * patchy;
    float verge = (1.0 - sm(width - aa, width + aa, outer)) * min(1.0, width / aa) * fade;
    vec3 grass = mix(vec3(0.382, 0.336, 0.228), vec3(0.335, 0.399, 0.222), green * (1.0 - dry));
    color = mix(color, grass * (1.0 + 0.047 * soil), 0.77 * verge);
    color = mix(color, vec3(0.34, 0.277, 0.192), 0.48 * earth);
    h.roughness = mix(0.94, 0.86, max(verge, earth));
  }
  if (paddyClass(landClass)) {
    float flood = sm(0.08, 0.19, date) * (1.0 - sm(0.49, 0.66, date));
    h.roughness = mix(h.roughness, 0.43, flood * (1.0 - 0.74 * sm(0.16, 0.45, date)));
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
