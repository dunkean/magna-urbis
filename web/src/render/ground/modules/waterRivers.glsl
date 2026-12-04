// River capsules: water/river.rs RiverTile over world-wide packed capsules (rivers.ts builds the textures).
// Module 'rivers' (this file), for land and forest:
//   float waterRiverCoverage(vec2 world, float footprint)    RiverTile::coverage (land.rs water share of `with_rivers`)
//   bool waterRiverRootIsDry(vec2 world)                      fixed world-space test for forest crown roots
// Module 'riverMouth' (waterRiverMouth.glsl): float riverMouth(vec2 world, float footprint, bool lake) = RiverTile::mouth.
// uRiverCapsules: RGBA32F, 3 texels per capsule (512 capsules per row) = the 12 floats of the GPU instance record.
// uRiverIndex: R32UI words, 2048 per row. Per footprint level k (fpRef = 0.5 m * 2^k): a 3-word header (table base, cells per side,
// cell size bits), then a CSR cell table into one shared candidate list. A cell lists every capsule whose padded box at fpRef
// reaches it, so the loops below see the same capsules as Rust's 8-pixel bins; rivers.ts guarantees <= RIVER_CANDIDATES.
// The loops run min(cell count, RIVER_CANDIDATES) times: still bounded, but a data-dependent count stops D3D's FXC from
// unrolling 128 copies of each body (a constant 128 with break took 24 s to compile on ANGLE D3D11).
uniform highp sampler2D uRiverCapsules;
uniform highp usampler2D uRiverIndex;
uniform vec4 uRiverGrid; // map origin x, y, level count (0 = no capsules), unused

const int RIVER_CANDIDATES = 128;

struct RiverCapsule {
  vec2 start, axis, tangent, radius, bend;
  float metres, running, open, marker, run;
};

// The kind follows the record marker: < -1.5 inlet, < 0 plume, else channel.
RiverCapsule riverCapsule(uint i) {
  ivec2 t = ivec2(int(i & 511u) * 3, int(i >> 9));
  vec4 a = texelFetch(uRiverCapsules, t, 0), b = texelFetch(uRiverCapsules, t + ivec2(1, 0), 0), c = texelFetch(uRiverCapsules, t + ivec2(2, 0), 0);
  RiverCapsule r;
  r.start = a.xy;
  r.axis = a.zw - a.xy;
  r.metres = length(r.axis);
  r.tangent = r.metres > 1e-6 ? r.axis / r.metres : vec2(1.0, 0.0);
  r.radius = max(b.xy, 0.0) * 0.5;
  r.running = clamp(b.z, 0.0, 1.0);
  r.open = b.w;
  r.marker = c.x;
  r.bend = c.yz;
  r.run = c.w;
  return r;
}

uint riverWord(uint i) {
  return texelFetch(uRiverIndex, ivec2(int(i & 2047u), int(i >> 11)), 0).r;
}

// [first, end) of this pixel's candidates. The level's reference footprint is at least the pixel footprint, so its padding is conservative.
uvec2 riverSpan(vec2 world, float fp) {
  int levels = int(uRiverGrid.z);
  if (levels == 0) return uvec2(0u);
  uint h = uint(clamp(int(ceil(log2(fp / 0.5) - 1e-3)), 0, levels - 1)) * 3u;
  int n = int(riverWord(h + 1u));
  ivec2 c = ivec2(floor((world - uRiverGrid.xy) / uintBitsToFloat(riverWord(h + 2u))));
  if (any(lessThan(c, ivec2(0))) || any(greaterThanEqual(c, ivec2(n)))) return uvec2(0u);
  uint at = riverWord(h) + uint(c.y * n + c.x);
  return uvec2(riverWord(at), riverWord(at + 1u));
}

// Section: progress, radius, distance, across. Width at the clamped axis projection, radial distance through a round cap.
vec4 riverPoint(RiverCapsule c, vec2 world) {
  vec2 d = world - c.start;
  float p = clamp(dot(d, c.tangent) / max(c.metres, 1e-6), 0.0, 1.0);
  return vec4(p, mix(c.radius.x, c.radius.y, p), length(d - c.axis * p), dot(d, vec2(-c.tangent.y, c.tangent.x)));
}

// Integrate both banks over the pixel footprint so subpixel channels converge to their area on zoom-out.
float riverAlpha(float radius, float distance, float fp) {
  return clamp(0.5 + (radius - distance) / fp, 0.0, 1.0) - clamp(0.5 - (radius + distance) / fp, 0.0, 1.0);
}

// Reach of a running channel's wet bank, in metres at every footprint: refinement only sharpens it.
const float RIVER_REACH = 7.0;

float riverHash(ivec2 c) {
  uvec2 v = uvec2(c);
  uint h = v.x * 0x9e3779b9u ^ v.y * 0x85ebca6bu;
  h = (h ^ (h >> 16)) * 0x7feb352du;
  return float(h >> 8) / 16777216.0;
}

// river.rs noise: smoothstep value noise.
float riverNoise(vec2 p) {
  vec2 f = floor(p);
  ivec2 c = ivec2(f);
  vec2 u = p - f;
  u = u * u * (3.0 - 2.0 * u);
  return mix(mix(riverHash(c), riverHash(c + ivec2(1, 0)), u.x), mix(riverHash(c + ivec2(0, 1)), riverHash(c + 1), u.x), u.y);
}

float waterRiverCoverage(vec2 world, float fp) {
  float cover = 0.0;
  uvec2 s = riverSpan(world, fp);
  int count = min(int(s.y - s.x), RIVER_CANDIDATES);
  for (int i = 0; i < count; i++) {
    RiverCapsule c = riverCapsule(riverWord(s.x + uint(i)));
    // running_cover uses Capsule::point, the physical radius: screen-width inks do not change the terrain that supports them.
    if (c.marker < 0.0 || c.running <= 0.0) continue;
    vec4 p = riverPoint(c, world);
    cover = max(cover, riverAlpha(p.y, p.z, fp) * c.running);
  }
  return cover;
}

bool waterRiverRootIsDry(vec2 world) {
  uvec2 s = riverSpan(world, 0.5);
  int count = min(int(s.y - s.x), RIVER_CANDIDATES);
  for (int i = 0; i < count; i++) {
    RiverCapsule c = riverCapsule(riverWord(s.x + uint(i)));
    if (c.marker < 0.0 || c.running <= 0.0) continue;
    vec4 p = riverPoint(c, world);
    if (p.z <= p.y) return false;
  }
  return true;
}
