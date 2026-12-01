// Tile pass "land-crown-shade": shades the land-crowns Hit over the LandGround words (outputs oShade0..1, RGBA32UI). Skipped with land-crowns.
void main() {
  shadePack(crownShade(bakeWorld(), landUnpack(bakePixel())), oShade0, oShade1);
}
