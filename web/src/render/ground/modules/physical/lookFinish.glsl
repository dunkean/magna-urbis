// The Neural and brushed Multiscale finishes (neural.rs finish_land / blend_forest, multiscale.rs finish_brushes). Not yet in a pass: land-cover is at its size budget, so they need a land-finish pass (B-report.md).

// LandClassCover::sample: (open, clearing) shares of the retained occupation at this footprint.
vec2 lookLandClass(Occupation o, float fp) {
  float width = max(fp, 0.5 * o.cell);
  float open = o.cls == 4 || o.cls == 6 || o.cls == 10 ? 0.0 : clamp(o.open / width + 0.5, 0.0, 1.0);
  float clearing = o.clearing ? 1.0 : o.cls == 11 ? sm(-0.5 * width, 0.15 * width, o.open) : 0.0;
  return vec2(open, clearing);
}

// Appearance::finish_land for Neural (neural::finish_land) and brushed Multiscale (multiscale::finish_brushes).
void lookFinishLand(LandSite site, vec2 landClass, inout Material m) {
  int kind = uPhysicalLookKind;
  float cover = site.woodlandCover;
  if (kind == 2) {
    vec3 natural = mix(vec3(1.0), mix(vec3(1.055, 1.050, 1.135), vec3(0.995, 0.985, 1.135), sm(0.65, 0.97, cover)), sm(0.17, 0.64, cover));
    vec3 pigment = mix(mix(natural, vec3(0.971, 0.974, 0.998), landClass.x), vec3(1.23, 1.16, 1.24), landClass.y);
    float filtered = sm(0.9, 4.0, site.footprint) * (1.0 - m.snow) * (1.0 - site.waterCoverage) * (1.0 - site.beach);
    m.albedo = mix(m.albedo, m.albedo * pigment, filtered);
  } else if (kind == 3 && uPhysicalLookBrushes != 0) {
    float wood = sm(0.22, 0.62, cover);
    float filtered = sm(0.7, 6.0, site.footprint) * (1.0 - m.snow);
    m.albedo = mix(m.albedo, vec3(0.65, 0.71, 0.50), mix(0.015, 0.045, filtered) * wood * sm(0.0, 0.32, m.canopy));
    vec3 natural = mix(vec3(0.950, 0.919, 0.981), vec3(1.003, 1.025, 0.971), wood);
    vec3 pigment = mix(mix(natural, vec3(1.002, 0.963, 1.014), landClass.x), vec3(1.16, 1.04, 1.23), landClass.y);
    m.albedo = mix(m.albedo, m.albedo * pigment, filtered * (1.0 - site.beach) * (1.0 - site.waterCoverage));
    m.height = mix(m.height, site.height, sm(0.0, 0.15, m.canopy));
  }
}

// neural::blend_forest: Neural keeps its macro ground visible between the physical crowns.
void lookBlendNeural(Material ground, inout Material forest, float fp) {
  if (uPhysicalLookKind != 2) return;
  float cover = forest.canopy * (1.0 - sm(0.9, 4.0, fp));
  forest.albedo = mix(ground.albedo, forest.albedo, cover);
  forest.normal = normalize(mix(ground.normal, forest.normal, cover));
  forest.height = mix(ground.height, forest.height, cover);
  forest.roughness = mix(ground.roughness, forest.roughness, cover);
}
