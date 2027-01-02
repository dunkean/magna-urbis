// Half width of a tree's pictures, in planting radii. The flat map and the standing tree share it. Neither uses the height: the terrain knows
// the height of the stand, the tree its own after the limits of its biome and of its clearing.
float forestSpan(float phase, int species) {
  return SPECIES_SPAN[species] * (species == 0 ? 1. : .93 + .14 * fract(phase * 2.19));
}
