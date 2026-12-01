// Tile pass "land-env": environment, snow and landforms from the LandSiteSub words (outputs oEnv0..1, RGBA32UI).
void main() {
  envPack(landEnv(bakeWorld(), siteUnpack(bakePixel())), oEnv0, oEnv1);
}
