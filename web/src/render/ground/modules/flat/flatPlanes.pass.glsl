// Final tile pass "flat": MaterialSample { albedo, height, ..default } on every pixel (Rust sends it as constant planes).
void main() {
  Material m = materialDefault();
  m.albedo = uFlatAlbedo;
  m.height = uFlatHeight;
  encodeMaterial(m);
}
