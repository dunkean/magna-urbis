// Tile pass "land-holding": crop holdings from the LandGround words (output oHolding0, RGBA32UI). Skipped when the source has no land-detail raster.
void main() {
  holdingPack(landHolding(bakeWorld(), landUnpack(bakePixel())), oHolding0);
}
