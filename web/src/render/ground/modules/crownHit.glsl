// The build half of ForestTile::crowns (pass "land-crowns"): the crowns land-crown-cells marked alive (sampler uCrownCell0),
// built and added to the Hit from one forestCrown call site.

vec2 cmul(vec2 a, vec2 b) {
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

float crownOutline(Crown c, vec2 n, float aa, bool spire) {
  uint h = c.id * 0x9e3779b9u;
  vec2 phase = c.phases.xy, phase3 = c.phases.zw;
  float amp = spire ? 0.07 : 0.13;
  vec2 c2 = vec2(n.x * n.x - n.y * n.y, 2.0 * n.x * n.y);
  vec2 c3 = vec2(n.x * (4.0 * n.x * n.x - 3.0), n.y * (3.0 - 4.0 * n.y * n.y));
  float star = sm(1.5, 5.0, c.radius / max(aa, 1e-4));
  float extras = 0.0;
  if (spire && star > 0.0) {
    vec2 c5 = cmul(c2, c3);
    float angle = atan(n.y, n.x) * (8.0 + floor(draw(h, 16) * 4.0));
    float boughs = -0.035 + 0.055 * (0.5 + 0.5 * (cos(angle) * phase.x - sin(angle) * phase.y));
    extras = star * ((0.02 + 0.012 * draw(h, 16)) * dot(c5, cmul(phase, phase3)) + 0.015 * dot(cmul(c2, c5), phase3) + 0.015 * dot(n, phase) + boughs);
  }
  return c.radius * (1.0 + dot(c2, phase) * 0.35 * amp + dot(c3, phase3) * (spire ? 0.6 : 0.28) * amp * (spire ? mix(0.3, 0.8, star) : 1.0) + extras);
}

void hitAdd(inout Hit hit, Crown c, vec2 world, float aa, float umbrella) {
  vec2 d = world - c.centre;
  bool spire = c.species == 0;
  bool projected = textureSize(uForestPlans, 0).x > 1;
  if (spire && !projected) {
    float reach = min(length(d) / max(c.radius, 0.001), 1.0);
    d -= (vec2(draw(c.id, 16), draw(c.id, 24)) - 0.5) * c.radius * 0.24 * (1.0 - reach);
  }
  float dist = length(d);
  if (dist >= (projected ? 2.4 : 2.0) * c.radius + aa) return;
  vec2 radial = d / max(dist, 1e-4);
  float radius, alpha;
  vec2 projection = vec2(0.0);
  vec3 facing = vec3(0.0);
  if (projected) {
    vec2 frame = planFrame(c);
    radius = frame.y;
    vec3 samplePlan = planSample(c.species > 0, c.phases.xy, d, frame, aa, facing);
    alpha = samplePlan.x;
    projection = samplePlan.yz;
  } else {
    radius = crownOutline(c, radial, aa, spire);
    alpha = crownAlpha(c, world, radius, dist, aa);
  }
  hit.near = min(hit.near, dist / radius);
  if (alpha <= 0.0) return;
  hit.cover = 1.0 - (1.0 - hit.cover) * (1.0 - alpha);
  float rel = min(dist / radius, 1.0), r2 = rel * rel, tip = sqrt(r2 + 0.006);
  float top = c.height - c.depth * (spire ? tip : mix(r2, r2 * r2, umbrella));
  // A picture lies whole over the crowns it overtops, as the standing trees do; the domes of the analytic crowns meet along a seam.
  float rank = projected ? c.height + 0.5 * draw(c.id, 8) : top;
  if (hit.has && hit.rank >= rank) return;
  hit.rank = rank;
  float slope = c.depth / c.radius * (spire ? rel / tip : mix(2.0 * rel, 4.0 * r2 * rel, umbrella));
  hit.has = true;
  hit.crown = c;
  hit.top = max(top, 0.0);
  hit.relative = rel;
  hit.projection = projection;
  // A picture that tells how its foliage faces gives the slope; 0.48 is taken back in crownShade.
  hit.slope = facing.z > 0.0 ? -facing.xy / (0.48 * max(0.55, sqrt(max(0.0, 1.0 - dot(facing.xy, facing.xy))))) : -slope * radial;
}

Hit hitNone() {
  Hit hit;
  hit.cover = 0.0;
  hit.near = 9.0;
  hit.has = false;
  hit.projection = vec2(0.0);
  return hit;
}

// land-cover blends the crowns only where the pixel's own stand resolves them (forestBlend: stand height >= 0, crownVis > 0);
// elsewhere the Hit is never read, so the pass skips the search.
bool crownsResolved(float fp) {
  vec4 s = uintBitsToFloat(tStand0());
  return s.x >= 0.0 && sm(0.9, 2.0, standRadius(Stand(0.0, s.x, s.y, 0.0, forestClimate())) / fp) > 0.0;
}

Hit forestHit(vec2 world, float fp) {
  float aa = fp * 0.75;
  Hit hit = hitNone();
  if (!crownsResolved(fp)) return hit;
  float umbrella = forestClimate().kind.z;
  // The table layout of each level (crownCells.glsl): n cells a side (0 when left out) and its corner texel.
  int side = textureSize(uCrownCell0, 0).y;
  uvec3 header[7];
  for (int level = 0; level < uForestLevels; level++) header[level] = texelFetch(uCrownCell0, ivec2(level, side - 1), 0).xyz;
  // One flat loop over (level, cell), k = level * 25 + row * 5 + column, at most 5 x 5 cells a level by construction of
  // `reach`: nested loops made FXC compile the crown build for seconds.
  for (int k = 0; k < uForestLevels * 25; k++) {
    int level = k / 25, n = int(header[level].x);
    if (n == 0) continue;
    float spacing = 2.0 * exp2(0.5 * float(level));
    vec2 grid = world / spacing;
    float reach = 1.36 + min(aa / spacing, 0.5);
    ivec2 lo = ivec2(ceil(grid - reach - 0.85)), hi = ivec2(floor(grid + reach - 0.15)), o = ivec2(k % 5, (k / 5) % 5), cell = lo + o;
    if (cell.x > hi.x || cell.y > hi.y) continue;
    uvec2 u = uvec2(crownTorus(cell, n));
    uvec4 t = texelFetch(uCrownCell0, ivec2(header[level].yz + (u >> 2u)), 0);
    uint held = (t[u.y & 3u] >> (8u * (u.x & 3u))) & 255u;
    // hitAdd ignores a crown from 2 radii + aa (a needle crown shifts its centre by up to 0.17 radius), and no crown is wider
    // than 1.14 spacings: skip building those.
    if (held == 0u || distance(world, crownCentre(cell, level, spacing)) >= 2.5 * spacing + aa) continue;
    hitAdd(hit, forestCrown(cell, level, spacing, false, held > 127u, int(held & 127u) - 1), world, aa, umbrella);
  }
  return hit;
}
