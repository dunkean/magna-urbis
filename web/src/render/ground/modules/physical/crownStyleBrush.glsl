// The brushed Multiscale crown style (render3d-brush, forest.rs Hit::add with brushes true), selected by the physical-looks
// family in place of crownStyle.glsl. Without brushes (uBrushCrowns 0) it is the plain outline.

float crownAlpha(Crown c, vec2 world, float radius, float dist, float aa) {
  return uBrushCrowns > 0.0 ? brushCrown(world - c.centre, c.radius, c.spacing, aa, c.id, c.needle).x : clamp((radius - dist) / aa + 0.5, 0.0, 1.0);
}

// CrownHit::ink of the crown the search kept, in w1.z. It is the same deterministic brush as in crownAlpha, re-evaluated for
// the one kept crown so the Hit struct needs no extra field. Rust passes the un-leaned delta world - centre.
uint crownInkWord(Hit h) {
  if (uBrushCrowns <= 0.0 || !h.has) return 0u;
  float fp = max(bakeFootprint(), 0.02);
  return packHalf2x16(vec2(brushCrown(bakeWorld() - h.crown.centre, h.crown.radius, h.crown.spacing, fp * 0.75, h.crown.id, h.crown.needle).y, 0.0));
}
