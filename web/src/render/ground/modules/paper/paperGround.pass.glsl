// Tile pass "paper-ground": relief, ramp, grain, hatch and wood wash. oPaper0 = albedo rgb, height; oPaper1 = normal xyz,
// land share (0: the pixel is final). f32 bits, so later passes resume Rust's arithmetic exactly.
void main() {
  vec3 albedo, normal;
  float height;
  float land = paperGround(bakeWorld(), bakeFootprint(), albedo, normal, height);
  oPaper0 = uvec4(floatBitsToUint(albedo), floatBitsToUint(height));
  oPaper1 = uvec4(floatBitsToUint(normal), floatBitsToUint(land));
}
