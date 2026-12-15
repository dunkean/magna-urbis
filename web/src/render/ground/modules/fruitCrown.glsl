// Intersecting tufts on a short branching trunk. Positions are relative to the crown
// centre, in units of its radii. The overhead bake and the 3D ray test use the same tufts.
vec4 fruitTuft(int i, vec2 phase) {
  // The local frame already rotates with the tree. Give each limb a
  // separate length and rise so the high point can fall on any side.
  vec3 variation = fract(vec3(phase, phase.x - phase.y) * vec3(7.23, 3.91, 4.77)
                        + float(i) * vec3(.382, .618, .754)) - .5;
  if (i == 0) return vec4(.36 * variation.xy, .28, .63 + .12 * variation.z);
  vec2 arm = i == 1 ? vec2(1.,0.) : i == 2 ? vec2(0.,1.) : i == 3 ? vec2(-1.,0.) : vec2(0.,-1.);
  vec2 offset = arm * (.44 + .16 * variation.x) + vec2(-arm.y, arm.x) * (.36 * variation.y);
  return vec4(offset, -.09 + .43 * variation.y, .51 + .19 * variation.z);
}
