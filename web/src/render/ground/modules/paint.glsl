// occupation.rs Paint as the forest stage reads it (guide, apply_albedo), and the paint-pass result.

struct Paint {
  bool on;
  vec3 target;
  float roughness;
  float opacity;
  float extraSnow;
  vec2 slope; // weighted furrows and open vegetation, applied before packing
  float marsh;
  float orchard;
  float heath;
};

vec3 paintGuide(Paint p, vec3 open) {
  return mix(mix(open, p.target, p.opacity), vec3(0.88, 0.91, 0.91), p.extraSnow);
}

vec3 paintAlbedo(Paint p, vec3 albedo, float flr) {
  // Floor modulation belongs in linear light so shadows preserve the crop palette.
  return mix(mix(albedo, toLinear(p.target) * flr, p.opacity), toLinear(vec3(0.88, 0.91, 0.91)) * flr, p.extraSnow);
}

// The paint pass result: the material after occupation paint and regional forest, and the paint the forest stage blends with.
struct LandPaint {
  Material material;
  Paint paint;
};
