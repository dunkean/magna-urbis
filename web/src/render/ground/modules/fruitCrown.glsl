// Intersecting tufts on a short branching trunk. Positions are relative to the crown
// centre, in units of its radii. The overhead bake and the 3D ray test use the same tufts.
vec4 fruitTuft(int i, vec2 phase) {
  if (i == 0) return vec4(0.13 * phase, 0.26, 0.69);
  // Unequal shoulders leave soft notches and an off-centre high point.
  vec2 arm = i == 1 ? vec2(1.,0.) : i == 2 ? vec2(0.,1.) : i == 3 ? vec2(-1.,0.) : vec2(0.,-1.);
  float along = dot(arm, phase), across = dot(vec2(-arm.y, arm.x), phase);
  vec2 offset = arm * (0.44 + 0.055 * along) + vec2(-arm.y, arm.x) * (0.12 * across);
  return vec4(offset, -0.12 + 0.21 * across, 0.53 + 0.085 * across - 0.04 * along);
}
