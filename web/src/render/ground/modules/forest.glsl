// forest.rs: stand mean, stand mosaic, galleries and resolved crowns (terrainForest.ts / Render V2).
// The Rust CrownCache only memoizes crown(); here each pixel recomputes the crowns of its bounded cell neighbourhood
// (at most 5 x 5 cells on each of the 7 levels, by construction of `reach`). Forest brushes (Multiscale) are not used by render-v2.

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float bankCover(vec2 world, float fp) {
  if (!bankHere(world)) return 0.0;
  vec2 m = bankMargin(world);
  float cell = standCell();
  float area = mBankSample(world, max(log2(fp / cell), 0.0)).a;
  return mix(clamp(m.x / max(fp, 0.05) + 0.5, 0.0, 1.0) * gallery(vec2(max(m.x, 0.0), m.y)), area, sm(0.5 * cell, 2.0 * cell, fp));
}

float loneNearEdge(vec2 world, uint seed, Stand st, float edge, float fp) {
  vec2 c = floor(world / 24.0);
  uint h = fhash(ivec3(c, 719), seed ^ 0x2c1b3c6du);
  float radius = standRadius(st);
  if (draw(h, 16) >= 0.35 * (1.0 + edge / (5.0 * radius)) * min(st.cover * 3.0, 1.0) * sm(2.0, 6.0, st.height)) return 0.0;
  return clamp((min(radius, 7.2) - length(world - (c + 0.3 + 0.4 * vec2(draw(h, 0), draw(h, 8))) * 24.0)) / fp + 0.5, 0.0, 1.0);
}

vec3 standColor(vec3 open, vec3 litter, vec3 crown, float canopy, float stand) {
  float bare = max(stand - canopy, 0.0);
  return open * (1.0 - bare - canopy) + litter * bare + crown * canopy;
}

vec3 forestFloor(vec3 ground, Stand st, float snow) {
  Climate k = st.climate;
  vec3 litter = mix(vec3(0.26, 0.21, 0.15), vec3(0.24, 0.21, 0.15), st.needle);
  litter = mix(litter, vec3(0.15, 0.24, 0.10), k.kind.y);
  litter = mix(litter, vec3(0.6, 0.54, 0.42), k.kind.x + k.kind.z);
  litter = mix(litter, mix(vec3(0.27, 0.32, 0.18), vec3(0.58, 0.58, 0.48), 0.7 * k.dry), k.cold * st.needle);
  ground *= mix(1.0, 0.42, snow * st.needle);
  litter = mix(litter, ground, snow * (1.0 - 0.6 * st.needle));
  return mix(ground, litter, 0.65 * (1.0 - 0.6 * k.dry));
}

vec3 forestGrade(Stand st, float needle) {
  vec3 k = st.climate.kind;
  float date = uClimateSeason.x * 6.2831855;
  float wave = sin(date), summer = 0.5 - 0.5 * cos(date);
  vec3 temperate = mix(mix(vec3(1.02, 1.04, 0.92), vec3(1.1, 1.1, 0.82), max(wave, 0.0)), vec3(1.5, 0.98, 0.5), 0.75 * max(-wave, 0.0));
  vec3 broad = temperate * (1.0 - k.x - k.y - k.z) + vec3(0.58, 0.68, 0.66) * k.x + vec3(0.7, 1.06, 0.62) * k.y + mix(vec3(1.12, 1.0, 0.66), vec3(0.94, 1.02, 0.76), summer) * k.z;
  return mix(broad, mix(vec3(0.60, 0.70, 0.70), vec3(0.62, 0.76, 0.74), summer), needle);
}

vec3 crownBaseColor(Stand st, vec3 guide, float needle) {
  float t = st.tone - 0.5;
  vec3 tone = mix(vec3(1.0), vec3(1.12, 1.07, 0.78), max(t, 0.0) * 0.9);
  tone = mix(tone, tone * vec3(0.9, 0.97, 1.08), max(-t, 0.0) * 0.7);
  return guide * forestGrade(st, needle) * forestPalette(st, needle) / max(forestPalette(st, st.needle), 0.02) * tone * (1.0 + 0.34 * t);
}

// crown_color from the two base colours it needs, so callers evaluate each base colour once per needle value.
vec3 crownTurn(Stand st, vec3 base, vec3 broad, float needle) {
  vec3 k = st.climate.kind;
  float larchShare = uClimateYear.y;
  float fall = autumnFall() * (1.0 - k.x - k.y - k.z);
  if (fall <= 0.0 || (needle >= 1.0 && larchShare == 0.0)) return base;
  vec3 turn = (dot(broad, LUMA) * vec3(1.5412948, 0.8662679, 0.1614788) - broad * 0.7399829) * fall * (1.0 - needle);
  return mix(base + turn, vec3(0.62, 0.41, 0.10), needle * larchShare * fall);
}

vec3 crownColor(Stand st, vec3 guide, float needle) {
  return crownTurn(st, crownBaseColor(st, guide, needle), crownBaseColor(st, guide, 0.0), needle);
}

struct ForestMaterial {
  vec3 open;
  vec3 occupiedOpen;
  Paint paint;
  Occupation occupation;
  vec3 closed;
  float woods;
  float flats;
  vec3 sediment;
  float floor;
  float beach;
  float water;
  float bare;
  vec2 gradient;
  float temperature;
  bool physicalCanopy;
};

vec3 lfloor(vec3 c, float f) {
  return toLinear(c * f);
}

// ForestTile::apply: returns the resolved crown cover that may overhang water.
float forestApply(vec2 world, ForestMaterial base, inout Material material) {
  if (!mHasForest() || !rectContains(uForestRect, world)) return 0.0;
  float fp = max(bakeFootprint(), 0.02);
  float lod = max(log2(fp / standCell()), 0.0);
  float tileReveal = 1.0 - sm(1.0, 5.0, log2(fp));
  uint seed = landSeed();
  int z = zone();
  float snow = material.snow;
  float crownSnow = snow * (uClimateWorld.x / 0.7);
  // The stand at the softened stand lod and at the plain lod, from one standAt call site.
  Stand st, mean;
  for (int i = 0; i < 2 + uLoopZero; i++) {
    Stand s = standAt(world, lod + (i == 0 ? 2.0 * (1.0 - tileReveal) * sm(4.0, 16.0, fp) : 0.0));
    if (i == 0) st = s;
    else mean = s;
  }
  Occupation occ = base.occupation;
  float beachAvailable = 1.0 - base.beach;
  float openWidth = max(fp, occ.cell * 0.5);
  float opened = clamp(occ.open / openWidth + 0.5, 0.0, 1.0);
  float forced = clamp(occ.woods / openWidth + 0.5, 0.0, 1.0) * (1.0 - opened);
  float field = 0.0, wild = 0.0;
  if (opened > 0.0 && mHasOccupation()) {
    float c[13] = occClasses(world);
    float classed = 1.0 - c[0];
    if (classed > 0.0) {
      field = c[1] / classed;
      wild = c[6] / classed;
    }
  }
  float hedge = (opened - clamp((occ.open - mix(5.0, 2.5, field)) / openWidth + 0.5, 0.0, 1.0)) * (1.0 - wild);
  opened *= 1.0 - wild;
  if (occ.clearing) {
    st.cover = 0.0;
    opened = 1.0;
    forced = 0.0;
  }
  float openTreeCover = occAllow(occ, st.height) * 0.7 + min(hedge / max(opened, 0.001), 1.0) * occHedge(occ, st.height, st.climate.dry) * 0.6;
  float openTrees = opened * openTreeCover;
  float galleryArea = bankCover(world, fp) * (1.0 - mix(0.5, 1.0, field) * opened);
  if (st.cover < 0.002 && st.height < 2.0 && galleryArea <= 0.0 && forced <= 0.0 && openTrees <= 0.0) return 0.0;
  float radius = standRadius(st);
  float crownVis = sm(0.9, 2.0, radius / fp);
  float patchDetail = sm(0.2, 0.7, radius / fp);
  float crisp = sm(0.5, 1.4, radius / fp);
  float krumm = krummholz(st);
  float snowyMosaic = snow * (1.0 - sm(8.0, 20.0, fp)) * (1.0 - krumm);
  float reveal = max(tileReveal, snowyMosaic) * mix(0.06, 1.0, max(max(crownVis * crownVis, patchDetail * (1.0 - krumm)), snowyMosaic));
  Stand local = standAt0(world);
  float snowyNeedles = z >= 0 ? snow * local.needle * sm(0.48, 0.82, local.cover) * sm(2.0, 6.0, fp) : 0.0;
  float leaf = foliage(local);
  float show = crownShow(leaf);
  float available = beachAvailable * (1.0 - base.water) * (1.0 - base.bare);
  vec3 guide = seasonalGuide(base.closed, local.needle, leaf, base.temperature);
  vec3 snowedGuide = mix(woodMean(guide, leaf), vec3(0.72, 0.79, 0.77), crownSnow * snowLoad(local.needle));
  if (occ.cls == 4 && !occ.clearing) {
    float share = base.paint.on ? base.paint.orchard : 1.0;
    float cover = 0.31 * crownShow(uClimateSeason.y) * sm(2.0, 6.0, local.height) * share;
    vec3 palette = mix(vec3(0.25, 0.34, 0.15), vec3(0.22, 0.37, 0.16), 0.5 - 0.5 * cos(uClimateSeason.x * 6.2831855));
    vec3 crown = snowed(mix(palette, mix(vec3(0.41, 0.375, 0.34), vec3(0.21, 0.18, 0.16), 0.25), 1.0 - uClimateSeason.y), crownSnow * snowLoad(0.0));
    vec3 current = mix(toLinear(material.albedo), lfloor(base.occupiedOpen, base.floor), share);
    material.albedo = toDisplay(mix(current, toLinear(crown), cover));
    material.canopy = cover;
    material.height += 7.0 * cover;
    material.roughness = mix(material.roughness, 0.9, cover);
    return 0.0;
  }
  // crown_base_color for (stand, needle share) and (stand, broadleaf), then the same for the plain-lod stand: one call site.
  vec3 baseNeedle, baseBroad, meanNeedle, meanBroad;
  for (int i = 0; i < 4 + uLoopZero; i++) {
    Stand s = st;
    if (i >= 2) s = mean;
    vec3 b = crownBaseColor(s, guide, (i & 1) == 0 ? s.needle : 0.0);
    if (i == 0) baseNeedle = b;
    else if (i == 1) baseBroad = b;
    else if (i == 2) meanNeedle = b;
    else meanBroad = b;
  }
  vec3 crownNeedle = crownTurn(st, baseNeedle, baseBroad, st.needle);
  vec3 close = toLinear(snowed(woodMean(crownNeedle, leaf), crownSnow * snowLoad(st.needle)));
  vec3 galleryColor = woodMean(crownTurn(st, baseBroad, baseBroad, 0.0) * vec3(1.06, 1.08, 0.96), uClimateSeason.y);
  float galleryShow = galleryArea * show * beachAvailable;
  vec3 open = lfloor(base.occupiedOpen, base.floor);
  vec3 litter = forestFloor(base.occupiedOpen, st, snow);
  vec3 meanColor;
  float meanCover;
  if (!mHasOccupation() && galleryArea < 0.001) {
    float meanCanopy = mean.cover * show * available;
    float meanStand = max(mean.cover / max(standDensity(mean), 1e-3) * available * sm(0.12, 0.45, mean.cover), meanCanopy);
    vec3 meanCrown = snowed(woodMean(crownTurn(mean, meanNeedle, meanBroad, mean.needle), leaf), crownSnow * snowLoad(mean.needle));
    meanColor = standColor(open, lfloor(forestFloor(base.occupiedOpen, mean, snow), base.floor), toLinear(meanCrown), meanCanopy, meanStand);
    meanCover = meanCanopy;
  } else {
    float snowStands = mean.cover * beachAvailable * snow;
    float macroCover = max(mix(base.woods, max(base.woods, mean.cover * beachAvailable), snow) * show * (1.0 - base.bare), snowStands * show);
    vec3 standFloor = mix(base.open, base.open * vec3(0.45, 0.48, 0.50) + vec3(0.03, 0.04, 0.03), snowStands * local.needle);
    vec3 macroCrown = toLinear(mix(snowedGuide, base.sediment * 0.9, base.flats * (1.0 - snow)));
    vec3 reference;
    float cover;
    if (opened + forced > 0.0) {
      cover = mix(macroCover, openTreeCover, opened);
      cover = mix(cover, max(cover, 0.25 * sm(2.0, 6.0, st.height)), forced) * beachAvailable;
      reference = mix(open, macroCrown, cover);
    } else {
      reference = mix(lfloor(standFloor, base.floor), macroCrown, macroCover);
      if (base.paint.on) reference = paintAlbedo(base.paint, reference, base.floor);
      cover = macroCover;
    }
    reference *= mix(vec3(1.0), toLinear(forestGrade(st, st.needle)), cover);
    if (uClimateSeason.x > 0.5) {
      vec3 ratio = toLinear(crownNeedle / max(baseNeedle, 0.02));
      reference *= mix(vec3(1.0), ratio, cover * (1.0 - crownSnow * snowLoad(st.needle)) * leaf);
    }
    meanColor = reference;
    meanCover = cover;
  }
  meanColor = mix(meanColor, toLinear(galleryColor), mix(0.5, 1.0, tileReveal) * galleryShow);

  float cover = mix(st.cover, max(st.cover, 0.25 * sm(2.0, 6.0, st.height)), forced);
  cover = mix(cover, cover * cover, (1.0 - sm(0.38, 0.85, st.climate.humid)) * (1.0 - crownVis));
  Stand dense = st;
  dense.cover = cover;
  float density = standDensity(dense);
  float share = cover / max(density, 1e-3);
  float patchVis = max((1.0 - sm(6.0, 14.0, fp)) * mix(0.18, 1.0, patchDetail) * mix(0.6, 1.0, crisp) * (1.0 - krumm), snowyMosaic);
  float standMask = share, grain = 0.0, margin = 0.0, lone = 0.0;
  if (patchVis > 0.0 && cover > 0.002) {
    float edgeVisE = (1.0 - crownVis) * crisp * (1.0 - sm(5.0, 10.0, fp));
    float grainVisE = (1.0 - crownVis) * sm(0.35, 1.2, radius / fp) * (1.0 - sm(6.0, 12.0, fp));
    vec4 patchLobe = forestPatchLobe(world, seed, grainVisE > 0.0 || edgeVisE > 0.0);
    vec3 pt = patchLobe.xyz;
    vec2 td = cdf(clamp(pt.x * 0.6 + 0.5, 0.0, 1.0) * 16.0, false);
    float edgeGradient = td.y * 16.0 * 0.6 * length(pt.yz);
    float feather = mix(mix(clamp(2.0 * min(share, 1.0 - share), 0.12, 0.5), 0.04, crisp), 0.015, crownVis);
    float edgeVis = (1.0 - crownVis) * crisp * (1.0 - sm(5.0, 10.0, fp));
    float grainVis = (1.0 - crownVis) * sm(0.35, 1.2, radius / fp) * (1.0 - sm(6.0, 12.0, fp));
    float lobe = patchLobe.w;
    float edgeShift = 2.0 * radius * lobe * edgeVis;
    standMask = mix(share, clamp((share - td.x + edgeGradient * edgeShift) / max(edgeGradient * fp, feather) + 0.5, 0.0, 1.0), patchVis);
    float edgeSd = min(-occ.open - edgeShift, (share - td.x) / max(edgeGradient, 1e-3) + edgeShift);
    margin = (1.0 - clamp(edgeSd / (2.5 * radius), 0.0, 1.0)) * edgeVis;
    grain = lobe * grainVis;
    if (edgeVis > 0.0 && edgeSd < 0.0 && edgeSd > -5.0 * radius && occ.cls != 1) lone = loneNearEdge(world, seed, st, edgeSd, fp) * edgeVis;
  }
  float canopy = min(max(standMask * density * (1.0 - opened) + openTrees, lone * leaf), 1.0) * show * available;
  float standShare = standMask * sm(0.12, 0.45, st.cover) * (1.0 - opened) * beachAvailable;
  vec3 albedo = mix(lfloor(mix(base.occupiedOpen, litter, standShare), base.floor), close * (1.0 + mix(0.5, 0.9, st.needle) * grain) * (1.0 - 0.2 * margin), canopy);
  if (snow > 0.0) albedo *= 1.0 + snow * st.needle * standShare * (0.45 * pattern(world, 38.0, fp, seed + 761u) + 0.3 * pattern(world, 110.0, fp, seed + 762u));
  albedo = mix(albedo, toLinear(galleryColor), galleryShow * (1.0 - canopy));
  canopy += galleryShow * (1.0 - canopy);

  vec3 macroNormal = normalize(vec3(-base.gradient, 1.0));
  vec3 originalNormal = material.normal;
  // The packed normal represents both the canopy and its exposed floor: the crown mean follows the landform.
  vec3 standNormal = mix(originalNormal, macroNormal, canopy);
  vec3 normal = standNormal;
  float crownHeight = st.height * (1.0 - base.water) * (1.0 - base.beach) * canopy;
  float resolvedCrown = 0.0;
  if (crownVis > 0.0) {
    // The resolved crown of this pixel, shaded by the land-crown-shade pass.
    CrownShade cs = crownShadeAt();
    float shown = cs.shown;
    if (cs.has) {
      resolvedCrown = shown * crownVis * reveal;
      vec3 crownNormal = normalize(vec3(-base.gradient - cs.slope, 1.0));
      albedo = mix(albedo, mix(lfloor(mix(base.occupiedOpen, litter, cs.nearFade * cs.crownLeaf), base.floor), toLinear(cs.color), shown), crownVis);
      normal = mix(standNormal, mix(originalNormal, crownNormal, shown), crownVis);
      crownHeight = mix(crownHeight, cs.top, crownVis);
    } else {
      albedo = mix(albedo, lfloor(mix(base.occupiedOpen, litter, cs.nearFade * leaf), base.floor), crownVis);
      normal = mix(standNormal, originalNormal, crownVis);
      crownHeight *= 1.0 - crownVis;
    }
    canopy = mix(canopy, shown, crownVis);
  }
  material.canopy = mix(meanCover + galleryShow * (1.0 - meanCover), canopy, reveal);
  vec3 appearance = mix(meanColor, albedo, reveal);
  float naturalArea = (1.0 - opened) * available;
  float footprintMean = sm(1.5, 5.0, fp);
  bool nordic = base.physicalCanopy && z == 3;
  float snowMean = nordic ? snow * sm(0.35, 0.80, local.cover) * footprintMean * naturalArea : snowyNeedles * (1.0 - opened) * available;
  if (snowMean > 0.0) appearance = mix(appearance, toLinear(nordic ? snowedGuide * vec3(0.96, 0.93, 0.98) : snowedGuide), snowMean);
  // The diffuse share of the stand's self-occlusion, averaged by the footprint before the live sun models crowns.
  float occlusion = 1.0;
  if (z == 0) occlusion = mix(1.0, mix(1.0, 0.72, sm(0.25, 0.65, local.cover) * (1.0 - opened) * available * leaf), 0.5 * sm(1.5, 5.0, fp));
  if (base.physicalCanopy && !base.paint.on) {
    float area = naturalArea * footprintMean * (1.0 - snow);
    if (z == 3) {
      float glade = (1.0 - sm(0.06, 0.48, local.cover)) * sm(2.0, 24.0, local.height) * (1.0 - sm(0.05, 0.22, length(base.gradient)));
      appearance *= mix(vec3(1.0), vec3(0.74, 0.79, 0.82), glade * area) * mix(vec3(1.0), vec3(1.12, 1.115, 1.06), sm(0.45, 0.92, local.cover) * area);
    } else if (z == 9) {
      appearance *= mix(vec3(1.0), vec3(0.83, 0.76, 0.86), sm(0.25, 0.9, local.cover) * area * leaf);
    } else if (z == 6) {
      appearance *= mix(vec3(1.0), vec3(0.8, 0.8, 0.76), area * galleryShow);
    }
  }
  material.albedo = toDisplay(appearance * occlusion);
  vec3 meanNormal = mix(originalNormal, macroNormal, meanCover);
  float reliefReveal = nordic ? reveal * (1.0 - snowMean) : reveal;
  material.normal = normalize(mix(meanNormal, normal, reliefReveal));
  material.height += mix(mean.height * meanCover, crownHeight, reliefReveal);
  material.roughness = mix(material.roughness, 0.9, nordic ? mix(canopy * reveal, meanCover, snowMean) : canopy * reveal);
  return resolvedCrown;
}

