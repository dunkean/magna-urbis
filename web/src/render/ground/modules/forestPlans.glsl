// The model's frame, not the radius of a radial silhouette: cell of the plan sheet and half width, with the phase and the species of standTree.
// The ground owns only the canopy height estimate, before the standing model's biome height cap.
vec2 planFrame(inout Crown c) {
  float phase = draw(c.id * 0x9e3779b9u, 0) * 6.2831853, pick = fract(phase * 3.77);
  float r = c.radius, h = c.height;
  if (!c.needle && !c.scrub) {
    if (!STAND_THORNS[int(uClimateGiant.z)] && draw(c.formDraw, 0) < forestClimate().kind.z) c.species = pick < 0.54 ? 12 : 13;
    if ((zone() == 9 || (c.riparian && (zone() == 7 || zone() == 8 || zone() == 10))) &&
        h >= 4.0 && h <= 32.0 && r <= 0.7 * h && draw(c.formDraw, 24) < 0.41) {
      float grove = sm(-0.06, 0.28, forestNoise(c.centre / 80.0, ivec2(0), landSeed() + 2617u).x);
      if (draw(c.formDraw, 24) < sm(16.0, 23.0, temperature()) * (0.03 + 0.38 * grove)) c.species = pick < 0.52 ? 14 : 15;
    }
  }
  float cell = float(c.species);
  // The second fir, and the crowns that lose their leaves.
  if (c.species == 0 ? pick >= 0.5 : SPECIES_BARE[c.species] > 0 && uClimateSeason.y < 0.5) cell = float(SPECIES_BARE[c.species]);
  if (isLarch(c) && uClimateSeason.y < 0.5) cell = BARE_LARCH;
  // Stay within the existing cell search even for a very wide acacia.
  return vec2(cell, min(forestSpan(phase, c.species) * r, 1.36 * c.spacing));
}
