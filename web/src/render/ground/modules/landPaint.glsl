// land.rs stage 2a (paint): occupation paint and the floor-only regional forest.

// Stage 2a of LandTile::pixel: occupation paint and the floor-only regional forest.
LandPaint landPaint(vec2 world, LandGround g, Holding hold) {
  float fp = bakeFootprint();
  LandPaint p;
  p.paint.on = false;
  Material m = materialDefault();
  m.albedo = g.open * g.flr;
  m.normal = g.normal;
  m.height = g.height;
  m.snow = g.landHeight > 0.0 ? g.snow : 0.0;
  m.roughness = g.roughness;
  if (g.inside) {
    Occupation occ = occAt(world);
    OccSite os = OccSite(world, fp, landSeed(), uClimateSeason.x, rainfall() / max(20.0 * temperature() + 280.0, 120.0), g.wet, g.snow, g.flr, g.micro, g.groundGradient);
    if (mHasForestField() && mHasOccupation()) p.paint = occPaint(vec2(occ.open, occ.woods), os, g.open, hold);
    if (p.paint.on) paintApply(p.paint, os, m);
    if (uLandForest.x > 0.0 && uLandForest.y <= 0.0) applyRegionalForest(m, g.closed, g.regionalForest.x * (1.0 - g.tended) * (1.0 - g.water) * (1.0 - g.bare) * (1.0 - g.beach), g.regionalForest.y, g.temperature);
  }
  p.material = m;
  return p;
}
