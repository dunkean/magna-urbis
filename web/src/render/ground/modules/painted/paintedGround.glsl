// painted_map.rs Painter::sample up to the trees (pass painted-ground): grass wash and strokes, rock, beach and holdings.

struct PaintedGround {
  bool outside; // beyond the height grid: plain grass
  bool sea; // coast >= footprint: the sea wash alone (painted-compose)
  vec3 albedo;
  float height; // filtered surface height
  vec2 gradient;
  float beach;
  float edge; // holding edge distance, 1e9 when none
  float snow; // painted snow cover, for the crowns of painted-trees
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

// Painter::holdings: town and meadow tints, crop fills with plough lines, plant rows or orchard brushes, the inked parcel edge.
float paintHoldings(inout vec3 albedo, vec2 at, float texture, float fp) {
  if (!mHasOccupation() || !rectContains(uOccupationRect, at)) return 1e9;
  float k[13] = occClasses(at);
  float town = k[7] + k[8];
  albedo = prmix(albedo, uPaintTown + texture, (town + k[9]) * 0.81);
  albedo = prmix(albedo, uPaintCrops[3] + 1.8 * texture, k[2] * 0.82);
  bool detail = mHasLandDetail() && rectContains(uLandDetailRect, at);
  vec3 strip = detail ? holdingEdge(at, fp) : vec3(-1e9, 0.0, 0.0);
  float sd = strip.x;
  float distance = detail && fp < 8.0 && abs(sd) < detailEdgeRange() ? sd : 1e9;
  float edge = distance < 1e8 ? paintLine(distance, 0.7, max(fp * 0.55, 0.26)) * (1.0 - sm(4.0, 8.0, fp)) : 0.0;
  float cultivated = k[1] + k[4] + k[5];
  if (cultivated < 0.001) {
    albedo = prmix(albedo, uPaintFieldInk, edge * 0.83);
    return distance;
  }
  vec4 d = detail ? holdingDetail(at, fp, strip) : vec4(0.38, 0.5, 1.0, 0.0);
  float crop = d.x;
  int index = int(step(0.19, crop) + step(0.48, crop) + step(0.71, crop));
  float orchard = k[4] / cultivated;
  vec3 fill = prmix(index == 0 ? uPaintCrops[0] : index == 1 ? uPaintCrops[1] : index == 2 ? uPaintCrops[2] : uPaintCrops[3], uPaintOrchard, orchard);
  // Out of the growing season the strips lie ploughed or in winter green: toward the turned soil and the green crop.
  fill = prmix(fill, prmix(uPaintCrops[0], uPaintCrops[3], 0.35 + 0.3 * step(0.5, fract(crop * 13.7))), 0.55 * (1.0 - uPaintRows.w) * (1.0 - orchard));
  float spacingBase = uPaintRows.x;
  float fade = 1.0 - sm(0.18, 0.86, fp / spacingBase);
  // The retained crop ramp groups wheat and barley with stubble in the light band: rows follow crop position, not colour index.
  float plough = index == 0 ? 0.46 * (1.0 - orchard) : 0.0;
  float plants = orchard + (1.0 - orchard) * sm(0.25, 0.29, crop);
  if (uPaintModelledTrees && orchard > 0.0) plants = 0.0;
  if (fade > 0.0 && (plough > 0.0 || plants > 0.0)) {
    float angle = 0.5 * atan(2.0 * d.z - 1.0, 2.0 * d.y - 1.0);
    float s = sin(angle), c = cos(angle);
    float spacing = spacingBase * rmix(0.58, 0.54, orchard);
    float across = dot(at, vec2(-s, c)) / spacing;
    float row = across - pround(across);
    fill = prmix(fill, uPaintFieldInk, plough * fade * (1.0 - sm(0.045, 0.15, abs(row))));
    if (plants > 0.0) {
      float along = dot(at, vec2(c, s)) / (0.78 * spacing) + 0.5 * pround(across);
      uint seed = fhash(ivec3(int(pround(across)), int(pround(along)), 0), paintSeed() + uPaintedStrokes_plantSalt);
      vec4 v = vec4(uvec4(seed, seed >> 8, seed >> 16, seed >> 24) & 255u) / 255.0;
      float x = row + (v.x - 0.5) * 0.16, y = along - pround(along) + (v.y - 0.5) * 0.28;
      float radius = 1.08 * (rmix(0.18, 0.24, v.z) + 0.03 * orchard);
      float feather = clamp(0.6 * fp / spacing, 0.025, 0.16);
      float wash = plants * fade * rmix(0.82, 1.0, v.w);
      if (orchard > 0.0) {
        // Orchard crowns are brushes in world axes, so the shared sun lights and shadows them whatever the row direction.
        float metres = radius * spacing;
        vec2 acrossAlong = vec2(x * spacing, y * 0.78 * spacing);
        vec2 local = vec2(c * acrossAlong.y - s * acrossAlong.x, s * acrossAlong.y + c * acrossAlong.x) / metres;
        Brush brush = paintPick(3, 0.0, seed);
        int level = paintLevel(brush, metres, fp);
        float retained = vegRetained(brush.sheds, paintFraction(seed, 24), uClimateSeason.y);
        vec4 main, detail;
        paintMasks(max(level - 1, 0), brush, local - PAINT_SHADE_SIDE, metres, main, detail);
        fill = prmix(fill, uPaintCrownInk, wash * PAINT_SHADOW * paintCoverage(main, detail, retained));
        if (paintMasks(level, brush, local, metres, main, detail)) fill = paintLay(fill, paintCrownColour(brush, int((seed >> 24) & 3u), retained, 0.0, main, detail), wash);
      } else {
        // One soft dab of paint per plant, drawn out along its row so the rows read as brushed strokes; the shaded side a
        // little darker. Inked disks (shadow, outline, highlight) made every plant a small circle.
        vec3 leaf = prmix(uPaintCrowns[0], uPaintCrowns[1], v.w * 0.74);
        float dab = 1.0 - sm(max(1.0 - feather / radius, 0.0), 1.0 + feather / radius, length(vec2(x / radius, y / (radius * rmix(1.9, 2.6, v.z)))));
        fill = prmix(fill, leaf * rmix(0.8, 1.0, sm(-radius, radius, x + 0.4 * y)), wash * dab * 0.85);
      }
    }
  }
  float cover = detail && town < 0.001 ? holdingCoverage(at, sd, fp) : cultivated;
  albedo = prmix(albedo, fill + texture, cover);
  albedo = prmix(albedo, uPaintFieldInk, edge * 0.83);
  return distance;
}

PaintedGround paintedGround(vec2 at, float fp) {
  PaintedGround g = PaintedGround(false, false, uPaintGrass, 0.0, vec2(0.0), 0.0, 1e9, 0.0);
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
  g.albedo = prmix(grass, uPaintStone, sm(0.2, 0.65, grade + 0.1 * mottle) * 0.72) + (0.018 * bloom + grain + paintGrassStrokes(at, bloom, mottle, fp));
  g.height = surface.x;
  g.gradient = surface.yz;
  float width = uPaintShape.y * (0.92 + 0.58 * mottle + 0.19 * bloom);
  g.beach = coast > -1e29 ? max(beachAt(at), (1.0 - sm(0.32 * width, width + fp * 0.5, -coast)) * (1.0 - sm(0.13, 0.37, grade))) : 0.0;
  if (g.beach < 0.98) g.edge = paintHoldings(g.albedo, at, grain + bloom * 0.012, fp);
  // Snow lies over the ground and the strips; the field limits stay inked through it, as on a winter sheet.
  g.snow = paintSnow(g.height, grade, mottle, bloom) * (1.0 - g.beach);
  if (g.snow > 0.0) {
    g.albedo = prmix(g.albedo, PAINT_SNOW + (0.02 * bloom + 0.6 * grain), 0.94 * g.snow);
    if (g.edge < 1e8) g.albedo = prmix(g.albedo, uPaintFieldInk, 0.45 * g.snow * paintLine(g.edge, 0.7, max(fp * 0.55, 0.26)) * (1.0 - sm(4.0, 8.0, fp)));
  }
  return g;
}
