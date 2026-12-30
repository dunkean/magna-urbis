// The Painted map up to the trees (pass painted-ground): grass wash and strokes, rock, beach and holdings.

struct PaintedGround {
  bool outside; // beyond the height grid: plain grass
  bool sea; // coast >= footprint: the sea wash alone (painted-compose)
  vec3 albedo;
  float height; // filtered surface height
  vec2 gradient;
  float beach;
  float edge; // holding edge distance, 1e9 when none
  float snow; // painted snow cover, for the crowns of painted-trees
  float orchard; // share of the holding occupied by fruit trees
};

// The snow of the climate's date at this height, as the land stage reckons it (landEnv.glsl environment: the year's swing,
// the zone's winter cooling and thaw, the supply), its line ragged by the washes so it reads painted rather than contoured.
float paintSnow(float height, float grade, float mottle, float bloom) {
  float t = temperature();
  float annual = t - 0.0065 * max(height, 0.0);
  float amplitude = 6.0 + 0.5 * max(10.0 - t, 0.0);
  float warm = annual + amplitude, cold = annual - amplitude - uClimateYear.x;
  float phase = 0.5 - 0.5 * cos(6.2831855 * fract(uClimateSeason.x + 0.92));
  float supply = clamp(rainfall() / max(120.0, 10.0 * (warm + cold) + 280.0), 0.0, 5.0);
  float cover = max(snowCover(mix(cold, warm, phase) + uClimateSeason.z, supply, grade, 0.0), perennialSnow(warm, supply, grade));
  return sm(0.36, 0.54, cover + 0.14 * mottle + 0.07 * bloom);
}

// Painter::grass_strokes: six stroke scales fade in and out with the footprint, then the finest wash. The stroke directions
// swing with the bloom and mottle washes: fixed, every scale laid the same parallel hatching over the whole map. The two
// finest scales and the finest wash are lighter, so close up the grass reads as brushwork, not noise.
float paintGrassStrokes(vec2 at, float bloom, float mottle, float fp) {
  float pigment = 0.0;
  float swing = 0.9 * bloom + 0.6 * mottle;
  vec2 turn = vec2(cos(swing), sin(swing));
  for (int i = 0; i < 6 + uLoopZero; i++) {
    float size = uPaintedStrokes_wavelengths[i];
    vec2 axis = rot(i == 0 ? vec2(0.93, 0.37) : i == 1 ? vec2(0.78, -0.63) : i == 2 ? vec2(0.56, 0.83) : i == 3 ? vec2(0.86, -0.51) : i == 4 ? vec2(0.74, 0.67) : vec2(0.98, 0.2), turn);
    float ratio = fp / size;
    float weight = (i == 0 ? 0.55 : i == 1 ? 0.7 * sm(0.065, 0.16, ratio) : sm(0.065, 0.16, ratio)) * (1.0 - sm(0.28, 0.54, ratio));
    if (weight <= 0.0) continue;
    float dry = paintWash(vec2(dot(at, axis) / (size * 3.2), dot(at, vec2(-axis.y, axis.x)) / size + 0.32 * bloom), paintSeed() + uPaintedStrokes_salt + uint(7 * i));
    pigment += weight * (0.053 * sm(0.12, 0.78, dry) - 0.037 * sm(0.22, 0.78, -dry));
  }
  return pigment + 0.014 * paintPigment(vec2(at.x + at.y * 0.4, at.y - at.x * 0.4), uPaintedStrokes_fineWavelength, uPaintedStrokes_fineSalt, fp);
}

// The pigment of a crop position: the Satellite's crop ramp (landHolding.glsl fieldTone, landDetail.ts CROP_TONES) laid in
// the palette's four crop pigments, turned soil, straw, gold and green. Continuous, so where filtering mixes two strips the
// paint mixes their pigments instead of jumping to an unrelated band.
vec3 paintCropPigment(float crop, float summer) {
  vec3 soil = uPaintCrops[0], straw = uPaintCrops[1], gold = uPaintCrops[2], green = uPaintCrops[3];
  vec3 c = prmix(soil, prmix(soil, straw, 0.42), sm(0.03, 0.16, crop)); // turned soil, plough, grey-brown fallow
  c = prmix(c, prmix(straw, soil, 0.08), sm(0.16, 0.23, crop)); // stubble
  c = prmix(c, prmix(straw, gold, 0.62), sm(0.27, 0.35, crop)); // wheat
  c = prmix(c, prmix(straw, gold, 0.3), sm(0.38, 0.45, crop)); // barley, paler
  c = prmix(c, gold, sm(0.48, 0.53, crop)); // rapeseed, sunflower
  c = prmix(c, prmix(gold, green, 0.5), sm(0.64, 0.71, crop)); // rye
  c = prmix(c, green, sm(0.74, 0.8, crop)); // oats
  c = prmix(c, green * vec3(0.9, 0.95, 0.9), sm(0.86, 1.0, crop)); // clover and beans, deeper
  // Out of the growing season the strips lie ploughed or in winter green (landHolding.glsl winterCrop).
  vec3 winter = prmix(prmix(soil, straw, 0.18), prmix(green, soil, 0.35), sm(0.3, 0.8, crop));
  return prmix(c, winter, 0.62 * (1.0 - summer));
}

// One painted stroke along a line at signed distance `distance`: the width swells and thins and the paint breaks as a
// loaded brush runs dry, the line wanders a little as drawn by hand. `along` is the world point the stroke is laid through.
float paintStroke(float distance, float width, float aa, vec2 along, uint salt) {
  if (abs(distance) > 1.45 * width + aa) return 0.0;
  uint seed = paintSeed() + uPaintedStrokes_plantSalt + salt;
  float wander = paintWash(along / 9.0, seed);
  float swell = paintWash(along / 3.1, seed + 1u);
  float body = paintLine(distance + 0.28 * width * wander, width * (0.78 + 0.34 * swell), aa);
  float dry = sm(-0.55, 0.2, paintWash(along / 1.35, seed + 2u) + 0.5 * swell);
  return body * mix(1.0, 0.55 + 0.45 * dry, sm(0.25, 0.6, width / aa));
}

// Painter::holdings: town and meadow tints, crop fills with plough lines, plant rows or orchard brushes, the inked parcel edge.
float paintHoldings(inout vec3 albedo, vec2 at, float texture, float fp, bool terraced, out float orchardShare) {
  orchardShare = 0.0;
  if (!mHasOccupation() || !rectContains(uOccupationRect, at)) return 1e9;
  float k[13] = occClasses(at);
  float town = k[7] + k[8];
  albedo = prmix(albedo, uPaintTown + texture, (town + k[9]) * 0.81);
  albedo = prmix(albedo, uPaintCrops[3] + 1.8 * texture, k[2] * 0.82);
  bool detail = mHasLandDetail() && rectContains(uLandDetailRect, at);
  CropSample cropSample = CropSample(0.38, 192.0, -1e9, false);
  if (detail) cropSample = sampleCrop(at, fp);
  vec2 limit = detail ? holdingLimit(at) : vec2(0.0);
  float sd = cropSample.edge;
  float distance = detail && fp < 8.0 && abs(sd) < detailEdgeRange() ? sd : 1e9;
  // The holding's outer limit takes a full brush of ink, the edges between its strips a lighter one: the strips stay
  // readable as bands of one field instead of a grid of equal boxes.
  float outer = detail ? 1.0 - sm(0.55, 0.95, limit.x) : 1.0;
  float aa = max(fp * 0.55, 0.26);
  float edge = distance < 1e8 ? paintStroke(distance, rmix(0.42, 0.75, outer), aa, at, 21u) * rmix(0.55, 1.0, outer) * (1.0 - sm(4.0, 8.0, fp)) : 0.0;
  float cultivated = k[1] + k[4] + k[5];
  // Within reach of a holding texel the holding is painted to its polygon limit even where the class texels hold no
  // cultivated class (a lane's cells), as on Satellite (occupation.glsl occPaint).
  bool reached = detail && limit.y > -detailEdgeRange();
  if (cultivated < 0.001 && !reached) {
    albedo = prmix(albedo, uPaintFieldInk, edge * 0.83);
    return distance;
  }
  float crop = cropSample.tone;
  float orchard = cultivated >= 0.001 ? k[4] / cultivated : cultivatedAround(at).y;
  float summer = uPaintRows.w;
  vec3 pigment = paintCropPigment(crop, summer);
  vec3 fill = prmix(pigment, uPaintOrchard, orchard);
  // Wet in wet: a little of the grass wash under it, so the fields sit in the same paint as the meadows around them.
  fill = prmix(fill, albedo, 0.1);
  float spacingBase = uPaintRows.x;
  vec2 acrossRows = cropAcross(cropSample);
  float s = -acrossRows.x, c = acrossRows.y;
  // Brush strokes laid along the rows, two widths fading in and out with the footprint: close up the strip reads as one
  // drag of a loaded brush, from afar as a slightly streaked band.
  for (int i = 0; i < 2 + uLoopZero; i++) {
    if (terraced) break;
    float width = spacingBase * (i == 0 ? 0.9 : 4.2);
    float seen = (i == 0 ? 1.0 : sm(0.04, 0.12, fp / width)) * (1.0 - sm(0.35, 0.8, fp / width));
    if (seen <= 0.0) continue;
    vec2 local = vec2(dot(at, vec2(c, s)) / (width * 7.0), dot(at, acrossRows) / width);
    float streak = paintWash(local, paintSeed() + uPaintedStrokes_plantSalt + uint(31 + 7 * i));
    fill *= 1.0 + seen * (1.0 - orchard) * (i == 0 ? 0.055 : 0.04) * streak;
  }
  // A single, broken pen line per broad furrow at settlement scale.
  if (!terraced && orchard < 1.0) {
    float stepM = spacingBase * 1.42;
    float phase = dot(at, acrossRows) / stepM + 0.08 * texture;
    float hair = paintLine((phase - pround(phase)) * stepM, 0.52, aa);
    float keep = sm(0.28, 1.05, fp) * (1.0 - sm(2.5, 5.2, fp));
    fill = prmix(fill, uPaintFieldInk, hair * (1.0 - orchard) * keep * 0.46);
  }
  float fade = terraced ? 0.0 : 1.0 - sm(0.18, 0.86, fp / spacingBase);
  // Furrows on the turned soil, plough and fallow; plant rows from the stubble on (rows follow crop position, not pigment).
  float plough = (1.0 - sm(0.17, 0.2, crop)) * 0.42 * (1.0 - orchard);
  float plants = (1.0 - orchard) * sm(0.25, 0.29, crop);
  if (fade > 0.0 && (plough > 0.0 || plants > 0.0)) {
    float spacing = spacingBase * rmix(0.58, 0.54, orchard);
    float across = dot(at, acrossRows) / spacing;
    float row = across - pround(across);
    if (plough > 0.0) {
      float furrow = paintLine(row * spacing, 0.1 * spacing, max(fp * 0.5, 0.02 * spacing));
      fill = prmix(fill, prmix(uPaintFieldInk, uPaintCrops[0] * 0.62, 0.45), plough * fade * furrow);
    }
    if (plants > 0.0) {
      float along = dot(at, vec2(c, s)) / (0.78 * spacing) + 0.5 * pround(across);
      uint seed = fhash(ivec3(int(pround(across)), int(pround(along)), 0), paintSeed() + uPaintedStrokes_plantSalt);
      vec4 v = vec4(uvec4(seed, seed >> 8, seed >> 16, seed >> 24) & 255u) / 255.0;
      float x = row + (v.x - 0.5) * 0.16, y = along - pround(along) + (v.y - 0.5) * 0.28;
      float radius = 1.08 * rmix(0.18, 0.24, v.z);
      float feather = clamp(0.6 * fp / spacing, 0.025, 0.16);
      float wash = plants * fade * rmix(0.82, 1.0, v.w);
      // Soft dabs drawn out along each row; grain and yellow crops ripen in their own pigment.
      vec3 leaf = prmix(prmix(uPaintCrowns[0], uPaintCrowns[1], v.w * 0.74), pigment * 0.82, 0.6 * (1.0 - sm(0.62, 0.74, crop)) * summer);
      float dab = 1.0 - sm(max(1.0 - feather / radius, 0.0), 1.0 + feather / radius, length(vec2(x / radius, y / (radius * rmix(1.9, 2.6, v.z)))));
      fill = prmix(fill, leaf * rmix(0.8, 1.0, sm(-radius, radius, x + 0.4 * y)), wash * dab * 0.85);
    }
  }
  // The polygon limit under the built share, as on Satellite (occupation.glsl occPaint): beside a farmstead too.
  float cover = detail ? min(holdingCoverage(at, fp, limit), 1.0 - town) : cultivated;
  orchardShare = orchard * cover;
  albedo = prmix(albedo, fill + texture, cover);
  albedo = prmix(albedo, uPaintFieldInk, edge * 0.83);
  return distance;
}

// Rock as painted: facets, then beds that follow the contours (the phase is the height, as landGround.glsl's
// ledges). Past its footprint a bed gives its mean warm share (0.35), so far and near rock keep one colour.
vec3 paintRock(vec2 at, float fp, float height, float grade, float bloom, float mottle) {
  float humid = rainfall() / max(20.0 * temperature() + 280.0, 120.0);
  float arid = 1.0 - sm(0.3, 0.75, humid);
  float frost = 1.0 - sm(2.0, 10.0, temperature() - 0.0065 * max(height, 0.0));
  // Facets from the ground's own pigments: no extra noise in this pass (its cold FXC compile is the limit).
  vec3 stone = uPaintStone * (1.0 + 0.07 * (sm(-0.1, 0.1, mottle - 0.6 * bloom) - 0.5) + 0.06 * mottle);
  float face = sm(0.35, 0.9, grade) * (0.3 + 0.7 * arid) * (1.0 - 0.5 * frost);
  if (face <= 0.01) return stone;
  // A thick inked bed, its tone and warm share; a thin bed adds tone only.
  float z = height / uPaintedRock_bedThick + 0.35 * mottle + 0.25 * bloom;
  float keep = 1.0 - sm(0.125, 0.25, fp * (grade + 0.3) / (0.55 * uPaintedRock_bedThick));
  float bedTone = float(fhash(ivec3(int(floor(z)), 0, 0), paintSeed() + uPaintedRock_salt) & 255u) / 255.0 - 0.5;
  float thin = height / uPaintedRock_bedThin + 0.35 * mottle;
  float thinKeep = 1.0 - sm(0.125, 0.25, fp * (grade + 0.3) / (0.55 * uPaintedRock_bedThin));
  float tone = keep * bedTone + 0.6 * thinKeep * (float(fhash(ivec3(int(floor(thin)), 1, 0), paintSeed() + uPaintedRock_salt) & 255u) / 255.0 - 0.5);
  float ink = keep * paintLine((fract(z + 0.5) - 0.5) * uPaintedRock_bedThick / max(grade, 0.3), 0.35, max(fp * 0.55, 0.26));
  float warm = mix(0.35, sm(-0.1, 0.4, bedTone), keep);
  stone *= 1.0 + 0.22 * face * tone;
  // The only orange of the rock: arid beds.
  stone = prmix(stone, uPaintStrata, 0.55 * face * arid * warm);
  return prmix(stone, uPaintFieldInk, 0.3 * face * ink * (1.0 - sm(4.0, 8.0, fp)));
}

PaintedGround paintedGround(vec2 at, float fp) {
  PaintedGround g = PaintedGround(false, false, uPaintGrass, 0.0, vec2(0.0), 0.0, 1e9, 0.0, 0.0);
  if (!mHeightContains(at)) {
    g.outside = true;
    return g;
  }
  float coast = uPaintFlora.w > 0.0 && mHasCoast() ? mCoast(at) : -1e30;
  if (coast >= fp) {
    g.sea = true;
    return g;
  }
  vec3 surface = mHeightFiltered(at, mHeightLodOf(fp));
  float grade = length(surface.yz);
  float bloom = paintBloom(at, fp), mottle = paintMottle(at, bloom, fp);
  float grain = uPaintShape.x * paintGrain(at, fp);
  // The season's herb tint (the climate zone's calendar) over the summer-to-dry grass of the date.
  vec3 green = prmix(uPaintDryGrass, uPaintGrass, 0.48 + 0.44 * uPaintRows.w) * prmix(vec3(1.0), uPaintHerb, 0.8);
  vec3 grass = prmix(green, uPaintMoss, sm(-0.15, 0.65, -mottle + 0.31 * bloom) * 0.76);
  // Lay a warm wash on the shoulders of the hills and pool umber
  // on the steeper slopes. Follow the actual relief, keeping the brush
  // edges in map metres as the viewer changes pitch.
  float stain = sm(-0.45, 0.52, mottle + 0.57 * bloom);
  float exposed = sm(0.11, 0.56, grade * (1.0 + 0.38 * mottle) + 0.074 * bloom);
  vec3 rock = paintRock(at, fp, surface.x, grade, bloom, mottle);
  rock = prmix(rock, uPaintStone * vec3(0.72, 0.65, 0.69), 0.53 * (1.0 - stain));
  vec3 wash = grass * (0.89 + 0.25 * stain);
  wash = prmix(wash, uPaintSand, 0.31 * sm(0.22, 0.75, bloom + 0.31 * mottle));
  float edge = sm(0.34, 0.54, exposed) * (1.0 - sm(0.54, 0.70, exposed));
  g.albedo = prmix(wash, rock, exposed * 0.96) * (1.0 - 0.08 * edge)
    + (0.037 * bloom + grain + paintGrassStrokes(at, bloom, mottle, fp));
  g.height = surface.x;
  g.gradient = surface.yz;
  float width = uPaintShape.y * (0.92 + 0.58 * mottle + 0.19 * bloom);
  g.beach = coast > -1e29 ? max(beachAt(at), (1.0 - sm(0.32 * width, width + fp * 0.5, -coast)) * (1.0 - sm(0.13, 0.37, grade))) : 0.0;
  // The refined land-use class (vine rows, olive dots, paddy bunds...) over its parent's paint (landClass.glsl).
  float inside;
  int lc = g.beach < 0.98 && mHasOccupation() && rectContains(uOccupationRect, at) ? mLandClass(at, inside) : 0;
  if (g.beach < 0.98) g.edge = paintHoldings(g.albedo, at, grain + bloom * 0.012, fp, terraceClass(lc) || paddyClass(lc), g.orchard);
  if (lc > 0) g.albedo = landClassPaint(lc, inside, at, fp, uPaintRows.w, uPaintDryGrass, g.albedo, landClassShare(lc, occClasses(at)) * (1.0 - g.beach), 1.0, g.edge);
  // Snow lies over the ground and the strips; the field limits stay inked through it, as on a winter sheet.
  g.snow = paintSnow(g.height, grade, mottle, bloom) * (1.0 - g.beach);
  if (g.snow > 0.0) {
    g.albedo = prmix(g.albedo, PAINT_SNOW + (0.016 * bloom + 0.24 * grain), 0.94 * g.snow);
    if (g.edge < 1e8) g.albedo = prmix(g.albedo, uPaintFieldInk, 0.45 * g.snow * paintLine(g.edge, 0.7, max(fp * 0.55, 0.26)) * (1.0 - sm(4.0, 8.0, fp)));
  }
  return g;
}
