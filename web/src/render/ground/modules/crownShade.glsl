// forest.rs resolved-crown shading (bare_crown, leaf_clump, resolved_color) as its own pass ("land-crown-shade"), from the
// land-crowns Hit and the LandGround words. Skipped with land-crowns.

const vec3 LUMA_SHADE = vec3(0.2126, 0.7152, 0.0722);

vec3 leafClump(vec2 world, Crown c, float fp, uint seed) {
  if (c.radius <= fp * 2.5) return vec3(0.0);
  float e = log2(0.7 * max(c.radius, 0.5));
  float lower = floor(e), weight = e - lower;
  float tint = draw(c.id * 0x9e3779b9u, 0);
  vec2 offsets = vec2(fract(tint * 5.83), fract(tint * 11.37)) * 97.0;
  float norm = 0.0;
  vec3 o = vec3(0.0);
  for (int i = 0; i < 2 + uLoopZero; i++) {
    float scale = exp2(lower + float(i));
    float amplitude = (i == 0 ? 1.0 - weight : weight) * (1.0 - sm(scale * 0.16, scale * 0.4, fp));
    if (amplitude <= 0.0) continue;
    vec3 n = forestNoise(world / scale + offsets, ivec2(0), seed);
    o += amplitude * vec3(n.x, n.yz / scale);
    norm += amplitude * amplitude;
  }
  norm = sqrt(norm);
  float amp = sm(0.0, 0.6, norm) * sm(2.5, 5.0, c.radius / fp);
  o /= max(norm, 0.001);
  float relief = amp * 0.7 * exp2(e) * o.x / sqrt(o.x * o.x + 0.0009);
  return vec3(amp * (sm(0.0, 0.26, abs(o.x)) - 0.48), relief * o.yz);
}

float bareCrown(Hit hit, float fp) {
  float pixels = hit.crown.radius / max(fp, 0.01);
  float a = draw(hit.crown.id * 0x9e3779b9u, 0) * 6.2831855;
  vec2 radial = -hit.slope * hit.relative / max(length(hit.slope), 0.0001);
  vec2 p = vec2(cos(a) * radial.x + sin(a) * radial.y, -sin(a) * radial.x + cos(a) * radial.y);
  // bareTree.ts tapered limbs, in crown radii: joint xy and half width.
  const vec3 JOINTS[17] = vec3[17](vec3(0.0, 0.0, 0.095), vec3(0.035, -0.025, 0.078), vec3(-0.09, 0.12, 0.052), vec3(-0.22, 0.19, 0.025), vec3(0.34, 0.18, 0.05), vec3(0.67, 0.32, 0.027), vec3(0.47, 0.47, 0.0), vec3(-0.36, 0.22, 0.052), vec3(-0.8, 0.12, 0.0), vec3(-0.56, 0.52, 0.0), vec3(0.08, -0.42, 0.043), vec3(0.29, -0.85, 0.0), vec3(-0.19, -0.68, 0.0), vec3(-0.15, 0.32, 0.0), vec3(-0.38, 0.22, 0.0), vec3(0.91, 0.37, 0.0), vec3(0.73, 0.19, 0.0));
  const ivec2 LINKS[16] = ivec2[16](ivec2(0, 1), ivec2(1, 2), ivec2(2, 3), ivec2(1, 4), ivec2(4, 5), ivec2(4, 6), ivec2(1, 7), ivec2(7, 8), ivec2(7, 9), ivec2(2, 10), ivec2(10, 11), ivec2(10, 12), ivec2(3, 13), ivec2(3, 14), ivec2(5, 15), ivec2(5, 16));
  float wood = 0.0;
  for (int i = 0; i < 16 + uLoopZero; i++) {
    vec3 ja = JOINTS[LINKS[i].x], jb = JOINTS[LINKS[i].y];
    vec2 ab = jb.xy - ja.xy, ap = p - ja.xy;
    float t = clamp(dot(ap, ab) / max(dot(ab, ab), 0.0001), 0.0, 1.0);
    float width = mix(ja.z, jb.z, t);
    wood = max(wood, clamp(0.5 + (width - length(ap - t * ab)) * pixels, 0.0, min(2.0 * width * pixels, 1.0)));
  }
  return wood;
}

vec3 resolvedColor(Stand st, Hit hit, float leaf, float snow, float fp, float clump) {
  Crown c = hit.crown;
  float tone = draw(c.id * 0x9e3779b9u, 0);
  float needle = c.needle ? 1.0 : 0.0;
  float special = fract(tone * 13.17);
  // A grown species has here the tone and the hue of its standing tree (forestSheets.ts standTree).
  bool grown = hit.projection.x > 0.0 && c.species > 0;
  vec3 color = forestPalette(st, needle) * (0.86 + 0.28 * (grown ? fract(20.797344 * tone) : tone)) * (1.0 + 0.34 * (st.tone - 0.5)) * (1.0 - mix(0.12, 0.3, st.climate.trop) * c.edge);
  float bough = 0.64 + clump;
  float rel = hit.relative;
  vec3 k = st.climate.kind;
  if (c.needle && hit.projection.x <= 0.0) {
    vec2 jitter = vec2(2.0 * tone - 1.0, 2.0 * fract(tone * 7.31) - 1.0);
    float band = dot(hit.slope, jitter) / sqrt(1.0 + dot(hit.slope, hit.slope));
    bough = abs(cos(atan(hit.slope.y, hit.slope.x) * (3.5 + floor(tone * 3.0)) + 6.2831855 * tone));
    float tiers = rel * (19.0 + 11.0 * special) + 6.2831855 * tone + 0.9 * band + 2.2 * bough * rel;
    float whorl = (0.025 * (cos(tiers + 1.2 * sin(rel * 7.0 + tone * 9.0)) + 0.35 * cos(tiers * 1.73 + special * 8.0)) + 0.14 * (bough * bough - 0.45) * rel + 0.22 * (0.33 - rel * rel)) * sm(2.0, 6.0, c.radius / fp);
    color = color * (1.0 + whorl) * mix(vec3(1.22, 1.36, 1.1), vec3(1.0), st.needle);
  } else if (!c.needle) {
    float fall = autumnFall() * (1.0 - k.x - k.y - k.z);
    float pick = fract(tone * 5.31);
    vec3 hue = pick < 0.38 ? vec3(0.86, 0.46, 0.07) : pick < 0.56 ? vec3(0.64, 0.18, 0.07) : pick < 0.86 ? vec3(0.86, 0.66, 0.1) : vec3(0.3, 0.4, 0.12);
    float lift = pick < 0.38 ? 1.35 : pick < 0.56 ? 1.08 : pick < 0.86 ? 1.4 : 1.0;
    float turn = pick < 0.86 ? 0.92 : 0.4;
    color = mix(color, hue * (dot(color, LUMA_SHADE) * lift / dot(hue, LUMA_SHADE)), fall * turn * (0.75 + 0.25 * fract(tone * 3.77)));
  }
  color *= 1.0 + 0.3 * clump;
  if (c.riparian) color *= vec3(1.06, 1.08, 0.96);
  if (isLarch(c)) color = mix(color, vec3(0.55, 0.52, 0.19), autumnFall());
  if (hit.projection.x > 0.0) color *= PLAN_TINT[c.species];
  if (grown) color *= mix(vec3(1.05, 0.99, 0.93), vec3(0.94, 1.0, 1.05), fract(36.002652 * tone));
  color *= uClimateArt[4].rgb * crownInk(); // canopy tint and the brush ink (1 without brushes)
  color = mix(color, vec3(0.21, 0.18, 0.16) * (0.88 + 0.24 * tone), 1.0 - leaf);
  bool pictured = hit.projection.x > 0.0;
  float cap = pictured ? 0.35 : sm(0.06, 0.66, 0.75 * (1.0 - rel) + 0.3 * (bough - 0.5) + 0.3 * (fract(tone * 9.71) - 0.5));
  float thin = mix(0.395, 0.12, needle);
  float load = (thin + (snowLoad(needle) - thin) / 0.54 * cap) * (1.0 + 0.3 * (fract(tone * 4.37) - 0.5));
  // Snow loads foliage only: a bare deciduous crown stays dark brown-grey twigs (fb5 T1).
  color = snowed(color, clamp(snow * load * leaf * (uClimateWorld.x / 0.7), 0.0, 0.97));
  // As on the standing tree, the snow lies under the light and shade of the picture.
  return pictured ? mix(mix(vec3(0.31, 0.27, 0.23), vec3(0.19, 0.16, 0.13), leaf), color, hit.projection.y) * hit.projection.x : color;
}

CrownShade crownShade(vec2 world, LandGround g) {
  CrownShade cs = CrownShade(false, 0.0, 0.0, 0.0, vec3(0.0), vec2(0.0), 0.0);
  if (!g.inside || !mHasForest() || !rectContains(uForestRect, world)) return cs;
  float fp = max(bakeFootprint(), 0.02);
  // The crown words first: most pixels hold no crown and need no stand sample.
  Hit hit = forestHit(world, fp);
  cs.nearFade = 1.0 - sm(1.0, 1.8, hit.near);
  if (!hit.has) return cs;
  float lod = max(log2(fp / standCell()), 0.0);
  float tileReveal = 1.0 - sm(1.0, 5.0, log2(fp));
  Stand st = standAt(world, lod + 2.0 * (1.0 - tileReveal) * sm(4.0, 16.0, fp));
  float snow = g.landHeight > 0.0 ? g.snow : 0.0;
  Crown c = hit.crown;
  float crownLeaf = c.needle && !isLarch(c) ? 1.0 : uClimateSeason.y;
  cs.has = true;
  cs.crownLeaf = crownLeaf;
  bool projected = hit.projection.x > 0.0;
  cs.shown = projected ? hit.cover : hit.cover * mix(crownLeaf < 1.0 ? bareCrown(hit, fp) : 0.0, 1.0, crownLeaf);
  vec2 slope = hit.slope * (projected ? 0.48 : crownBrushed() ? 0.25 : mix(0.2, 1.0, crownLeaf));
  if (c.needle && !crownBrushed() && !(projected && c.species > 0)) slope *= min(0.34 * hit.relative / max(length(slope), 0.001), 1.0);
  vec3 clump = projected || crownBrushed() ? vec3(0.0) : leafClump(world, c, fp, landSeed());
  float foliageDetail = (c.needle ? 0.3 : crownLeaf) * mix(0.55, 1.0, hit.relative);
  if (!c.needle) slope += foliageDetail * clump.yz;
  cs.slope = slope;
  cs.color = resolvedColor(st, hit, crownLeaf, snow, fp, foliageDetail * clump.x);
  cs.top = hit.top * cs.shown;
  return cs;
}
