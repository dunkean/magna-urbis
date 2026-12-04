// Tile pass "paper-marks" (plain wood marks, footprints under PAPER_MARK_FOOTPRINT): oPaperMarks0 = albedo rgb after the marks.
void main() {
  vec3 color = uintBitsToFloat(tPaper0().rgb);
  float land = uintBitsToFloat(tPaper1().w);
  vec2 world = bakeWorld();
  float fp = bakeFootprint();
  float visible = paperMarkVisibility(fp);
  if (land > 0.0 && visible > 0.0) {
    Occupation o = occAt(world);
    // A little past the wood's edge: the shadows of its southeastern marks fall there.
    if (paperWooded(o, fp + 6.0) && o.woods > -3.0) color = paperMarks(color, world, fp, visible);
  }
  oPaperMarks0 = uvec4(floatBitsToUint(color), 0u);
}
