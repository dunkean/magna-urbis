// The same overhead images as forestSheets' horizontal planes (source column 11).
// The one-pixel transparent fallback selects the ordinary crown style without another shader program.
uniform highp sampler2D uForestPlans;

// The model's frame, not the radius of a radial silhouette. Use the same phase and selection as standTree.
// The ground owns only the canopy height estimate, before the standing model's biome height cap.
vec2 planFrame(Crown c) {
  float phase = draw(c.id * 0x9e3779b9u, 0) * 6.2831853;
  float r = c.radius, h = c.height;
  bool acacia = false, palm = false;
  if (!c.needle && !c.scrub) {
    acacia = draw(c.formDraw, 0) < (zone() == 7 ? 0.75 : forestClimate().kind.z);
    if ((zone() == 9 || (c.riparian && (zone() == 7 || zone() == 8 || zone() == 10))) &&
        h >= 4.0 && h <= 32.0 && r <= 0.7 * h && draw(c.formDraw, 24) < 0.41) {
      float grove = sm(-0.06, 0.28, forestNoise(c.centre / 80.0, ivec2(0), landSeed() + 2617u).x);
      if (draw(c.formDraw, 24) < sm(16.0, 23.0, temperature()) * (0.03 + 0.38 * grove)) {
        palm = true;
      }
    }
  }
  vec2 model = forestFrame(phase, c.needle, acacia, palm);
  float row = model.x, span = model.y * r;
  if (row < 3.0 && uClimateSeason.y < 0.5) row += 9.0;
  // Stay within the existing cell search even for a very wide acacia.
  return vec2(row, min(span, 1.36 * c.spacing));
}

// One filtered fetch per candidate. Pack the winning model's detail for land-crown-shade in a spare half pair.
vec3 planSample(Crown c, vec2 d, vec2 frame, float aa) {
  vec2 uv = 0.5 + vec2(dot(d, c.phases.xy), dot(d, vec2(c.phases.y, -c.phases.x))) / (2.0 * frame.y);
  if (any(greaterThan(abs(uv - 0.5), vec2(0.5)))) return vec3(0.0);
  float lod = clamp(log2(max(1.0, 128.0 * aa / (1.5 * frame.y))) - 0.7, 0.0, 4.0);
  float inset = 0.505 * exp2(ceil(lod)) / 128.0;
  vec2 origin = vec2(mod(frame.x, 3.0), floor(frame.x / 3.0));
  vec4 t = textureLod(uForestPlans, (origin + clamp(uv, inset, 1.0 - inset)) / vec2(3.0, 4.0), lod);
  vec3 raw = t.rgb / max(t.a, 0.001);
  float leaf = frame.x >= 9.0 ? 0.0 : sm(-0.012, 0.045, raw.g - raw.r);
  float shade = mix(clamp(raw.g / 0.27, 0.25, 1.8), clamp(2.04 * raw.g - 0.08, 0.22, 1.79), leaf);
  return vec3(sm(0.12, 0.62, t.a), shade, leaf);
}
