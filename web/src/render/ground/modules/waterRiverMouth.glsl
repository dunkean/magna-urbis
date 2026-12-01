// water/river.rs RiverTile::mouth and Capsule::plume over the candidates of waterRivers.glsl.
// Capsule::plume: a sediment plume drifting off a river mouth.
float riverPlume(RiverCapsule c, vec2 world, float fp) {
  vec2 d = world - c.start;
  float along = dot(d, c.tangent), across = dot(d, vec2(-c.tangent.y, c.tangent.x));
  float limit = max(c.radius.x, c.radius.y) + fp, width = max(2.0 * c.radius.x, 1.0);
  if (along < max(-limit, -1.5 * width) || along > c.metres + limit || abs(across) > limit) return 0.0;
  float travel = max(along - c.open * clamp(across, -0.5 * width, 0.5 * width), 0.0);
  float t = travel / max(c.metres, 1.0);
  if (t >= 1.0) return 0.0;
  vec2 s = c.start / 197.0;
  float sweep = travel * (0.36 * (2.0 * riverNoise(s) - 1.0) + 0.52 * (riverNoise(vec2(s.x + t * 2.7, s.y + 4.1)) - 0.5));
  float lateral = (across - sweep) / (0.5 * width + travel * (0.24 + 0.14 * riverNoise(vec2(s.x + 3.2, s.y + t * 3.0))));
  float eddy = riverNoise(vec2(s.x + t * 4.0, s.y + lateral * 1.4));
  lateral += min(travel / width, 1.0) * (0.52 * (eddy - 0.5) + 0.23 * (riverNoise(vec2(s.x + t * 8.0 + eddy, s.y + lateral * 2.3 + eddy)) - 0.5));
  float softness = clamp(max(fp / width, 0.025) + travel / width * 0.55, 0.025, 1.0);
  return c.running * (1.0 - sm(1.0 - softness, 1.0 + 0.6 * softness, abs(lateral))) * exp2(-2.6 * t) * (1.0 - sm(0.62, 1.0, t));
}

// RiverTile::mouth: lake inlet share (lake) or estuary plume concentration.
float riverMouth(vec2 world, float fp, bool lake) {
  float share = 0.0;
  uvec2 s = riverSpan(world, fp);
  int count = min(int(s.y - s.x), RIVER_CANDIDATES);
  for (int i = 0; i < count; i++) {
    RiverCapsule c = riverCapsule(riverWord(s.x + uint(i)));
    if (c.marker >= 0.0 || (c.marker < -1.5) != lake) continue;
    vec4 p = riverPoint(c, world);
    share = max(share, lake ? riverAlpha(p.y, p.z, fp) * (1.0 - sm(0.56, 1.0, p.x)) * (1.0 - sm(0.68, 1.04, p.z / max(p.y, 0.5 * fp))) : riverPlume(c, world, fp));
  }
  return share;
}
