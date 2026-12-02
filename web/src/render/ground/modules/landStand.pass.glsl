// Tile pass "land-stand": the stand mean and mosaic of ForestTile::apply from the LandGround and LandPaint words (outputs oStand0..2, RGBA32UI).
void main() {
  ivec2 pixel = bakePixel();
  LandGround g = landUnpack(pixel);
  ForestStand s = landStand(bakeWorld(), g, paintUnpack(pixel, g));
  standPack(s, oStand0, oStand1, oStand2);
}
