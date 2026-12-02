// cavern.rs rock(): dark stone with tint, ridged cracks, fine grain, wind facets and basalt-like columns on the flats.

// One crack octave (period, sharpness, strength) of rock()'s table.
vec3 cavernCrackOctave(int i) {
  return i == 0 ? vec3(140.0, 0.955, 1.0) : i == 1 ? vec3(38.0, 0.965, 1.0) : vec3(10.0, 0.975, 0.7);
}

// rock()'s facet height field.
float cavernFacetHeight(vec2 q, float fp) {
  return cavernFbm(q, 26.0, fp) + 0.5 * cavernFbm(q + vec2(9.0, 4.0), 8.0, fp);
}

vec3 cavernRock(vec2 world, float fp, vec2 gradient, float rim) {
  float tint = cavernFbm(world + vec2(401.0, 13.0), 180.0, fp) + 0.6 * cavernFbm(world * 1.3 + vec2(17.0, 88.0), 25.0, fp);
  float shade = (1.0 + 0.6 * tint) * (0.25 + 0.9 * cavernLight(gradient));
  float crack = 0.0;
  for (int i = 0; i < 3 + uLoopZero; i++) {
    vec3 o = cavernCrackOctave(i);
    float keep = clamp(o.x / fp * 0.35 - 1.0, 0.0, 1.0);
    if (keep == 0.0) break;
    vec2 p = world / o.x + float(i) * vec2(41.7, 13.3);
    vec2 warp = vec2(cavernNoise(p * 1.7 + 3.1), cavernNoise(p * 1.7 - 8.4));
    float ridged = 1.0 - abs(2.0 * cavernNoise(p + 0.35 * warp) - 1.0);
    crack = max(crack, keep * o.z * sm(o.y - 0.06, o.y, ridged));
  }
  shade *= 1.0 + 0.55 * cavernFbm(world + vec2(5.0, 61.0), 4.0, fp) + 0.3 * cavernFbm(world + vec2(29.0, 3.0), 1.2, fp);
  float facet = clamp(26.0 / fp * 0.25 - 0.5, 0.0, 1.0);
  if (facet > 0.0) {
    float stride = max(fp, 0.8);
    vec2 centre = world + vec2(71.0, -13.0);
    // Central differences east then north, from one rolled call site: (h(+e) - h(-e)) / 2 step.
    vec2 slope = vec2(0.0);
    for (int i = 0; i < 4 + uLoopZero; i++) {
      vec2 dir = i < 2 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
      float side = (i & 1) == 0 ? 1.0 : -1.0;
      float h = cavernFacetHeight(centre + dir * (side * stride), fp);
      if (i < 2) slope.x += side * h;
      else slope.y += side * h;
    }
    slope /= 2.0 * stride;
    shade *= rmix(1.0, 0.45 + 1.1 * cavernDirectional(cavernUnit(vec3(-14.0 * slope.x, -14.0 * slope.y, 1.0))), facet);
  }
  shade *= 1.0 - 0.6 * crack;
  float steep = length(gradient);
  float columns = clamp(3.4 / fp * 0.25 - 0.6, 0.0, 1.0) * (1.0 - sm(0.06, 0.25, steep));
  if (columns > 0.0) {
    float cell = 4.5 * (0.7 + 0.6 * cavernNoise(world / 37.0 + vec2(13.0, 7.0)));
    vec2 p = world / cell;
    vec2 base = floor(p), local = p - base;
    float first = 9.0, second = 9.0;
    vec2 winner = base;
    for (int i = 0; i < 9 + uLoopZero; i++) {
      vec2 delta = vec2(float(i % 3 - 1), float(i / 3 - 1));
      vec2 candidate = base + delta;
      float d = length(delta + cavernJitter(candidate, vec4(3.0, 17.0, 29.0, 5.0), 0.85, 0.075) - local);
      if (d < first) {
        second = first;
        first = d;
        winner = candidate;
      } else if (d < second) {
        second = d;
      }
    }
    float joint = 1.0 - sm(0.04, 0.12 + 1.2 * fp, (second - first) * 0.5 * cell);
    vec2 tilt = cavernJitter(winner, vec4(41.0, 3.0, 7.0, 59.0), 0.4, -0.2);
    float top = (0.9 + 0.2 * cavernHash(winner + vec2(11.0, 47.0))) * (0.88 + 0.24 * cavernDirectional(cavernUnit(vec3(tilt, 1.0))));
    shade *= rmix(1.0, top * (1.0 - 0.2 * joint), columns);
  }
  shade *= 1.0 - 0.45 * sm(0.35, 1.4, steep);
  return vec3(0.052, 0.056, 0.066) * shade + vec3(0.15, 0.16, 0.17) * rim;
}
