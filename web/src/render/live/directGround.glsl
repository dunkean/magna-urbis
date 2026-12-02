// Direct paper ground (directGround.ts): the paper family's ground, plain marks and finish evaluated for each pixel of the target,
// then lit like lightMaterial's unlit and hillshade modes. No tile: the footprint is the target's own pixel, so the
// ramp, relief, grain and coast stay continuous at every zoom and pixel ratio.

// World x and y of the centre of pixel (0, 0) minus half a pixel, metres per pixel, and the row flip: row = w - y for
// a screen target (y down), row = y for a texture whose first row is north (the miniature).
uniform vec4 uDirectView;
// The map square (min x, min y, max x, max y): outside it the compositor's paper shows.
uniform vec4 uDirectMap;
// Sun direction and strength, 0 unlit / 1 hillshade (MaterialLight.mode), moonlight grade, lit or bare albedo.
uniform vec4 uDirectSun;
uniform int uDirectMode;
uniform bool uDirectNight;

layout(location = 0) out vec4 oDirect;

void main() {
  float row = uDirectView.w > 0.0 ? uDirectView.w - gl_FragCoord.y : gl_FragCoord.y;
  vec2 world = uDirectView.xy + vec2(gl_FragCoord.x, row) * uDirectView.z;
  if (any(lessThan(world, uDirectMap.xy)) || any(greaterThan(world, uDirectMap.zw))) discard;
  float fp = uDirectView.z;
  Material m = materialDefault();
  float land = paperGround(world, fp, m.albedo, m.normal, m.height);
  // Plain wood marks under PAPER_MARK_FOOTPRINT, as the paper-marks pass draws them (scalloped marks stay baked).
  if (land > 0.0 && uPaperSymbols == 1 && fp < PAPER_MARK_FOOTPRINT) {
    Occupation o = occAt(world);
    if (paperWooded(o, fp) && o.woods > 0.0) m.albedo = paperMarks(m.albedo, world, fp, paperMarkVisibility(fp));
  }
  if (land > 0.0) paperFinish(world, fp, land, m);
  // The baked planes hold unorm bytes: the same clamp keeps the lit colour identical.
  vec3 rgb = clamp(m.albedo, 0.0, 1.0);
  if (uDirectMode == 1) {
    vec3 sun = normalize(uDirectSun.xyz);
    float gain = clamp(1.0 + uDirectSun.w * (dot(m.normal, sun) - sun.z), 0.35, 1.35);
    rgb *= pow(gain, 1.0 / 2.2);
  }
  if (uDirectNight) rgb = moonlight(rgb);
  oDirect = vec4(rgb, 1.0);
}
