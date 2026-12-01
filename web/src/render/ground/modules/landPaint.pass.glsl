// Tile pass "land-paint": occupation paint and regional forest over the LandGround and Holding words (outputs oPaint0..1, RGBA32UI).
void main() {
  ivec2 pixel = bakePixel();
  paintPack(landPaint(bakeWorld(), landUnpack(pixel), holdingUnpack(pixel)), oPaint0, oPaint1);
}
