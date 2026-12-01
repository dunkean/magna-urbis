// forest.rs crown pigments shared by the paint pass (apply_regional_forest) and the forest pass.

const float BARE = 0.085;

float crownShow(float leaf) {
  return leaf + BARE * (1.0 - leaf);
}

float snowLoad(float needle) {
  return mix(0.62, 0.506, needle);
}

vec3 seasonalGuide(vec3 closed, float needle, float leaf, float temperature) {
  vec3 evergreen = mix(vec3(0.16, 0.235, 0.14), vec3(0.12, 0.205, 0.15), needle);
  vec3 brown = mix(vec3(0.34, 0.29, 0.215), vec3(0.43, 0.335, 0.205), sm(4.0, 12.0, temperature));
  return closed * mix(brown, evergreen, sm(0.3, 0.9, leaf)) / evergreen;
}

vec3 woodMean(vec3 crown, float leaf) {
  return mix(crown, vec3(0.21, 0.18, 0.16), (1.0 - leaf) * BARE / max(crownShow(leaf), 0.001));
}

// forest::apply_regional_forest
void applyRegionalForest(inout Material m, vec3 closed, float cover, float needle, float temperature) {
  float leaf = mix(uClimateSeason.y, 1.0, needle * (1.0 - uClimateYear.y));
  float frost = m.snow * (uClimateWorld.x / 0.7) * snowLoad(needle);
  vec3 canopy = mix(woodMean(seasonalGuide(closed, needle, leaf, temperature), leaf), vec3(0.72, 0.79, 0.77), frost);
  m.albedo = toDisplay(mix(toLinear(m.albedo), toLinear(canopy), cover * crownShow(leaf)));
}
