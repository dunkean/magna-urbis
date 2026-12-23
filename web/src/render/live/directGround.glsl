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
// The crowns of bank trees overhang the water, which is drawn over this pass: 0 the opaque ground, 1 the ground with
// 1 - their cover in alpha (the retained grid, directCache.ts), 2 those crowns alone, premultiplied.
uniform int uDirectCrowns;

layout(location = 0) out vec4 oDirect;

void main() {
  float row = uDirectView.w > 0.0 ? uDirectView.w - gl_FragCoord.y : gl_FragCoord.y;
  vec2 world = uDirectView.xy + vec2(gl_FragCoord.x, row) * uDirectView.z;
  if (any(lessThan(world, uDirectMap.xy)) || any(greaterThan(world, uDirectMap.zw))) discard;
  float fp = uDirectView.z;
  Material m = materialDefault();
  float land = paperGround(world, fp, m.albedo, m.normal, m.height);
  // Plain wood marks under PAPER_MARK_FOOTPRINT, as the paper-marks pass draws them (scalloped marks stay baked).
  paperBankCrown = 0.0;
  if (land > 0.0 && uPaperSymbols == 1 && fp < PAPER_MARK_FOOTPRINT) {
    Occupation o = occAt(world);
    // A little past the wood's edge: crowns over the water and the shadows of its southeastern marks.
    if (paperWooded(o, fp + 6.0) && o.woods > -3.0) m.albedo = paperMarks(m.albedo, world, fp, paperMarkVisibility(fp));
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
  // The soft rim of a brush is mixed with the ground under it: only its body goes over the water.
  float crown = sm(0.35, 0.85, paperBankCrown);
  // The border cells of the retained grid keep their alpha for the map's edge.
  if (any(lessThan(world, uDirectMap.xy + 2.0 * fp)) || any(greaterThan(world, uDirectMap.zw - 2.0 * fp))) crown = 0.0;
  if (uDirectCrowns == 2) oDirect = vec4(rgb * crown, crown);
  else oDirect = vec4(rgb, uDirectCrowns == 1 ? 1.0 - crown : 1.0);
}
