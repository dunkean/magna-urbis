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
  return mix(base + turn, vec3(0.55, 0.52, 0.19), needle * larchShare * fall);
}

struct ForestMaterial {
  vec3 open;
  vec3 occupiedOpen;
  Paint paint;
  Occupation occupation;
  vec3 closed;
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

// A ForestStand that leaves the material unchanged (-1) or carries an orchard (-2).
ForestStand standState(float state) {
  return ForestStand(vec3(0.0), 0.0, vec3(0.0), 0.0, state, 0.0, 0.0, 0.0, 0.0, 0.0, vec2(0.0));
}

// The fruit tree over this pixel, on the one orchard lattice (orchardRows.ts orchardTree, the 3D trees' and the 2D marks'):
// the 8 m lattice of the holding's quantised row frame (land detail green, the angle byte), with the offsets in orchardRows,
// a tree only where its centre's texel holds the same frame, clears the holding limit (alpha) and lies in an orchard
// class, as terrain3dTrees.ts plants them. `oc` is the refined class (orchardRows.ts ORCHARD_CLASS_TREES): olive (6) crowns
// 0.85 the size on 60 % of the points, palm (7) crowns a star of six fronds. Returns (cover, crown light, ground shade);
// zero cover outside every crown. With the pictures of the realistic trees, the crown is the standing tree's own from above, and `leafy`
// the share of it that is not wood.
vec3 orchardCrown(vec2 world, float fp, int oc, bool pictured, out float leafy) {
  leafy = 1.0;
  if (!mHasLandDetail() || !rectContains(uLandDetailRect, world)) return vec3(0.0);
  vec2 axis = orchardAxisAt(orchardHoldingAt(world));
  vec2 uv = vec2(dot(world, axis), dot(world, vec2(-axis.y, axis.x))) / 8.0;
  ivec2 c0 = ivec2(floor(uv));
  vec3 best = vec3(0.0);
  for (int k = 0; k < 9 + uLoopZero; k++) {
    ivec2 c = c0 + ivec2(k % 3 - 1, k / 3 - 1);
    vec2 centre;
    float radius;
    uint h;
    if (!orchardPoint(c, axis, oc, centre, radius, h)) continue;
    vec2 e = world - centre;
    float edge = 0.5 * fp / radius;
    float d = length(e) / radius;
    if (d > 1.7 + edge || !orchardRooted(centre, axis, radius)) continue;
    // Diffuse shade stays on the ground when the 3D trees take over.
    best.z = max(best.z, 1.0 - sm(.24, 1.35, length(e / radius - vec2(.17, .24))));
    if (pictured) {
      float turned = draw(h * 0x9e3779b9u, 0) * 6.2831853;
      int species = oc == 7 ? (fract(turned * 3.77) < 0.52 ? 14 : 15) : oc == 6 ? SPECIES_OLIVE : ORCHARD_TREE[int(uClimateGiant.z)];
      bool bare = SPECIES_BARE[species] > 0 && uClimateSeason.y < 0.5;
      vec3 facing;
      vec3 t = planSample(true, vec2(cos(turned), sin(turned)), e, vec2(bare ? SPECIES_BARE[species] : species, ORCHARD_SPAN * forestSpan(turned, species) * radius), fp, facing);
      if (t.x > best.x) {
        best.xy = vec2(t.x, t.y * (0.67 + 0.035 * turned) * (1.0 + 0.3 * dot(facing.xy, vec2(-0.63, -0.78))));
        leafy = t.z;
      }
      continue;
    }
    if (d > 1.16 + edge) continue;
    float relief;
    if (oc == 7 || oc == 6) {
      if (oc == 7) d /= 0.72 + 0.28 * cos(6.0 * atan(e.y, e.x) + float(h & 63u));
      relief = sqrt(max(1.0 - d * d, 0.0));
    } else {
      float angle = 6.2831853 * draw(h * 0x9e3779b9u, 0);
      vec2 phase = vec2(cos(angle), sin(angle));
      mat2 turn = mat2(phase.x, phase.y, -phase.y, phase.x);
      vec2 local = turn * (e / (radius * vec2(.96 + .04 * phase.x, .89 + .075 * phase.y)));
      d = 10.0;
      float top = -1.0;
      relief = 0.0;
      for (int j = 0; j < 5 + uLoopZero; j++) {
        vec4 tuft = fruitTuft(j, phase);
        vec2 delta = local - tuft.xy;
        d = min(d, 1.0 + length(delta) - tuft.w);
        float dz2 = tuft.w * tuft.w - dot(delta, delta);
        if (dz2 < 0.0) continue;
        float dz = sqrt(dz2);
        if (tuft.z + dz > top) {
          top = tuft.z + dz;
          relief = .32 * (top + .6) + .75 * max(0.0, (dot(delta, turn * vec2(-.42, -.52)) + .74 * dz) / tuft.w);
        }
      }
    }
    float cover = 1.0 - sm(1.0 - edge, 1.0 + edge, d);
    if (cover > best.x) best.xy = vec2(cover, relief * mix(.79, 1.18, draw(h, 0)));
  }
  return best;
}

// An orchard pixel (occupation class 4, a share of it at the holding limit): the orchard floor and its fruit crowns, the
// floor alone in `meanColor` for the tiles under modelled trees. The share is occPaint's polygon share (Paint.orchard),
// so the orchard ends on its holding's straight limit, not on the class grid's cells. land-cover lays the forest crowns
// that overhang it on top, as over any open ground.
// Olive groves and palm gardens (the class raster, landClass.glsl) keep their leaves: grey-green olives, dark palms.
ForestStand orchardStand(vec2 world, ForestMaterial base, Material material, float share, float crownSnow) {
  float fp = max(bakeFootprint(), 0.02);
  float inside;
  int oc = mLandClass(world, inside) & 31;
  bool evergreen = oc == 6 || oc == 7;
  bool pictured = textureSize(uForestPlans, 0).x > 1;
  // A picture without leaves shows its own boughs.
  float leaf = evergreen || pictured ? 1.0 : crownShow(uClimateSeason.y);
  vec3 palette = oc == 6 ? vec3(0.35, 0.38, 0.28) : oc == 7 ? vec3(0.14, 0.22, 0.1) : mix(vec3(0.25, 0.34, 0.15), vec3(0.22, 0.37, 0.16), 0.5 - 0.5 * cos(uClimateSeason.x * 6.2831855));
  vec3 k = forestClimate().kind.xyz;
  if (!evergreen) palette = mix(palette, vec3(0.47, 0.34, 0.12), 0.65 * autumnFall() * (1.0 - k.x - k.y - k.z));
  if (pictured) palette = (oc == 6 ? vec3(0.4, 0.42, 0.18) : palette) * ORCHARD_TINT[evergreen ? oc - 5 : 0];
  vec3 crown = toLinear(snowed(mix(palette, mix(vec3(0.41, 0.375, 0.34), vec3(0.21, 0.18, 0.16), 0.25), evergreen ? 0.0 : 1.0 - uClimateSeason.y), crownSnow * snowLoad(0.0) * uClimateSeason.y));
  vec3 under = toLinear(material.albedo);
  vec3 ground = lfloor(base.occupiedOpen, base.floor);
  // The crowns resolve from about two pixels across; farther out the floor takes their mean (a crown of 2.5 m every 8 m;
  // the sparser, smaller olives and the star palms cover less).
  float resolved = sm(0.9, 2.0, 2.5 / fp);
  float leafy;
  vec3 tree = orchardCrown(world, fp, oc, pictured, leafy);
  ground *= 1.0 - .38 * tree.z * resolved * leaf;
  float mean = oc == 6 ? 0.13 : oc == 7 ? 0.17 : 0.28;
  vec3 shaded = pictured ? mix(toLinear(vec3(0.31, 0.27, 0.23)), crown, leafy) * tree.y * tree.y : crown * mix(.54, 1.24, tree.y);
  vec3 lit = mix(mix(ground, crown, mean * leaf), mix(ground, shaded, tree.x * leaf), resolved);
  ForestStand orchard = standState(-2.0);
  orchard.albedo = toDisplay(mix(under, lit, share));
  orchard.meanColor = toDisplay(mix(under, ground, share));
  orchard.canopy = share * leaf * mix(mean, tree.x, resolved);
  return orchard;
}

// ForestTile::apply up to the resolved crowns (land-stand): the stand mean, the stand mosaic and the weights of the zone finish.
// land-cover's forestBlend applies the crowns and the finish from these words.
ForestStand forestStand(vec2 world, ForestMaterial base, Material material) {
  if (!mHasForest() || !rectContains(uForestRect, world)) return standState(-1.0);
  float fp = max(bakeFootprint(), 0.02);
  float lod = max(log2(fp / standCell()), 0.0);
  float tileReveal = 1.0 - sm(1.0, 5.0, log2(fp));
  uint seed = landSeed();
  int z = zone();
  float snow = material.snow;
  float crownSnow = snow * (uClimateWorld.x / 0.7);
  // The stand at the softened stand lod, at the plain lod and at level 0 (standAt at lod 0 is standAt0), from one standAt call site.
  Stand st, mean, local;
  for (int i = 0; i < 3 + uLoopZero; i++) {
    Stand s = standAt(world, i == 2 ? 0.0 : lod + (i == 0 ? 2.0 * (1.0 - tileReveal) * sm(4.0, 16.0, fp) : 0.0));
    if (i == 0) st = s;
    else if (i == 1) mean = s;
    else local = s;
  }
  Occupation occ = base.occupation;
  float orchardShare = occ.clearing ? 0.0 : base.paint.on ? base.paint.orchard : float(occ.cls == 4);
  if (orchardShare > 0.0) return orchardStand(world, base, material, orchardShare, crownSnow);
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
  float hedge = (opened - clamp((occ.open - mix(7.0, 5.0, field)) / openWidth + 0.5, 0.0, 1.0)) * (1.0 - wild);
  opened *= 1.0 - wild;
  if (occ.clearing) {
    st.cover = 0.0;
    opened = 1.0;
    forced = 0.0;
  }
  float openTreeCover = occAllow(occ, st.height) * 0.7;
  if (hedge > 0.0) openTreeCover += min(hedge / max(opened, 0.001), 1.0) * occHedge(occ, st.height, st.climate.dry, world, seed) * 0.45;
  float openTrees = opened * openTreeCover;
  float galleryArea = occ.clearing ? 0.0 : bankCover(world, fp) * (1.0 - mix(0.5, 1.0, field) * opened);
  // A cactus also reaches over ground without any stand.
  if (!STANDS_IN_THE_OPEN[int(uClimateGiant.z)] && st.cover < 0.002 && st.height < 2.0 && galleryArea <= 0.0 && forced <= 0.0 && openTrees <= 0.0) return standState(-1.0);
  float radius = standRadius(st);
  float crownVis = sm(0.9, 2.0, radius / fp);
  float patchDetail = sm(0.2, 0.7, radius / fp);
  float crisp = sm(0.5, 1.4, radius / fp);
  float krumm = krummholz(st);
  float snowyMosaic = snow * (1.0 - sm(8.0, 20.0, fp)) * (1.0 - krumm);
  float reveal = max(tileReveal, snowyMosaic) * mix(0.06, 1.0, max(max(crownVis * crownVis, patchDetail * (1.0 - krumm)), snowyMosaic));
  float snowyNeedles = z >= 0 ? snow * local.needle * sm(0.48, 0.82, local.cover) * sm(2.0, 6.0, fp) : 0.0;
  float leaf = foliage(local);
  float show = crownShow(leaf);
  // Cliffs are bare rock, as for the crowns (crowns.glsl): no stand patches on them either.
  float available = beachAvailable * (1.0 - base.water) * (1.0 - base.bare) * (1.0 - sm(0.9, 1.5, length(base.gradient)));
  vec3 guide = seasonalGuide(base.closed, local.needle, leaf, base.temperature);
  // Snow rests on foliage (conifers, evergreens): bare deciduous crowns are dark twigs over the snowed floor (fb5 T1).
  vec3 snowedGuide = mix(woodMean(guide, leaf), vec3(0.72, 0.79, 0.77), crownSnow * snowLoad(local.needle) * leaf);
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
  vec3 close = toLinear(snowed(woodMean(crownNeedle, leaf), crownSnow * snowLoad(st.needle) * leaf));
  // Satellite: unresolved crowns and the stand mosaic must converge to
  // the pigment used by resolvedColor, rather than a second climate ramp.
  // Keep the seasonal guide for autumn, leaf loss, snow and bare ground.
  float continuity = base.physicalCanopy ? leaf * (1.0 - snow) * (1.0 - autumnFall()) : 0.0;
  if (continuity > 0.0) {
    vec3 pigment = forestPalette(st, st.needle) * uClimateArt[4].rgb;
    // Mean edge shade and foliage tint, with less variation than an individual crown.
    pigment *= 0.94 + 0.22 * (st.tone - 0.5);
    close = mix(close, toLinear(pigment), 0.88 * continuity);
  }
  vec3 galleryColor = woodMean(crownTurn(st, baseBroad, baseBroad, 0.0) * vec3(1.06, 1.08, 0.96), uClimateSeason.y);
  float galleryShow = galleryArea * show * beachAvailable;
  vec3 open = lfloor(base.occupiedOpen, base.floor);
  vec3 litter = forestFloor(base.occupiedOpen, st, snow);
  vec3 meanColor;
  float meanCover;
  if (!mHasOccupation() && galleryArea < 0.001) {
    float meanCanopy = mean.cover * show * available;
    float meanStand = max(mean.cover / max(standDensity(mean), 1e-3) * available * sm(0.12, 0.45, mean.cover), meanCanopy);
    vec3 meanCrown = snowed(woodMean(crownTurn(mean, meanNeedle, meanBroad, mean.needle), leaf), crownSnow * snowLoad(mean.needle) * leaf);
    meanColor = standColor(open, lfloor(forestFloor(base.occupiedOpen, mean, snow), base.floor), toLinear(meanCrown), meanCanopy, meanStand);
    meanCover = meanCanopy;
  } else {
    float snowStands = mean.cover * beachAvailable * snow;
    // The coarse cover follows the filtered stands even with an occupation raster.
    // Regional climate alone filled glades and dry slopes with a green wash as their crowns faded out.
    float macroCover = mean.cover * show * available;
    vec3 standFloor = mix(base.open, base.open * SNOW_FLOOR_SHADE, snowStands * local.needle);
    vec3 macroCrown = toLinear(mix(snowedGuide, base.sediment * 0.9, base.flats * (1.0 - snow)));
    vec3 reference;
    float cover;
    if (opened + forced > 0.0) {
      cover = mix(macroCover, openTreeCover, opened);
      cover = mix(cover, max(cover, 0.38 * sm(2.0, 6.0, st.height)), forced) * beachAvailable;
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
  if (continuity > 0.0 && meanCover > 0.0) {
    // Use the same shaded litter in gaps as between individual trees.
    // Leave sparse trees over crops and clearings on their own ground.
    float forest = sm(0.12, 0.55, meanCover) * (1.0 - opened);
    vec3 floorMean = lfloor(mix(base.occupiedOpen, litter, forest), base.floor);
    meanColor = mix(meanColor, mix(floorMean, close, meanCover), continuity * forest);
  }
  meanColor = mix(meanColor, toLinear(galleryColor), mix(0.5, 1.0, tileReveal) * galleryShow);

  float cover = mix(st.cover, max(st.cover, 0.38 * sm(2.0, 6.0, st.height)), forced);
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
    // The 14 m lobe approaches the sampling limit at regional scale.
    float lobe = patchLobe.w * (1.0 - 0.78 * continuity * sm(1.0, 5.0, fp));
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
  if (snow > 0.0) {
    // The two snow patterns from one pattern call site.
    float p38 = 0.0, p110 = 0.0;
    for (int i = 0; i < 2 + uLoopZero; i++) {
      float v = pattern(world, i == 0 ? 38.0 : 110.0, fp, seed + (i == 0 ? 761u : 762u));
      if (i == 0) p38 = v;
      else p110 = v;
    }
    albedo *= 1.0 + snow * st.needle * standShare * (0.45 * p38 + 0.3 * p110);
  }
  albedo = mix(albedo, toLinear(galleryColor), galleryShow * (1.0 - canopy));
  canopy += galleryShow * (1.0 - canopy);

  // The zone finish of ForestTile::apply, reduced to the weights land-cover applies after the crowns.
  float naturalArea = (1.0 - opened) * available;
  float footprintMean = sm(1.5, 5.0, fp);
  bool nordic = base.physicalCanopy && z == 3;
  float snowMean = nordic ? snow * sm(0.35, 0.80, local.cover) * footprintMean * naturalArea : snowyNeedles * (1.0 - opened) * available;
  vec2 post = vec2(0.0);
  if (z == 0) post.x = mix(1.0, mix(1.0, 0.72, sm(0.25, 0.65, local.cover) * (1.0 - opened) * available * leaf), 0.5 * sm(1.5, 5.0, fp));
  if (base.physicalCanopy && !base.paint.on) {
    float area = naturalArea * footprintMean * (1.0 - snow);
    if (z == 3) {
      float glade = (1.0 - sm(0.06, 0.48, local.cover)) * sm(2.0, 24.0, local.height) * (1.0 - sm(0.05, 0.22, length(base.gradient)));
      post = vec2(glade * area, sm(0.45, 0.92, local.cover) * area);
    } else if (z == 9) {
      post.x = sm(0.25, 0.9, local.cover) * area * leaf;
    } else if (z == 6) {
      post.x = area * galleryShow;
    }
  }
  return ForestStand(albedo, canopy, meanColor, meanCover, st.height, st.needle, local.needle, meanCover + galleryShow * (1.0 - meanCover), mean.height * meanCover, snowMean, post);
}
