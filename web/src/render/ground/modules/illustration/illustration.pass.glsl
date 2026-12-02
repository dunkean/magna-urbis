// Final tile pass "illustration-wash": brushes/mod.rs render() per pixel (the foreground stamps are a separate product).
void main() {
  vec2 at = bakeWorld();
  float fp = bakeFootprint();
  // HeightPyramid::lod(footprint).round(): the level the wash samples its surface and relief from.
  int lod = int(floor(mHeightLodOf(fp) + 0.5));
  vec3 surface = mHeightSurface(at, lod);
  Material m = materialDefault();
  m.albedo = illusColor(at, surface.x, surface.yz, lod, fp);
  m.height = surface.x;
  m.normal = normalize(vec3(-surface.yz, 1.0));
  encodeMaterial(m);
}
