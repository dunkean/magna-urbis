// The build half of ForestTile::crowns (pass "land-crowns"): the crowns land-crown-sites marked alive (samplers uCrownSite0..2),
// built and added to the Hit from one forestCrown call site.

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
  float alpha = crownAlpha(c, world, radius, dist, aa);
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

Hit forestHit(vec2 world, float fp) {
  float aa = fp * 0.75;
  Hit hit;
  hit.cover = 0.0;
  hit.near = 9.0;
  hit.has = false;
  float umbrella = forestClimate().kind.z;
  ivec2 pixel = bakePixel();
  uvec4 w0 = texelFetch(uCrownSite0, pixel, 0), w1 = texelFetch(uCrownSite1, pixel, 0), w2 = texelFetch(uCrownSite2, pixel, 0);
  if (all(equal(w0, uvec4(0u))) && w1.x == 0u && w1.y == 0u) return hit;
  for (int k = 0; k < uForestLevels * 25; k++) {
    int w = k >> 5;
    uint word = w == 0 ? w0.x : w == 1 ? w0.y : w == 2 ? w0.z : w == 3 ? w0.w : w == 4 ? w1.x : w1.y;
    uint interior = w == 0 ? w1.z : w == 1 ? w1.w : w == 2 ? w2.x : w == 3 ? w2.y : w == 4 ? w2.z : w2.w;
    ivec2 cell;
    int level;
    float spacing;
    if (((word >> uint(k & 31)) & 1u) == 0u || !crownCell(world, aa, k, cell, level, spacing)) continue;
    hitAdd(hit, forestCrown(cell, level, spacing, false, ((interior >> uint(k & 31)) & 1u) != 0u), world, aa, umbrella);
  }
  return hit;
}
