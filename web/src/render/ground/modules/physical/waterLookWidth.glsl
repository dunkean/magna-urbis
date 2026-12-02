// water/recipe.rs RiverWidth for the river capsules, apart from the colour looks so the land passes that query rivers stay small.
uniform int uWaterLookWidth; // 0 physical, 1 cartographic or thinned (screen-width threads)

// RiverWidth::radius: cartographic and thinned threads keep a minimum screen width.
vec2 waterLookRadius(vec2 radius, float fp) {
  if (uWaterLookWidth == 0) return radius;
  vec2 screen = min(0.35 + 0.4 * log2(max(2.0 * radius, 6.0) / 6.0), 3.2);
  return max(radius, 0.5 * fp * screen);
}
