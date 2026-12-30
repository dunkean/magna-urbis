// Painter::water_wash: sea and freshwater pigment by distance from the shore, with footprint-filtered contour lines.
vec3 paintWaterWash(vec2 at, float distance, float shelf, float fp, bool sea) {
  uint seed = paintSeed();
  float scale = min(shelf / uPaintShape.z, 1.0);
  float broad = pattern(at, uPaintedWash_broadWavelength * scale, fp, seed + uPaintedWash_broadSalt), bloom = pattern(at, uPaintedWash_bloomWavelength * scale, fp, seed + uPaintedWash_bloomSalt);
  float pigment = pattern(at, uPaintedWash_pigmentWavelength * scale, fp, seed + uPaintedWash_pigmentSalt);
  float shallow = sm(0.0, shelf * 0.96, distance + 22.0 * scale * bloom);
  float deep = sm(shelf * 0.52, shelf * 4.1, distance + scale * (84.0 * broad + 23.0 * bloom));
  // Broad soft washes carry the variation; the fine pigment stays faint so open water reads calm, not speckled.
  vec3 wash = prmix(prmix(uPaintSeaShallow, uPaintSeaMiddle, shallow), uPaintSeaDeep, deep) + (0.042 * broad + 0.02 * bloom + (0.003 + 0.25 * uPaintShape.x) * pigment);
  float aa = max(0.66 * fp, 0.5 * scale), stroke = sqrt(scale), ink = 0.0;
  float overview = sea ? sm(1.2, 6.0, fp) : 0.0;
  for (int k = 0; k < 4 + uLoopZero; k++) {
    // The offshore lines wander with the washes and thin out in places, as a hand keeps them only roughly parallel.
    float wander = float(k) * scale * (7.0 * broad + 3.5 * bloom);
    float edge = (k == 0 ? 4.0 * stroke : shelf * (k == 1 ? 0.24 : k == 2 ? 0.55 : 1.03)) + wander;
    float width = stroke * (k == 0 ? 1.8 : k == 1 ? 1.55 : k == 2 ? 1.4 : 1.25) * (k == 0 ? 1.0 : 0.75 + 0.5 * sm(-0.4, 0.4, bloom + 0.5 * broad));
    // Break the offshore lines into stretches, and fade their real width when they become smaller than the pixel.
    float breaks = sm(-0.32 + 0.16 * float(k), 0.55, broad + 0.64 * bloom);
    float detail = k == 0 ? mix(1.0, 0.6, overview) : mix(1.0, 0.13 + 0.65 * breaks, overview);
    float sampledWidth = sea ? width : max(width, aa * 0.25);
    ink += detail * (k == 0 ? 0.72 : k == 1 ? 0.52 : k == 2 ? 0.43 : 0.36) * paintLine(distance - edge, sampledWidth, aa);
  }
  // A darker keyline at the water's edge with a thin strip of light
  // just offshore. Fade the pair before the marks overlap in one pixel.
  float lip = paintLine(distance, sea ? 1.6 : 0.92, aa);
  float glint = paintLine(distance - (sea ? 5.2 : 2.3), sea ? 1.45 : 0.58, aa);
  float keep = 1.0 - sm(1.7, 5.5, fp);
  wash = prmix(wash, uPaintSeaDeep * 0.68, lip * keep * 0.63);
  return prmix(wash, uPaintWaterLine, min((ink * 0.79 + glint * keep * 0.52) * uPaintRows.y, 1.0));
}

// The end of the Painted map (pass painted-compose): fresh water with the painted wash as its pigment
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
  // Crowns rooted on dry ground spill over the fresh water and the shore, shadow included (the owner's reference look).
  // Open-sea pixels have no crowns (k 1, c 0).
  m.albedo = m.albedo * crowns.w + crowns.rgb;
  m.height += bump;
  m.albedo *= PAINT_MAP_VALUE;
  return m;
}
