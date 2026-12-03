// Final tile pass "paper-finish": the marks' albedo where a mark pass ran (same rule as its skip), the cavern ink and the
// coast blend, then the three ground planes.
void main() {
  uvec4 a = tPaper0(), b = tPaper1();
  Material m = materialDefault();
  m.albedo = uintBitsToFloat(a.rgb);
  m.height = uintBitsToFloat(a.w);
  m.normal = uintBitsToFloat(b.rgb);
  float land = uintBitsToFloat(b.w);
  if (land > 0.0) {
    float fp = bakeFootprint();
    if (fp < PAPER_MARK_FOOTPRINT && uPaperSymbols == 1) m.albedo = uintBitsToFloat(tPaperMarks0().rgb);
    if (fp < PAPER_SCALLOP_FOOTPRINT && uPaperSymbols == 2) m.albedo = uintBitsToFloat(tPaperScallops0().rgb);
    paperFinish(bakeWorld(), fp, land, m);
  }
  encodeMaterial(m);
}
