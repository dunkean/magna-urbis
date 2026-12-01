// Shared lattice noise of the physical land (land.rs quintic/gradient/noise/plane_noise/pattern/rotate, crate::forest::forest_hash).
// Integer hashing is uint arithmetic so it wraps exactly like the Rust u32 code.

// uLoopZero (common.glsl) is added to every constant loop bound.

// sampling.rs smooth: also defined for reversed edges, which GLSL smoothstep is not.
float sm(float a, float b, float x) {
  float t = clamp((x - a) / (b - a), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

// crate::forest::forest_hash; int -> uint keeps the bit pattern like Rust `as u32`.
uint fhash(ivec3 c, uint seed) {
  uvec3 v = uvec3(c);
  uint h = v.x * 0x9e3779b9u ^ v.y * 0x85ebca6bu ^ v.z * 0xc2b2ae35u ^ seed;
  h = (h ^ (h >> 16)) * 0x7feb352du;
  h = (h ^ (h >> 15)) * 0x846ca68bu;
  return h ^ (h >> 16);
}

float quintic(float t) {
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

// land.rs gradient
vec3 hgrad(uint h) {
  return vec3(uvec3(h, h >> 10, h >> 20) & 1023u) / 511.5 - 1.0;
}

// land.rs noise. One corner loop with a data-dependent count: every call is inlined and eight unrolled corners made D3D compile slowly.
// The map plane (z fraction 0) needs only the lower four corners, exactly like the Rust early return.
float noise3(vec3 p, uint salt) {
  vec3 fl = floor(p);
  ivec3 c = ivec3(fl);
  vec3 f = p - fl;
  vec3 u = vec3(quintic(f.x), quintic(f.y), quintic(f.z));
  vec4 a = vec4(0.0), b = vec4(0.0);
  int n = u.z == 0.0 ? 4 : 8;
  for (int k = 0; k < n; k++) {
    ivec3 o = ivec3(k & 1, (k >> 1) & 1, k >> 2);
    float v = dot(hgrad(fhash(c + o, salt)), f - vec3(o));
    int j = k & 3;
    vec4 m = vec4(equal(ivec4(j), ivec4(0, 1, 2, 3)));
    if (k < 4) a += m * v;
    else b += m * v;
  }
  float lo = mix(mix(a.x, a.y, u.x), mix(a.z, a.w, u.x), u.y);
  if (u.z == 0.0) return lo * 5.25;
  return mix(lo, mix(mix(b.x, b.y, u.x), mix(b.z, b.w, u.x), u.y), u.z) * 5.25;
}

// land.rs plane_noise: value and analytic gradient of noise3 on z = 0.
vec3 planeNoise(vec2 p, uint salt) {
  vec2 fl = floor(p);
  ivec2 c = ivec2(fl);
  vec2 f = p - fl;
  vec2 g0 = hgrad(fhash(ivec3(c, 0), salt)).xy, g1 = hgrad(fhash(ivec3(c + ivec2(1, 0), 0), salt)).xy;
  vec2 g2 = hgrad(fhash(ivec3(c + ivec2(0, 1), 0), salt)).xy, g3 = hgrad(fhash(ivec3(c + 1, 0), salt)).xy;
  float a = dot(g0, f), b = dot(g1, f - vec2(1, 0)), d = dot(g2, f - vec2(0, 1)), e = dot(g3, f - 1.0);
  vec2 u = vec2(quintic(f.x), quintic(f.y));
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float k = a - b - d + e;
  vec2 g = g0 + (g1 - g0) * u.x + (g2 - g0) * u.y + (g0 - g1 - g2 + g3) * u.x * u.y;
  return vec3(a + (b - a) * u.x + (d - a) * u.y + k * u.x * u.y, g + du * vec2(b - a + k * u.y, d - a + k * u.x)) * 5.25;
}

// land.rs pattern: footprint-faded 2D noise.
float pattern(vec2 w, float scale, float fp, uint salt) {
  float keep = 1.0 - sm(scale * 0.12, scale * 0.3, fp);
  if (keep == 0.0) return 0.0;
  return noise3(vec3(w / scale, 0.0), salt) * keep;
}

// land.rs rotate by (cos, sin).
vec2 rot(vec2 p, vec2 cs) {
  return vec2(cs.x * p.x - cs.y * p.y, cs.y * p.x + cs.x * p.y);
}

// fbm Pattern as (value, variance).
vec2 fbm(vec3 p, float scale, int octaves, float fp, uint salt) {
  float value = 0.0, kept = 0.0, total = 0.0, a = 1.0;
  for (int i = 0; i < octaves + uLoopZero; i++) {
    total += a * a;
    if (fp < scale * 0.25) {
      float fade = 1.0 - sm(scale * 0.125, scale * 0.25, fp);
      value += a * fade * noise3(p / scale, salt + uint(i) * 0x9e37u);
      kept += a * fade * a * fade;
    }
    a *= 0.5;
    scale *= 0.5;
  }
  if (kept > 0.0) value /= sqrt(kept);
  return vec2(value, kept / total);
}

float tone(vec2 p) {
  return p.x * sqrt(p.y);
}

float cover(vec2 p, float fraction, float sharpness) {
  float c = clamp(fraction, 0.0, 1.0);
  return c + clamp(sharpness, 0.0, 1.0) * c * (1.0 - c) * p.x / sqrt(1.0 + p.x * p.x) * sqrt(p.y);
}

float bed(float z, uint salt) {
  float f = floor(z);
  int i = int(f);
  float a = float(fhash(ivec3(i, 0, 0), salt) & 1023u), b = float(fhash(ivec3(i + 1, 0, 0), salt) & 1023u);
  return (a + (b - a) * sm(0.3, 0.7, z - f)) / 1023.0 - 0.5;
}

vec3 chute(vec2 world, vec2 fall, float across, float along, uint salt) {
  float turn = atan(fall.y, fall.x) * 5.0929582 + 16.0;
  float sector = floor(turn);
  float w = sm(0.0, 1.0, turn - sector);
  vec3 o[2];
  for (int i = 0; i < 2 + uLoopZero; i++) {
    uint j = (uint(sector) + uint(i)) & 15u;
    float angle = float(j) * 0.19634954;
    vec2 side = vec2(-sin(angle), cos(angle)), dir = vec2(cos(angle), sin(angle));
    vec3 n = planeNoise(vec2(dot(world, side) / across, dot(world, dir) / along), salt + j * 0x9e37u);
    o[i] = vec3(n.x, side * n.y / across + dir * n.z / along);
  }
  return mix(o[0], o[1], w) / sqrt(1.0 - 2.0 * w * (1.0 - w));
}

vec3 toLinear(vec3 c) {
  return pow(max(c, 0.0), vec3(2.2));
}

vec3 toDisplay(vec3 c) {
  return pow(max(c, 0.0), vec3(1.0 / 2.2));
}
