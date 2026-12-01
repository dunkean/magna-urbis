// The material and the LandSite fields water reads, packed between the last land pass and the water passes (two RGBA32UI words).
// The land-cover pass calls waterSitePack(r.site, r.material, oWater0, oWater1); water passes read them at the same pixel through
// tWater0() / tWater1(). LandSite itself stays in land.glsl. Fields water never reads (sediment, beach, waterCoverage, woodlandCover)
// are not packed and read back as zero. resolvedCrown is always Some on land in Rust (land.rs sets Some(0) when crowns are off).

uint sitePk4(vec4 v) {
  uvec4 b = uvec4(floor(clamp(v, 0.0, 1.0) * 255.0 + 0.5));
  return b.x | b.y << 8 | b.z << 16 | b.w << 24;
}

vec4 siteUpk4(uint w) {
  return vec4(uvec4(w, w >> 8, w >> 16, w >> 24) & 255u) / 255.0;
}

// Word 0: albedo rg, albedo b + temperature (halves), normal xy + resolved crown + inside (unorm8; the planes store normals as
// unorm8 anyway), material height (f32). Word 1: liquid, ice, snow, roughness (unorm8), land height (f32: sea cover needs
// centimetres near 0 m), gradient (halves), canopy, sand, moisture, mineral (unorm8). Moisture is only read through
// smooth(0.1, 1.0, moisture), so clamping it to 1 is exact.
void waterSitePack(LandSite s, Material m, out uvec4 w0, out uvec4 w1) {
  w0 = uvec4(packHalf2x16(m.albedo.rg), packHalf2x16(vec2(m.albedo.b, s.temperature)), sitePk4(vec4(0.5 + 0.5 * m.normal.xy, s.resolvedCrown, s.inside ? 1.0 : 0.0)), floatBitsToUint(m.height));
  w1 = uvec4(sitePk4(vec4(m.liquid, m.ice, m.snow, m.roughness)), floatBitsToUint(s.height), packHalf2x16(s.gradient), sitePk4(vec4(m.canopy, s.sand, s.moisture, s.mineral)));
}

void waterSiteUnpack(uvec4 w0, uvec4 w1, out LandSite s, out Material m) {
  vec2 rg = unpackHalf2x16(w0.x), bt = unpackHalf2x16(w0.y);
  vec4 n = siteUpk4(w0.z), q = siteUpk4(w1.x), c = siteUpk4(w1.w);
  vec2 nxy = n.xy * 2.0 - 1.0;
  m = Material(vec3(rg, bt.x), c.x, vec3(nxy, sqrt(max(1.0 - dot(nxy, nxy), 0.0))), uintBitsToFloat(w0.w), q.x, q.y, q.z, q.w);
  s = LandSite(bakeWorld(), n.w > 0.5, bakeFootprint(), uintBitsToFloat(w1.y), unpackHalf2x16(w1.z), bt.y, c.y, c.z, c.w, vec3(0.0), 0.0, 0.0, n.z, 0.0);
}
