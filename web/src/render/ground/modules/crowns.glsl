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

// ForestTile::crown, in two halves for FXC (one per pass, chosen by the constant `search` at each call site):
// search = true (land-crown-sites) runs every test that rejects the crown, the rooting test included, and returns only `alive`;
// search = false (land-crowns) runs only on the cells land-crown-sites marked alive, skips those tests and builds the crown.
// The search also returns in `edge` whether the crown is a stand-interior one (not lone, share - threshold >= 0.11, so edge is
// exactly 0): land-crowns then skips the patch noise (edgeZero).
Crown forestCrown(ivec2 cell, int level, float spacing, bool search, bool edgeZero) {
  Crown none;
  none.alive = false;
  uint seed = landSeed() ^ 0x2c1b3c6du;
  uint h = fhash(ivec3(cell, level * 2), seed), id = fhash(ivec3(cell, level * 2 + 1), seed);
  vec2 centre = (vec2(cell) + 0.15 + 0.7 * vec2(draw(h, 0), draw(h, 8))) * spacing;
  if (search && !rectContains(uForestRect, centre)) return none;
  Stand st = standAt0(centre);
  if (search) {
    // Exact early rejections before the occupation, height and bank reads. The stand height never changes below, and the
    // weight test's centreLevel lies between these bounds: rho is in [0.5, 0.9], and the riparian needle (0.3x) widens the crown.
    if (st.height <= 0.0) return none;
    Stand wide = st;
    wide.needle *= 0.3;
    float lo = clamp(2.0 * log2(standRadius(st) / 0.9 / 2.0), 0.0, 5.999), hi = clamp(2.0 * log2(standRadius(wide) / 0.5 / 2.0), 0.0, 5.999);
    if (float(level) >= hi + 1.001 || float(level) <= lo - 1.001) return none;
  }
  Occupation occ = occAt(centre);
  int cls = occ.cls;
  if (search && (occ.clearing || cls == 4 || cls == 5 || cls == 8 || cls == 9 || cls == 11 || cls == 12)) return none;
  if (occ.woods > 0.0) st.cover = max(st.cover, 0.25 * sm(2.0, 6.0, st.height));
  // One level-0 cubic height for the treeline and the root test (each mHeight is a 16-tap inlined body).
  float shift = uClimateArt[5].w;
  float h0 = shift > 0.0 || (search && !mHasCoast()) ? mHeight(centre) : 0.0;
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
  if (search && (st.cover <= 0.0 || st.height <= 0.0)) return none;
  float density = riparian ? st.cover : standDensity(st);
  float share = st.cover / max(density, 1e-3);
  float radius = standRadius(st);
  float centreLevel = clamp(2.0 * log2(radius / rho(tauOf(density)) / 2.0), 0.0, 5.999);
  float weight = 1.0 - abs(centreLevel - float(level));
  if (search && weight <= 0.0) return none;
  float tau = tauOf(1.0 - pow(1.0 - density, weight));
  bool lone = cls != 6 && occ.open + (draw(h * 0x165667b1u, 8) - 0.5) * radius > 0.0;
  if (search && !lone && draw(h, 16) >= min(tau / 0.55, 1.0)) return none;
  float krumm = krummholz(st);
  float threshold = 0.0, edge = 1.0;
  if (search || (!lone && !edgeZero)) {
    float value = clamp(forestPatch(centre, landSeed()).x * 0.6 + 0.5, 0.0, 1.0);
    threshold = mix(cdf((0.8 * value + 0.2 * draw(id, 0)) * 16.0, true).x, draw(id, 0), krumm);
    if (!lone) edge = 1.0 - sm(0.0, 0.1, share - threshold);
  } else if (!lone) {
    edge = 0.0;
  }
  bool survives = threshold < share;
  if (search && lone) {
    float stray = cls == 1 ? 0.0 : 0.18 * (1.0 - sm(0.0, 4.0 * radius, occ.open)) * min(st.cover * 3.0, 1.0);
    float bank = cls == 1 || cls == 7 ? 0.0 : 0.5 * gal;
    survives = draw(id * 0x27d4eb2du, 24) < max(occTrees(occ, st.height, st.climate.dry) + stray, bank);
  }
  // Rivers: C's RiverTile::root_is_dry (true where the tile has no rivers).
  if (search) {
    none.edge = !lone && share - threshold >= 0.11 ? 1.0 : 0.0;
    none.alive = survives && mHeightContains(centre) && landWaterAt(centre) < 0.05 && (mHasCoast() || h0 > 0.0) && waterRiverRootIsDry(centre) && draw(fhash(ivec3(cell, level * 2 + 37), seed), 0) >= beachAt(centre);
    return none;
  }
  bool needle = draw(id, 8) < st.needle;
  float edgeMargin = occ.open > -1000.0 ? 1.0 - sm(0.0, 2.5 * radius, -occ.open) : 0.0;
  float margin = max(max(edge, edgeMargin), riparian ? 0.6 : 0.0);
  float closure = sm(0.55, 0.9, density) * sm(8.0, 18.0, st.height) * (1.0 - margin);
  float size = draw(h, 24);
  float v = draw(id * 0x85ebca6bu, 24);
  vec2 hw = social(draw(id, 16), v, size, margin, closure, krumm, st.climate.kind.y, lone);
  float giantShare = 0.012 * (1.0 - krumm) * sm(4.0, 10.0, st.height);
  bool giant = lone ? draw(id, 24) < giantShare * 10.0 : giantAt(centre, draw(id, 24), giantShare, seed);
  float widening = lone ? (occ.open < 5.0 ? 0.825 : 1.4) : 1.0 + 0.2 * margin;
  radius = min(rho(tau) * spacing * (0.8 + 0.4 * size) * (giant ? 1.7 : hw.y) * widening * (1.0 + 0.3 * krumm), 1.14 * spacing);
  float depth = radius * (needle ? mix(3.2, 1.1, krumm) : mix(0.55, 0.22, st.climate.kind.z));
  uint ph = id * 0x9e3779b9u;
  float a0 = draw(ph, 0) * 6.2831855, a1 = draw(ph, 8) * 6.2831855;
  return Crown(true, centre, radius, spacing, st.height * (giant ? 1.7 : hw.x), depth, needle, riparian, edge, id, vec4(cos(a0), sin(a0), cos(a1), sin(a1)));
}

// The candidate cell k of ForestTile::crowns: one flat loop over (level, cell) in both crown passes, k = level * 25 + row * 5 + column.
// Each level visits at most 5 x 5 cells by construction of `reach`; false where the cell lies outside it.
bool crownCell(vec2 world, float aa, int k, out ivec2 cell, out int level, out float spacing) {
  level = k / 25;
  int i = k - level * 25;
  spacing = 2.0 * exp2(0.5 * float(level));
  vec2 grid = world / spacing;
  float reach = 1.36 + min(aa / spacing, 0.5);
  ivec2 lo = ivec2(ceil(grid - reach - 0.85)), hi = ivec2(floor(grid + reach - 0.15));
  cell = lo + ivec2(i % 5, i / 5);
  return cell.x <= hi.x && cell.y <= hi.y;
}
