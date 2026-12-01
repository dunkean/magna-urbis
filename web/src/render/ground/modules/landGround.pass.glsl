// Tile pass "land-ground": micro relief, open ground and ground detail from the LandSiteSub and LandEnv words (outputs oLand0..3, RGBA32UI).
void main() {
  ivec2 pixel = bakePixel();
  landPack(landGround(bakeWorld(), siteUnpack(pixel), envUnpack(pixel)), oLand0, oLand1, oLand2, oLand3);
}
