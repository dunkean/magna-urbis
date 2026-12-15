// The end of painted_map.rs Painter::sample (pass painted-compose): fresh water with the painted wash as its pigment
// (apply_with_freshwater_pigment), the sea wash beyond the shore, and the map value grade.

const float PAINT_MAP_VALUE = 0.94;

// crowns: painted-trees' crown layer (rgb c, w k) and height bump, laid after the water so bank crowns overhang it.
Material paintedCompose(vec2 at, float fp, LandSite s, Material m, WaterFresh w, vec4 sheet, vec4 crowns, float bump) {
  if (!mHeightContains(at)) {
    m = materialDefault();
    m.albedo = uPaintGrass * PAINT_MAP_VALUE;
    return m;
  }
  float coast = uPaintFlora.w > 0.0 && mHasCoast() ? mCoast(at) : -1e30;
  bool fresh = coast < fp && w.touched;
  Fresh f = w.f;
  float freeze = 0.0;
  if (fresh) {
    m.albedo = w.inland;
    if (f.ice.freeze > 0.001) {
      freeze = f.wet * sheet.a;
      m.albedo = mix(m.albedo, sheet.rgb, freeze);
      f.wet *= 1.0 - sheet.a;
    }
  }
  // The two washes a pixel may need, from one call site: the freshwater pigment by bank distance, then the sea by coast distance.
  for (int j = 0; j < 2 + uLoopZero; j++) {
    bool sea = j == 1;
    if (sea ? coast <= -fp : !fresh) continue;
    vec3 wash = sea || f.wet > 0.0 ? paintWaterWash(at, sea ? coast : f.bank, sea ? uPaintShape.z : uPaintedWash_freshShelf, fp, sea) : vec3(0.0);
    if (!sea) {
      if (f.wet > 0.0) m.albedo = mix(m.albedo, wash, f.wet);
      waterSurface(m, w.interior ? w.lakeLevel : s.height, w.interior ? 1 : 2, f.wet, freeze, f.foam, vec2(0.0));
      continue;
    }
    if (coast >= fp) {
      m = materialDefault();
      m.albedo = wash;
      m.liquid = 1.0;
      break;
    }
    float cover = sm(-0.55 * fp, 0.55 * fp, coast);
    m.albedo = prmix(m.albedo, wash, cover);
    m.height *= 1.0 - cover;
    m.normal = normalize(prmix(m.normal, vec3(0.0, 0.0, 1.0), cover));
    m.liquid = rmix(m.liquid, 1.0, cover);
    m.canopy *= 1.0 - cover;
    m.ice *= 1.0 - cover;
  }
  // Crowns rooted on dry ground spill over the fresh water and the shore, shadow included (the owner's reference look; Rust
  // painted_map.rs keeps crown ink off the water). Open-sea pixels have no crowns (k 1, c 0).
  m.albedo = m.albedo * crowns.w + crowns.rgb;
  m.height += bump;
  m.albedo *= PAINT_MAP_VALUE;
  return m;
}
