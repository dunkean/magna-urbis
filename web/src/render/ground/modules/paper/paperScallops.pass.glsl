// Tile pass "paper-scallops" (scalloped wood marks, footprints under 4 m): oPaperScallops0 = albedo rgb after the marks.
void main() {
  vec3 color = uintBitsToFloat(tPaper0().rgb);
  float land = uintBitsToFloat(tPaper1().w);
  vec2 world = bakeWorld();
  float fp = bakeFootprint();
  float visible = paperScallopVisibility(fp);
  if (land > 0.0 && visible > 0.0) {
    Occupation o = occAt(world);
    if (paperWooded(o, fp) && o.woods > 0.0) color = paperScallops(color, world, fp, visible);
  }
  oPaperScallops0 = uvec4(floatBitsToUint(color), 0u);
}
