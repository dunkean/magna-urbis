// Tile pass "land-cover" of the Physical looks: land.rs forest and zone finish into the water-site layout, as cover0..1 for land-finish.
void main() {
  ivec2 pixel = bakePixel();
  LandGround g = landUnpack(pixel);
  LandResult r = landForest(bakeWorld(), g, paintUnpack(pixel, g));
  waterSitePack(r.site, r.material, oCover0, oCover1);
}
