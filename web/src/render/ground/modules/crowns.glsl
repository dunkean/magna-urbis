// forest.rs ForestTile::crowns and crown(): the resolved-crown search over the bounded cell neighbourhood (at most 5 x 5 cells on each of the 7 levels,
// by construction of `reach`), replacing the Rust CrownCache. Its own pass ("land-crowns"), skipped where no stand can resolve crowns.

const float TAU_TABLE[33] = float[33](0.0, 0.0211, 0.0446, 0.066, 0.0881, 0.1113, 0.1338, 0.1573, 0.182, 0.2051, 0.2303, 0.2538, 0.2796, 0.3045, 0.3293, 0.3546, 0.3816, 0.4091, 0.435, 0.4636, 0.4895, 0.5188, 0.5472, 0.5668, 0.586, 0.6063, 0.6289, 0.6524, 0.6805, 0.7112, 0.751, 0.8099, 1.0);

// Level count of the crown search as a uniform (always 7): a literal bound lets FXC unroll seven copies of the placement search.
uniform int uForestLevels;

float tauOf(float density) {
  float index = clamp(density, 0.0, 0.985) * 32.0;
  int i = min(int(index), 31);
  return TAU_TABLE[i] + (TAU_TABLE[i + 1] - TAU_TABLE[i]) * (index - float(i));
}

float rho(float tau) {
  return 0.5 + 0.4 * max((tau - 0.55) / 0.45, 0.0);
}

vec2 social(float u, float v, float size, float margin, float closure, float krumm, float tropical, bool lone) {
  vec2 hw;
  if (lone) {
    hw = vec2(0.6 + 0.4 * v, 1.0);
  } else {
    float young = 0.3 * margin + 0.06 * (1.0 - closure);
    float suppressed = young + mix(0.16, 0.04, closure) + 0.12 * tropical;
    float intermediate = suppressed + 0.14;
    float codominant = intermediate + 0.3 - 0.1 * margin;
    float pick = clamp(u + 0.35 * (size - 0.5), 0.0, 0.999);
    hw = pick < young ? vec2(0.38 + 0.24 * v, 0.9) : pick < suppressed ? vec2(0.45 + 0.19 * v, 0.9) : pick < intermediate ? vec2(0.66 + 0.16 * v, 0.98) : pick < codominant ? vec2(0.82 + 0.12 * v, 1.04) : vec2(0.94 + 0.3 * v * v * v, 1.04);
    hw.x *= 1.0 - 0.12 * margin;
  }
  return vec2(mix(hw.x, 0.55 + 0.6 * v, krumm), hw.y);
}

bool giantAt(vec2 p, float value, float share, uint seed) {
  vec2 c = floor(p / 160.0);
  uint h = fhash(ivec3(c, 727), seed);
  bool grove = length(p - (c + 0.3 + 0.4 * vec2(draw(h, 0), draw(h, 8))) * 160.0) < (0.12 + 0.18 * draw(h, 16)) * 160.0;
  return value < share * (grove ? 3.7 : 0.15);
}

// ForestTile::crown
Crown forestCrown(ivec2 cell, int level, float spacing) {
  Crown none;
  none.alive = false;
  uint seed = landSeed() ^ 0x2c1b3c6du;
  uint h = fhash(ivec3(cell, level * 2), seed), id = fhash(ivec3(cell, level * 2 + 1), seed);
  vec2 centre = (vec2(cell) + 0.15 + 0.7 * vec2(draw(h, 0), draw(h, 8))) * spacing;
  if (!rectContains(uForestRect, centre)) return none;
  Stand st = standAt0(centre);
  Occupation occ = occAt(centre);
  int cls = occ.cls;
  if (occ.clearing || cls == 4 || cls == 5 || cls == 8 || cls == 9 || cls == 11 || cls == 12) return none;
  if (occ.woods > 0.0) st.cover = max(st.cover, 0.25 * sm(2.0, 6.0, st.height));
  // One level-0 cubic height for the treeline and the root test (each mHeight is a 16-tap inlined body).
  float shift = uClimateArt[5].w;
  float h0 = shift > 0.0 || !mHasCoast() ? mHeight(centre) : 0.0;
  if (shift > 0.0) {
    float t = temperature();
    float warm = t + 6.0 + 0.5 * max(10.0 - t, 0.0) - 0.0065 * max(h0, 0.0);
    st.cover *= sm(6.0 + shift, 8.0 + shift, warm);
  }
  float gal = gallery(bankMargin(centre));
  bool riparian = gal > st.cover;
  if (riparian) {
    st.cover = gal;
    st.needle *= 0.3;
  }
  if (st.cover <= 0.0 || st.height <= 0.0) return none;
  float density = riparian ? st.cover : standDensity(st);
  float share = st.cover / max(density, 1e-3);
  float radius = standRadius(st);
  float centreLevel = clamp(2.0 * log2(radius / rho(tauOf(density)) / 2.0), 0.0, 5.999);
  float weight = 1.0 - abs(centreLevel - float(level));
  if (weight <= 0.0) return none;
  float tau = tauOf(1.0 - pow(1.0 - density, weight));
  bool lone = cls != 6 && occ.open + (draw(h * 0x165667b1u, 8) - 0.5) * radius > 0.0;
  if (!lone && draw(h, 16) >= min(tau / 0.55, 1.0)) return none;
  float krumm = krummholz(st);
  float value = clamp(forestPatch(centre, landSeed()).x * 0.6 + 0.5, 0.0, 1.0);
  float threshold = mix(cdf((0.8 * value + 0.2 * draw(id, 0)) * 16.0, true).x, draw(id, 0), krumm);
  float edge = lone ? 1.0 : 1.0 - sm(0.0, 0.1, share - threshold);
  bool survives = threshold < share;
  if (lone) {
    float stray = cls == 1 ? 0.0 : 0.18 * (1.0 - sm(0.0, 4.0 * radius, occ.open)) * min(st.cover * 3.0, 1.0);
    float bank = cls == 1 || cls == 7 ? 0.0 : 0.5 * gal;
    survives = draw(id * 0x27d4eb2du, 24) < max(occTrees(occ, st.height, st.climate.dry) + stray, bank);
  }
  // Rivers: C's RiverTile::root_is_dry (true where the tile has no rivers).
  if (!survives || !(mHeightContains(centre) && landWaterAt(centre) < 0.05 && (mHasCoast() || h0 > 0.0)) || !waterRiverRootIsDry(centre) || draw(fhash(ivec3(cell, level * 2 + 37), seed), 0) < beachAt(centre)) return none;
  bool needle = draw(id, 8) < st.needle;
  float edgeMargin = occ.open > -1000.0 ? 1.0 - sm(0.0, 2.5 * radius, -occ.open) : 0.0;
  float margin = max(max(edge, edgeMargin), riparian ? 0.6 : 0.0);
  float closure = sm(0.55, 0.9, density) * sm(8.0, 18.0, st.height) * (1.0 - margin);
  float size = draw(h, 24);
  float v = draw(id * 0x85ebca6bu, 24);
  vec2 hw = social(draw(id, 16), v, size, margin, closure, krumm, st.climate.kind.y, lone);
  float giantShare = 0.012 * (1.0 - krumm) * sm(4.0, 10.0, st.height);
  bool giant = lone ? draw(id, 24) < giantShare * 10.0 : giantAt(centre, draw(id, 24), giantShare, landSeed());
  float widening = lone ? (occ.open < 5.0 ? 0.825 : 1.4) : 1.0 + 0.2 * margin;
  radius = min(rho(tau) * spacing * (0.8 + 0.4 * size) * (giant ? 1.7 : hw.y) * widening * (1.0 + 0.3 * krumm), 1.14 * spacing);
  float depth = radius * (needle ? mix(3.2, 1.1, krumm) : mix(0.55, 0.22, st.climate.kind.z));
  uint ph = id * 0x9e3779b9u;
  float a0 = draw(ph, 0) * 6.2831855, a1 = draw(ph, 8) * 6.2831855;
  return Crown(true, centre, radius, spacing, st.height * (giant ? 1.7 : hw.x), depth, needle, riparian, edge, id, vec4(cos(a0), sin(a0), cos(a1), sin(a1)));
}

vec2 cmul(vec2 a, vec2 b) {
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

float crownOutline(Crown c, vec2 n, float aa) {
  uint h = c.id * 0x9e3779b9u;
  vec2 phase = c.phases.xy, phase3 = c.phases.zw;
  float amp = c.needle ? 0.07 : 0.13;
  vec2 c2 = vec2(n.x * n.x - n.y * n.y, 2.0 * n.x * n.y);
  vec2 c3 = vec2(n.x * (4.0 * n.x * n.x - 3.0), n.y * (3.0 - 4.0 * n.y * n.y));
  float star = sm(1.5, 5.0, c.radius / max(aa, 1e-4));
  float extras = 0.0;
  if (c.needle && star > 0.0) {
    vec2 c5 = cmul(c2, c3);
    float angle = atan(n.y, n.x) * (8.0 + floor(draw(h, 16) * 4.0));
    float boughs = -0.035 + 0.055 * (0.5 + 0.5 * (cos(angle) * phase.x - sin(angle) * phase.y));
    extras = star * ((0.02 + 0.012 * draw(h, 16)) * dot(c5, cmul(phase, phase3)) + 0.015 * dot(cmul(c2, c5), phase3) + 0.015 * dot(n, phase) + boughs);
  }
  return c.radius * (1.0 + dot(c2, phase) * 0.35 * amp + dot(c3, phase3) * (c.needle ? 0.6 : 0.28) * amp * (c.needle ? mix(0.3, 0.8, star) : 1.0) + extras);
}

void hitAdd(inout Hit hit, Crown c, vec2 world, float aa, float umbrella) {
  vec2 d = world - c.centre;
  if (c.needle) {
    float reach = min(length(d) / max(c.radius, 0.001), 1.0);
    d -= (vec2(draw(c.id, 16), draw(c.id, 24)) - 0.5) * c.radius * 0.24 * (1.0 - reach);
  }
  float dist = length(d);
  if (dist >= 2.0 * c.radius + aa) return;
  vec2 radial = d / max(dist, 1e-4);
  float radius = crownOutline(c, radial, aa);
  hit.near = min(hit.near, dist / radius);
  float alpha = clamp((radius - dist) / aa + 0.5, 0.0, 1.0);
  if (alpha <= 0.0) return;
  hit.cover = 1.0 - (1.0 - hit.cover) * (1.0 - alpha);
  float rel = min(dist / radius, 1.0), r2 = rel * rel, tip = sqrt(r2 + 0.006);
  float top = c.height - c.depth * (c.needle ? tip : mix(r2, r2 * r2, umbrella));
  if (hit.has && hit.top >= top) return;
  float slope = c.depth / c.radius * (c.needle ? rel / tip : mix(2.0 * rel, 4.0 * r2 * rel, umbrella));
  hit.has = true;
  hit.crown = c;
  hit.top = max(top, 0.0);
  hit.relative = rel;
  hit.slope = -slope * radial;
}

// ForestTile::crowns: one forestCrown call site inside data-dependent loops so the compilers keep a single copy.
Hit forestHit(vec2 world, float fp) {
  float aa = fp * 0.75;
  Hit hit;
  hit.cover = 0.0;
  hit.near = 9.0;
  hit.has = false;
  float umbrella = forestClimate().kind.z;
  // One flat loop over (level, cell): the nested level / row / column loops cost FXC about a second more than one loop.
  // Each level visits at most 5 x 5 cells by construction of `reach`.
  for (int k = 0; k < uForestLevels * 25; k++) {
    int level = k / 25, i = k - level * 25;
    float spacing = 2.0 * exp2(0.5 * float(level));
    vec2 grid = world / spacing;
    float reach = 1.36 + min(aa / spacing, 0.5);
    ivec2 lo = ivec2(ceil(grid - reach - 0.85)), hi = ivec2(floor(grid + reach - 0.15));
    ivec2 cell = lo + ivec2(i % 5, i / 5);
    if (cell.x > hi.x || cell.y > hi.y) continue;
    Crown c = forestCrown(cell, level, spacing);
    if (c.alive) hitAdd(hit, c, world, aa, umbrella);
  }
  return hit;
}
