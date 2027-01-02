/** Paving of the town streets in the stroke shader: the joints of each bond and the gutters, in metres along and across the street.
 * Each mark fades in as it grows past a pixel, so a street seen from afar is its colour alone. Bonds follow `PAVING_BONDS`. */
export const STREET_PAVING_GLSL = `
// Length and width of a stone, offset of every other row, strength of its joints.
const vec4 BOND[12] = vec4[12](
  vec4(1.0), vec4(0.20, 0.14, 0.5, 0.20), vec4(1.05, 0.68, 0.37, 0.24), vec4(0.24, 0.11, 0.5, 0.16),
  vec4(0.72, 0.72, 0.5, 0.30), vec4(0.17, 0.17, 0.5, 0.22), vec4(0.30, 40.0, 0.0, 0.34), vec4(0.24, 0.11, 0.5, 0.15),
  vec4(3.4, 2.6, 0.31, 0.05), vec4(2.4, 1.9, 0.5, 0.22), vec4(0.92, 0.7, 0.41, 0.0), vec4(2.4, 1.2, 0.0, 0.26));
// Distance to the nearest joint (m) and a number per stone.
vec2 bondCell(int bond, vec2 p, vec4 b) {
  if (bond == 4 || bond == 5) {
    vec2 q = p / b.xy, i = floor(q), near = vec2(9.0);
    float id = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 c = i + vec2(x, y);
      float h = hash(c);
      vec2 o = c + 0.5 + 0.34 * vec2(h - 0.5, hash(c + 17.3) - 0.5) * 2.0 - q;
      float r = dot(o, o);
      if (r < near.x) { near = vec2(r, near.x); id = h; } else near.y = min(near.y, r);
    }
    return vec2(0.5 * (sqrt(near.y) - sqrt(near.x)) * b.x, id);
  }
  float row = floor(p.y / b.y);
  float shift = b.z * (bond == 2 || bond == 8 || bond == 10 ? row + 0.7 * hash(vec2(row, 3.1)) : mod(row, 2.0));
  vec2 g = vec2(p.x / b.x + shift, p.y / b.y), e = min(fract(g), 1.0 - fract(g)) * b.xy;
  return vec2(min(e.x, e.y), hash(floor(g)));
}
vec3 streetPaving(vec3 ground, vec3 stone, uint bits, float along, float across, float hw, vec2 world, float snow) {
  int bond = int(bits & 15u), drain = int(bits >> 4u);
  float dirt = vnoise(world * 0.23), t = abs(across);
  // Dust of the place lies thicker along the walls and in patches.
  float laid = bond == 0 ? 0.0 : (1.0 - 0.8 * snow) * (0.97 - 0.26 * smoothstep(0.62, 1.0, t / hw) - 0.2 * smoothstep(0.45, 0.95, dirt));
  vec3 color = mix(ground, stone, laid);
  vec4 b = BOND[bond];
  vec2 p = vec2(along, across);
  if (bond == 7) {
    // A spine of long slabs, the brick on both sides.
    if (t < 0.55) { b = vec4(1.3, 1.1, 0.0, 0.28); p.y += 0.55; color *= 1.07; }
  }
  float small = min(b.x, b.y), seen = smoothstep(1.3, 3.4, small / uDevPx) * (1.0 - snow);
  if (bond > 0 && seen > 0.0) {
    vec2 c = bondCell(bond == 7 && t < 0.55 ? 9 : bond, p, b);
    float joint = 1.0 - smoothstep(0.008 + 0.03 * small, 0.02 + 0.05 * small + 0.7 * uDevPx, c.x);
    color *= 1.0 + seen * laid * ((bond == 11 ? 0.06 : 0.17) * (c.y - 0.5) - b.w * joint);
    if (bond == 10) color = mix(color, vec3(0.34, 0.40, 0.22), seen * 0.62 * (1.0 - smoothstep(0.03, 0.09 + uDevPx, c.x)));
  }
  if (drain == 1 && hw > 0.8) {
    float half_ = min(0.24, 0.16 * hw), line = 1.0 - smoothstep(half_, half_ + 0.1 + uDevPx, t);
    color *= 1.0 - 0.26 * line * smoothstep(1.0, 2.5, 2.0 * half_ / uDevPx);
  } else if (drain == 2 && hw > 1.6) {
    float line = 1.0 - smoothstep(0.13, 0.2 + uDevPx, abs(hw - t - 0.34));
    color *= 1.0 - 0.42 * line * smoothstep(0.8, 2.2, 0.36 / uDevPx);
    float curb = 1.0 - smoothstep(0.05, 0.1 + uDevPx, abs(hw - t - 0.62));
    color = mix(color, stone * 1.12, 0.5 * curb * laid * smoothstep(0.8, 2.2, 0.2 / uDevPx));
  } else if (drain == 3 && hw > 2.4) {
    float walk = clamp(0.24 * hw, 0.8, 2.6), on = smoothstep(-uDevPx, uDevPx, t + walk - hw) * smoothstep(1.0, 3.0, walk / uMpp);
    color = mix(color, mix(ground, stone, 0.6) * 1.14, 0.8 * on);
    color *= 1.0 - 0.34 * (1.0 - smoothstep(0.05, 0.14 + uDevPx, abs(hw - t - walk))) * smoothstep(1.0, 3.0, walk / uMpp);
  }
  return color;
}`;
