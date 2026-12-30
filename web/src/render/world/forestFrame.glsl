// The terrain knows uncapped stand height, while the instance has its final
// biome and clearance limits. Neither height should select a different tree.
// Return atlas row and half-width, in planting-radius units.
vec2 forestFrame(float phase, bool needle, bool acacia, bool palm) {
  float pick = fract(phase * 3.77);
  float spread = fract(phase * 2.19);
  if (palm) return vec2(7. + step(.52,pick), 1.18 + .19 * spread);
  if (acacia) return vec2(pick < .54 ? 3. : 6., 1.78 + .29 * spread);
  if (needle) return vec2(4. + step(.5,pick), 1.48 + .28 * spread);
  return vec2(floor(pick * 3.), 1.24 + .37 * spread);
}
