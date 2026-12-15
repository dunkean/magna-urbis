// render/orchardRows.ts: the same staggered fruit trees, gaps and crown sizes on the ground and in the tilted view.
vec2 orchardAxisAt(uvec4 holding) {
  float angle = (float(holding.g) / 256.0 - 0.5) * 3.14159265;
  return vec2(cos(angle), sin(angle));
}

uvec4 orchardHoldingAt(vec2 world) {
  int n = textureSize(uLandDetail, 0).x;
  float cell = byteCell(uLandDetail, uLandDetailRect);
  return texelFetch(uLandDetail, clamp(ivec2((world - uLandDetailRect.xy) / cell), 0, n - 1), 0);
}

bool orchardPoint(ivec2 cell, vec2 axis, int kind, out vec2 centre, out float radius, out uint brushHash) {
  uint h = fhash(ivec3(cell, 877), landSeed());
  if ((h >> 24) >= (kind == 6 ? 154u : kind == 7 ? 256u : 225u)) return false;
  vec2 lattice = (vec2(cell) + 0.5 + (vec2(draw(h, 0), draw(h, 8)) - 0.5) * vec2(0.52, 0.31)) * 8.0;
  centre = axis * lattice.x + vec2(-axis.y, axis.x) * lattice.y;
  radius = (1.85 + 1.35 * draw(h, 16)) * (kind == 6 ? 0.85 : 1.0);
  brushHash = fhash(ivec3(cell, 878), landSeed());
  return true;
}

bool orchardRooted(vec2 centre, vec2 axis, float radius) {
  if (!rectContains(uLandDetailRect, centre)) return false;
  uvec4 holding = orchardHoldingAt(centre);
  Occupation place = occAt(centre);
  return dot(orchardAxisAt(holding), axis) > 0.9999 && float(holding.a) * (6.0 / 255.0) > radius * 1.2 && place.cls == 4 && !place.rootless;
}
