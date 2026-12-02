// land.rs stage 2b (forest): stands and crowns over the painted ground, zone finish, and variants/light.rs.

// variants/light.rs finish_land: the crown-free ground pigment of floor-only forests (physical.rs applies it before water).
void finishLightLand(LandSite site, inout Material m) {
  int z = max(zone(), 0);
  vec3 pigment;
  if (z == 0 || z == 2) pigment = vec3(0.950, 0.953, 0.955);
  else if (z == 9 || z == 10) pigment = vec3(0.965, 0.935, 0.957);
  else return;
  m.albedo = mix(m.albedo, m.albedo * pigment, sm(0.9, 4.0, site.footprint) * (1.0 - m.snow) * (1.0 - site.sand) * (1.0 - site.beach));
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
  Occupation occ = occAt(world);
  float resolvedCrown = 0.0;
  if (look != 1 && mHasForestField() && crownsOn) resolvedCrown = forestApply(world, ForestMaterial(g.open, paint.on ? paintGuide(paint, g.open) : g.open, paint, occ, g.closed, g.woods, g.flats, g.sediment, g.flr, g.beach, g.water, g.bare, g.groundGradient, g.temperature, lookPhysicalCanopy()), m);
  if (look == 0 && z == 0 && !paint.on) m.albedo *= mix(1.0, 0.978, sm(1.5, 5.0, fp) * (1.0 - g.snow)) * mix(g.ao, 1.0, 0.5);
  if (look == 0 && z == 6 && floorOn && crownsOn && !paint.on) m.albedo *= 1.0 - 0.023 * sm(1.5, 5.0, fp) * (1.0 - g.snow) * (1.0 - g.beach) * (1.0 - 0.55 * g.grass);
  r.site = LandSite(world, true, fp, g.landHeight, g.surfaceGradient, g.temperature, g.sand, g.moisture, g.mineral, g.sediment, g.beach, g.water, resolvedCrown, 0.0);
  // physical.rs: the floor-only pigment without an appearance. The Neural / Multiscale / PaperWash finishes (lookFinish.glsl)
  // need their own pass before water; Satellite and the diagnostics have none.
  if (look == 0 && floorOnly) finishLightLand(r.site, m);
  r.material = m;
  return r;
}
