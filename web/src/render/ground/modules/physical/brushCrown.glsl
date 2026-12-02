// variants/multiscale.rs brush(): the seeded brush silhouette (coverage) and luminance (ink) of a crown candidate. With the
// brushed Multiscale look (render3d-brush) ForestTile's Hit::add takes its alpha and ink from here instead of the crown outline.
uniform float uBrushCrowns; // 1 for Appearance::Multiscale { brushes: true } (Appearance::forest_brushes)

vec2 brushCrown(vec2 delta, float radius, float spacing, float aa, uint id, bool needle) {
  float extent = min(1.22 * radius, 1.12 * spacing);
  vec2 local = delta / max(extent, 0.001);
  if (max(abs(local.x), abs(local.y)) > 1.0) return vec2(0.0, 0.5);
  if ((id & 1u) != 0u) local.x = -local.x;
  vec2 q = vec2(local.x * (needle ? 1.24 : 1.03), local.y - 0.025);
  float coarse = noise3(vec3(3.5 * q, 0.0), id), fine = noise3(vec3(10.0 * q, 0.0), id + 1u);
  float softness = clamp(aa / extent, 0.04, 0.5);
  float edge = 0.79 + 0.16 * coarse + 0.04 * fine - length(q);
  return vec2(sm(-softness, softness, edge), clamp(0.54 + 0.17 * coarse + 0.05 * fine - 0.11 * q.y, 0.0, 1.0));
}
