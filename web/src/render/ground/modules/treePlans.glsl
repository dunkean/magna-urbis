// The same overhead images as forestSheets' horizontal planes (source column 11).
// The one-pixel transparent fallback selects the ordinary crown style without another shader program.
uniform highp sampler2D uForestPlans;

// One filtered fetch: cover, shade and share of leaves. `frame`: cell of the sheet and half width; `axis`: the way the tree is turned.
// facing: the way the foliage faces on the ground, and 1 where the picture tells it (the grown species in leaf).
vec3 planSample(bool grown, vec2 axis, vec2 d, vec2 frame, float aa, out vec3 facing) {
  facing = vec3(0.0);
  vec2 uv = 0.5 + vec2(dot(d, axis), dot(d, vec2(axis.y, -axis.x))) / (2.0 * frame.y);
  if (any(greaterThan(abs(uv - 0.5), vec2(0.5)))) return vec3(0.0);
  float lod = clamp(log2(max(1.0, 256.0 * aa / (1.5 * frame.y))) - 0.7, 0.0, 5.0);
  float inset = 0.505 * exp2(ceil(lod)) / 256.0;
  vec2 origin = vec2(mod(frame.x, PLAN_GRID.x), floor(frame.x / PLAN_GRID.x));
  vec4 t = textureLod(uForestPlans, (origin + clamp(uv, inset, 1.0 - inset)) / PLAN_GRID, lod);
  vec3 raw = t.rgb / max(t.a, 0.001);
  float leaf = frame.x > float(SPECIES_BARE[0]) + 0.5 ? 0.0 : sm(-0.012, 0.045, raw.g - raw.r);
  float shade = mix(clamp(raw.g / 0.27, 0.25, 1.8), clamp(2.04 * raw.g - 0.08, 0.22, 1.79), leaf);
  if (grown && leaf > 0.5) {
    // forestLooks.ts lookFacing. The top of the picture is the tree's own north.
    vec2 f = (raw.rb / max(0.02, raw.g) - vec2(0.45, 0.50)) / vec2(0.35, 0.45);
    f /= max(1.0, length(f));
    facing = vec3(f.x * axis - f.y * vec2(axis.y, -axis.x), 1.0);
    // What the sky and the sun give the standing crown seen from above (bodyLight); the ground's own light does the rest.
    shade *= 1.4;
  }
  return vec3(sm(0.12, 0.62, t.a), shade, leaf);
}
