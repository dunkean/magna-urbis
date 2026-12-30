// The same overhead images as forestSheets' horizontal planes (source column 11).
// The one-pixel transparent fallback selects the ordinary crown style without another shader program.
uniform highp sampler2D uForestPlans;

// The model's frame, not the radius of a radial silhouette. Use the same phase and selection as standTree.
// The ground owns only the canopy height estimate, before the standing model's biome height cap.
vec2 planFrame(Crown c) {
  float phase = draw(c.id * 0x9e3779b9u, 0) * 6.2831853;
  float pick = fract(phase * 3.77);
  float r = c.radius, h = c.height;
  float row = c.needle ? 4.0 + step(0.5, pick) : r < 0.19 * h && pick < 0.46 ? 1.0 : floor(pick * 3.0);
  float span = clamp(h * (c.needle ? 0.305 : 0.41), r * 1.12, r * (c.needle ? 1.77 : 1.85));
  if (!c.needle) {
    bool acacia = draw(c.formDraw, 0) < (zone() == 7 ? 0.75 : forestClimate().kind.z);
    if (acacia) {
      row = pick < 0.54 ? 3.0 : 6.0;
      span = clamp(h * (row == 3.0 ? 0.86 : 0.76), 1.16 * r, 2.08 * r);
    }
    if ((zone() == 9 || (c.riparian && (zone() == 7 || zone() == 8 || zone() == 10))) &&
        h >= 4.0 && h <= 32.0 && r <= 0.7 * h && draw(c.formDraw, 24) < 0.41) {
      float grove = sm(-0.06, 0.28, forestNoise(c.centre / 80.0, ivec2(0), landSeed() + 2617u).x);
      if (draw(c.formDraw, 24) < sm(16.0, 23.0, temperature()) * (0.03 + 0.38 * grove)) {
        row = 7.0 + step(0.52, pick);
        span = clamp(h * (row == 7.0 ? 0.37 : 0.46), 1.03 * r, 1.39 * r);
      }
    }
    if (row < 3.0 && uClimateSeason.y < 0.5) row += 9.0;
  }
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
