// land.rs stage 2b, first half: the stand stage of ForestTile::apply (forestStand), written as the ForestStand words.

// The stand stage of ForestTile::apply under landForest's condition, a no-op stand elsewhere.
ForestStand landStand(vec2 world, LandGround g, LandPaint p) {
  if (!g.inside || uPhysicalLookKind == 1 || uLandForest.y <= 0.0 || !mHasForestField()) return standState(-1.0);
  Paint paint = p.paint;
  return forestStand(world, ForestMaterial(g.open, paint.on ? paintGuide(paint, g.open) : g.open, paint, occAt(world), g.closed, g.woods, g.flats, g.sediment, g.flr, g.beach, g.water, g.bare, g.groundGradient, g.temperature, lookPhysicalCanopy()), p.material);
}
