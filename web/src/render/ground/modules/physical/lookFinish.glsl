// The Neural, brushed Multiscale and PaperWash finishes (neural.rs finish_land / blend_forest, multiscale.rs finish_brushes,
// paper_wash.rs apply). Not yet in a pass: land-cover is at its size budget, so they need a land-finish pass (B-report.md).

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

// paper_wash.rs apply. ctx = PaperContext (woods_far, woods_near, commons, tended), with bare_ink apart.
void lookPaperWash(LandSite site, vec4 ctx, float bareInk, inout Material m) {
  vec3 color = m.albedo;
  float lightness = dot(color, vec3(0.30, 0.59, 0.11));
  float wood = (1.0 - sm(0.19, 0.31, lightness)) * (1.0 - sm(0.0, 0.07, color.r - color.g));
  vec3 open = mix(vec3(0.60, 0.55, 0.38), vec3(0.80, 0.74, 0.57), sm(0.25, 0.60, lightness));
  open *= mix(vec3(1.0), clamp(color / max(lightness, 0.05), 0.75, 1.25), 0.25);
  vec3 forest = mix(vec3(0.16, 0.18, 0.05), vec3(0.31, 0.33, 0.12), sm(0.06, 0.30, lightness));
  float share = sm(0.40, 0.74, ctx.x);
  float shade = mix(share, sm(0.40, 0.74, ctx.y), 0.5) * (1.0 - 0.85 * ctx.w);
  open = mix(open, vec3(0.47, 0.45, 0.27), 0.6 * ctx.z);
  open = mix(open, vec3(0.33, 0.34, 0.16), shade * 0.9);
  forest = mix(mix(forest, vec3(0.40, 0.39, 0.20), 0.75), forest, sm(0.15, 0.9, share));
  vec3 pigment = mix(open, forest, wood);
  // A little more ink settles where the temperate woodland washes overlap (no zone counts as temperate).
  if (zone() <= 0) pigment *= 1.0 - 0.025 * shade * (1.0 - m.snow);
  vec3 wash = mix(pigment, vec3(0.26, 0.235, 0.21), bareInk);
  float grain = uPhysicalLookPaper.w;
  float fibre = grain > 0.0 ? 1.0 + grain * noise3(vec3(site.world / max(site.footprint * 2.3, 0.4), 0.0), landSeed() + 1151u) : 1.0;
  wash = wash * (uPhysicalLookPaper.rgb / (vec3(238.0, 226.0, 195.0) / 255.0)) * fibre;
  vec3 hue = color * dot(wash, vec3(0.2126, 0.7152, 0.0722)) / max(dot(color, vec3(0.2126, 0.7152, 0.0722)), 0.02);
  m.albedo = mix(wash, hue, max(-sin(6.2831855 * uClimateSeason.x), 0.0) * m.canopy);
}
