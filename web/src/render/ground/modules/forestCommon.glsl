// forest.rs pieces shared by the crown search pass and the forest pass: tables, stand density and radius, galleries, occupation trees, forest noise, Crown and Hit.

const float PATCH_CDF[17] = float[17](0.0, 0.0, 0.0001, 0.001, 0.0085, 0.0401, 0.1202, 0.2729, 0.5009, 0.7274, 0.8801, 0.9598, 0.9914, 0.999, 0.9999, 1.0, 1.0);
const float CROWN_CDF[17] = float[17](0.0, 0.0, 0.0, 0.0005, 0.0063, 0.0336, 0.1125, 0.2742, 0.4998, 0.7261, 0.8874, 0.9665, 0.9936, 0.9994, 1.0, 1.0, 1.0);

// table(): (value, delta) by linear interpolation; `crown` picks CROWN_CDF over PATCH_CDF.
vec2 cdf(float index, bool crown) {
  int i = min(int(index), 15);
  float a = crown ? CROWN_CDF[i] : PATCH_CDF[i], b = crown ? CROWN_CDF[i + 1] : PATCH_CDF[i + 1];
  return vec2(a + (b - a) * (index - float(i)), b - a);
}

float draw(uint h, int shift) {
  return (float((h >> shift) & 255u) + 0.5) / 256.0;
}

float standDensity(Stand st) {
  float c = min(st.cover, 0.985);
  Climate k = st.climate;
  float kappa = mix(0.25, 0.78, sm(0.9, 1.8, k.humid)) * mix(0.55, 1.0, sm(3.0, 10.0, st.height)) * mix(1.0, 0.85, st.needle) * (1.0 - 0.6 * k.trop) * (1.0 - 0.5 * k.kind.x) * (1.0 - 0.85 * k.kind.z);
  return c + kappa * (1.0 - 0.5 * sm(0.55, 0.9, c)) * (0.985 - c);
}

float gallery(vec2 mw) {
  if (mw.x < 0.0 || mw.y <= 0.0) return 0.0;
  return (0.55 + 0.35 * sm(8.0, 36.0, mw.y)) * (1.0 - 0.6 * sm(0.35, 1.0, 1.0 - mw.x / max(mw.y, 1.0)));
}

// ForestField::bank_margin. The texel offsets interpolate as vectors, exact along one reach. Where the four corners point
// at different banks (between two channels, inside a meander, or at the envelope's outer edge, whose texels hold the
// 255 fill) the interpolated vector collapses towards zero and drew a false gallery line far from any river (about the
// 48 m + 3 cells envelope reach). The distance is held at the interpolated corner distances, less the half texel by which
// the kink of a centreline or bank legitimately parts them. terrain3dTrees.ts bankAt is the CPU twin.
vec2 bankMargin(vec2 world) {
  if (!bankHere(world)) return vec2(-1000.0, 0.0);
  ivec4 c;
  vec2 f = bilinearAt(world, uBankRect, textureSize(uBank, 0).x, c);
  vec4 a = vec4(texelFetch(uBank, c.xy, 0)), b = vec4(texelFetch(uBank, c.zy, 0)), d = vec4(texelFetch(uBank, c.xw, 0)), e = vec4(texelFetch(uBank, c.zw, 0));
  vec4 m = bilinearMix4(a, b, d, e, f);
  float cell = standCell(), metres = (48.0 + 3.0 * cell) / 127.0;
  float corners = bilinearMix(length(a.xy - 128.0), length(b.xy - 128.0), length(d.xy - 128.0), length(e.xy - 128.0), f);
  float width = m.z / 2.0;
  return vec2(width - max(length(m.xy - 128.0), corners - 0.5 * cell / metres) * metres, width);
}

float beachAt(vec2 world) {
  return mHasBeach() ? mBeach(world) : 0.0;
}

float occAllow(Occupation o, float height) {
  float a = o.cls == 2 ? 0.02 : o.cls == 3 ? 0.05 : o.cls == 6 ? 0.12 : o.cls == 7 ? 0.03 : 0.0;
  return a * sm(2.0, 6.0, height);
}

vec3 forestNoise(vec2 point, ivec2 offset, uint seed) {
  vec2 base = floor(point);
  vec2 p = point - base;
  ivec2 c = ivec2(base) + offset;
  uint s = seed ^ 0x6a09e667u;
  uint ha = fhash(ivec3(c, 991), s), hb = fhash(ivec3(c + ivec2(1, 0), 991), s), hc = fhash(ivec3(c + ivec2(0, 1), 991), s), hd = fhash(ivec3(c + 1, 991), s);
  vec2 a = vec2(draw(ha, 0), draw(ha, 8)) * 2.0 - 1.0, b = vec2(draw(hb, 0), draw(hb, 8)) * 2.0 - 1.0;
  vec2 cc = vec2(draw(hc, 0), draw(hc, 8)) * 2.0 - 1.0, d = vec2(draw(hd, 0), draw(hd, 8)) * 2.0 - 1.0;
  float n00 = dot(a, p), n10 = dot(b, p - vec2(1, 0)), n01 = dot(cc, p - vec2(0, 1)), n11 = dot(d, p - 1.0);
  float k = n00 - n10 - n01 + n11;
  vec2 u = vec2(quintic(p.x), quintic(p.y));
  vec2 du = 30.0 * p * p * (p * (p - 2.0) + 1.0);
  vec2 g = a + u.x * (b - a) + u.y * (cc - a) + u.x * u.y * (a - b - cc + d);
  return vec3(n00 + u.x * (n10 - n00) + u.y * (n01 - n00) + u.x * u.y * k, g + du * vec2(n10 - n00 + u.y * k, n01 - n00 + u.x * k));
}

float occHedge(Occupation o, float height, float dry, vec2 world, uint seed) {
  if (o.cls < 1 || o.cls > 3 || height <= 3.0 || dry >= 1.0) return 0.0;
  float hedgeNoise = forestNoise(world / 45.0, ivec2(0), seed + 1229u).x;
  return mix(0.16, 0.94, sm(-0.2, 0.2, hedgeNoise)) * sm(3.0, 8.0, height) * (1.0 - dry);
}

// patch() and, when lobe is true, the 14 m edge lobe noise of ForestTile::apply: one forestNoise call site in a short loop
// (each call was an inlined copy for FXC). The lobe comes back in w.
vec4 forestPatchLobe(vec2 world, uint seed, bool lobe) {
  vec3 n[2];
  float l = 0.0;
  for (int i = 0; i < (lobe ? 3 : 2) + uLoopZero; i++) {
    vec2 p = i == 0 ? world / 56.0 : i == 1 ? vec2(dot(world, vec2(0.83, -0.21)) / 210.0 + 43.1, dot(world, vec2(0.39, 1.27)) / 210.0 - 17.7) : world / 14.0 + vec2(17.3, -41.9);
    vec3 v = forestNoise(p, i == 1 ? ivec2(7919, -4421) : ivec2(0), seed);
    if (i == 0) n[0] = v;
    else if (i == 1) n[1] = v;
    else l = v.x;
  }
  vec3 fine = n[0], m = n[1];
  return vec4(0.5 * fine.x + 0.866 * m.x, 0.5 * fine.yz / 56.0 + 0.866 * vec2(0.83 * m.y + 0.39 * m.z, -0.21 * m.y + 1.27 * m.z) / 210.0, l);
}

vec3 forestPatch(vec2 world, uint seed) {
  return forestPatchLobe(world, seed, false).xyz;
}

struct Crown {
  bool alive;
  vec2 centre;
  float radius;
  float spacing;
  float height;
  float depth;
  bool needle;
  bool riparian;
  float edge;
  uint id;
  vec4 phases;
  uint formDraw;
  bool scrub;
  int species; // vegetation/species.ts TREE_SPECIES
};

struct Hit {
  float cover;
  float near;
  bool has;
  Crown crown;
  float top;
  float rank; // the order of overlapping crowns
  float relative;
  vec2 slope;
  vec2 projection; // baked leaf/bark shade and leaf share, zero for analytic and brushed crowns
};

bool isLarch(Crown c) {
  return c.species == 0 && uClimateYear.y > 0.0 && draw(c.id * 0x85ebca6bu, 16) < uClimateYear.y;
}

vec3 snowed(vec3 crown, float load) {
  return mix(crown, vec3(0.84, 0.88, 0.90), load);
}

vec3 forestPalette(Stand st, float needle) {
  vec3 broad = mix(vec3(0.20, 0.33, 0.12), vec3(0.18, 0.30, 0.15), st.climate.trop);
  broad = mix(broad, vec3(0.31, 0.33, 0.18), st.climate.dry * (1.0 - 0.5 * st.climate.trop));
  return mix(broad, mix(vec3(0.15, 0.27, 0.15), vec3(0.20, 0.25, 0.15), st.climate.dry), needle);
}

float autumnFall() {
  return max(-sin(uClimateSeason.x * 6.2831855), 0.0);
}
