// Stands and crowns over the painted ground, the zone finish and the floor-only pigment.
uniform float uModelledTreeFootprint;

// The crown-free ground pigment of floor-only forests, applied before water.
void finishLightLand(LandSite site, inout Material m) {
  int z = max(zone(), 0);
  vec3 pigment;
  if (z == 0 || z == 2) pigment = vec3(0.950, 0.953, 0.955);
  else if (z == 9 || z == 10) pigment = vec3(0.965, 0.935, 0.957);
  else return;
  m.albedo = mix(m.albedo, m.albedo * pigment, sm(0.9, 4.0, site.footprint) * (1.0 - m.snow) * (1.0 - site.sand) * (1.0 - site.beach));
}

// ForestTile::apply after the stand stage (land-stand's ForestStand words): the resolved crowns of land-crown-shade, the
// mean / resolved blend and the zone finish. Returns the resolved crown cover that may overhang water.
float forestBlend(ForestStand s, LandGround g, vec3 occupiedOpen, bool paintOn, inout Material material) {
  float fp = max(bakeFootprint(), 0.02);
  // Both representations use the same local stand and forest floor. The crown-free tiles still read the crown search
  // for litter and snow at the roots; only the pigment, relief and water mask of the crowns themselves are removed.
  bool modelled = fp < uModelledTreeFootprint;
  if (s.height < -1.5) {
    // An orchard (forest.glsl orchardStand): its floor and fruit crowns, the floor alone under modelled trees. The forest
    // crowns that overhang it come over both, as over any open ground: cut at the orchard, they showed its class cells.
    vec3 lin = toLinear(modelled ? s.meanColor : s.albedo);
    float canopy = modelled ? 0.0 : s.canopy, top = 7.0 * canopy;
    CrownShade cs = crownShadeAt();
    if (cs.has && !modelled) {
      float vis = sm(0.9, 2.0, 4.0 / fp);
      lin = mix(lin, toLinear(cs.color), cs.shown * vis);
      canopy = max(canopy, cs.shown * vis);
      top = max(top, cs.top * vis);
    }
    material.albedo = toDisplay(lin);
    material.canopy = canopy;
    material.height += top;
    material.roughness = mix(material.roughness, 0.9, canopy);
    return 0.0;
  }
  if (s.height < 0.0) return 0.0;
  float tileReveal = 1.0 - sm(1.0, 5.0, log2(fp));
  int z = zone();
  float snow = material.snow;
  float crownSnow = snow * (uClimateWorld.x / 0.7);
  Stand st = Stand(0.0, s.height, s.needle, 0.0, forestClimate());
  float radius = standRadius(st);
  float crownVis = sm(0.9, 2.0, radius / fp);
  float patchDetail = sm(0.2, 0.7, radius / fp);
  float krumm = krummholz(st);
  float snowyMosaic = snow * (1.0 - sm(8.0, 20.0, fp)) * (1.0 - krumm);
  float reveal = max(tileReveal, snowyMosaic) * mix(0.06, 1.0, max(max(crownVis * crownVis, patchDetail * (1.0 - krumm)), snowyMosaic));
  float leaf = foliage(Stand(0.0, 0.0, s.localNeedle, 0.0, st.climate));
  bool physicalCanopy = lookPhysicalCanopy();
  vec3 albedo = s.albedo;
  float canopy = s.canopy;
  vec3 macroNormal = normalize(vec3(-g.groundGradient, 1.0));
  vec3 originalNormal = material.normal;
  // The packed normal represents both the canopy and its exposed floor: the crown mean follows the landform.
  vec3 standNormal = mix(originalNormal, macroNormal, canopy);
  vec3 normal = standNormal;
  float crownHeight = st.height * (1.0 - g.water) * (1.0 - g.beach) * canopy;
  float resolvedCrown = 0.0;
  vec3 litter = forestFloor(occupiedOpen, st, snow);
  if (modelled) {
    // When individual crown searches fade out, the coarse twin still
    // represents soil. Its unresolved fraction is litter under the stand,
    // never the mean of the treetops that will be drawn above it.
    albedo = lfloor(mix(occupiedOpen, litter, sm(0.0, 0.68, s.meanCover) * leaf), g.flr);
    normal = originalNormal;
    canopy = 0.0;
    crownHeight = 0.0;
    reveal = 1.0;
  }
  if (crownVis > 0.0) {
    CrownShade cs = crownShadeAt();
    float shown = modelled ? 0.0 : cs.shown;
    if (cs.has) {
      resolvedCrown = shown * crownVis * reveal;
      vec3 crownNormal = normalize(vec3(-g.groundGradient - cs.slope, 1.0));
      // The floor between a crown's branches is the stand's floor around it: a bare crown showed the open ground's full
      // snow, a white disc round each winter tree in a stand whose floor holds less (fb5 T1).
      albedo = mix(albedo, mix(lfloor(mix(occupiedOpen, litter, cs.nearFade * max(leaf, cs.crownLeaf)), g.flr), toLinear(cs.color), shown), crownVis);
      normal = mix(standNormal, mix(originalNormal, crownNormal, shown), crownVis);
      crownHeight = mix(crownHeight, cs.top * (modelled ? 0.0 : 1.0), crownVis);
    } else {
      albedo = mix(albedo, lfloor(mix(occupiedOpen, litter, cs.nearFade * leaf), g.flr), crownVis);
      normal = mix(standNormal, originalNormal, crownVis);
      crownHeight *= 1.0 - crownVis;
    }
    canopy = mix(canopy, shown, crownVis);
  }
  material.canopy = mix(s.meanCanopy, canopy, reveal);
  vec3 appearance = mix(s.meanColor, albedo, reveal);
  bool nordic = physicalCanopy && z == 3;
  float snowMean = modelled ? 0.0 : s.snowMean;
  if (snowMean > 0.0) {
    vec3 snowedGuide = mix(woodMean(seasonalGuide(g.closed, s.localNeedle, leaf, g.temperature), leaf), vec3(0.72, 0.79, 0.77), crownSnow * snowLoad(s.localNeedle) * leaf);
    // The snowed stand's mean: its snowed crowns over their cover and the snowed floor between them (forestFloor's shade),
    // the same average the resolved crowns give close up. The crown colour alone over the whole stand read dark grey.
    vec3 snowedFloor = lfloor(occupiedOpen * mix(vec3(1.0), SNOW_FLOOR_SHADE, s.localNeedle), g.flr);
    appearance = mix(appearance, mix(snowedFloor, toLinear(nordic ? snowedGuide * vec3(0.96, 0.93, 0.98) : snowedGuide), s.meanCover), snowMean);
  }
  // The diffuse share of the stand's self-occlusion, averaged by the footprint before the live sun models crowns.
  float occlusion = z == 0 ? s.post.x : 1.0;
  if (physicalCanopy && !paintOn) {
    if (z == 3) appearance *= mix(vec3(1.0), vec3(0.74, 0.79, 0.82), s.post.x) * mix(vec3(1.0), vec3(1.12, 1.115, 1.06), s.post.y);
    else if (z == 9) appearance *= mix(vec3(1.0), vec3(0.83, 0.76, 0.86), s.post.x);
    else if (z == 6) appearance *= mix(vec3(1.0), vec3(0.8, 0.8, 0.76), s.post.x);
  }
  material.albedo = toDisplay(appearance * occlusion);
  vec3 meanNormal = mix(originalNormal, macroNormal, s.meanCover);
  float reliefReveal = nordic ? reveal * (1.0 - snowMean) : reveal;
  material.normal = normalize(mix(meanNormal, normal, reliefReveal));
  material.height += mix(s.meanHeight, crownHeight, reliefReveal);
  material.roughness = mix(material.roughness, 0.9, nordic ? mix(canopy * reveal, s.meanCover, snowMean) : canopy * reveal);
  return resolvedCrown;
}

// Stage 2 of LandTile::pixel: occupation paint, regional forest, stands and crowns, zone finish. Rivers come from C's waterRiverCoverage in stage 1.
// Stage 2b of LandTile::pixel: stands and crowns over the painted ground, zone finish, and the LandSite for water.
LandResult landForest(vec2 world, LandGround g, LandPaint p) {
  float fp = bakeFootprint();
  LandResult r;
  r.landClass = 0;
  r.material = p.material;
  r.site = LandSite(world, false, fp, 0.0, vec2(0.0), 0.0, 0.0, 0.0, 0.0, vec3(0.0), 0.0, 0.0, 0.0, 0.0);
  if (!g.inside) return r;
  bool floorOn = uLandForest.x > 0.0, crownsOn = uLandForest.y > 0.0, floorOnly = floorOn && !crownsOn;
  int z = zone();
  Material m = p.material;
  Paint paint = p.paint;
  int look = uPhysicalLookKind;
  float resolvedCrown = 0.0;
  // land-stand writes the stand words under the same condition (landStand), and a no-op stand where mHasForestField() is false.
  if (look != 1 && crownsOn) resolvedCrown = forestBlend(standUnpack(bakePixel()), g, paint.on ? paintGuide(paint, g.open) : g.open, paint.on, m);
  if (look == 0 && z == 0 && !paint.on) m.albedo *= mix(1.0, 0.978, sm(1.5, 5.0, fp) * (1.0 - g.snow)) * mix(g.ao, 1.0, 0.5);
  if (look == 0 && z == 6 && floorOn && crownsOn && !paint.on) m.albedo *= 1.0 - 0.023 * sm(1.5, 5.0, fp) * (1.0 - g.snow) * (1.0 - g.beach) * (1.0 - 0.55 * g.grass);
  r.site = LandSite(world, true, fp, g.landHeight, g.surfaceGradient, g.temperature, g.sand, g.moisture, g.mineral, g.sediment, g.beach, g.water, resolvedCrown, 0.0);
  // The floor-only pigment without an appearance. The Neural / Multiscale / PaperWash finishes (lookFinish.glsl)
  // need their own pass before water; Satellite and the diagnostics have none.
  if (look == 0 && floorOnly) finishLightLand(r.site, m);
  r.material = m;
  return r;
}
