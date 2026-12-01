// Tile pass "land-cover" for testing without water: stands and crowns, zone finish, material planes.
// The real final pass is A's physical main: landForest(...) then C's water stage, then encodeMaterial.
void main() {
  ivec2 pixel = bakePixel();
  LandGround g = landUnpack(pixel);
  encodeMaterial(landForest(bakeWorld(), g, paintUnpack(pixel, g)).material);
}
