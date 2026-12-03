// physical.rs: the appearance finish_land of Neural (with neural::blend_forest) and brushed Multiscale, between
// land-cover and water. Satellite and the diagnostics have none: the pass then copies the land-cover words unchanged.

void landFinish(vec2 world, LandGround g, LandPaint p, inout LandSite site, inout Material m) {
  int look = uPhysicalLookKind;
  if (!site.inside || (look != 2 && look != 3)) return;
  float fp = bakeFootprint();
  bool field = mHasForestField();
  vec3 stand = field ? forestEnvironment(world) : vec3(0.0, uClimateSeason.y, 0.0);
  // The water-site words drop the LandSite fields water never reads; the finishes read them from the land words.
  site.beach = g.beach;
  site.waterCoverage = g.water;
  site.woodlandCover = lookWoodland() ? stand.x : 0.0;
  if (look == 2) {
    // neural::blend_forest over the macro ground the paint stage left (variant substrate: no paint, unit floor).
    lookBlendNeural(p.material, m, fp);
    lookFinishLand(site, lookLandClass(occAt(world), fp), m);
  } else {
    lookFinishLand(site, lookLandClass(occAt(world), fp), m);
  }
}
