// A leafy wood mark: its shadow on the sheet, then the crown. `local`: from the trunk, in crown radii.
vec3 paperCrown(vec3 color, int medium, int shape, int seed, vec2 local, vec3 fill, vec3 snow, float radius, float fp, float visible) {
  float pixel = fp / radius;
  vec3 shadow = drawnShadow(medium);
  DrawnHit hit;
  for (int part = 0; part < 2 + uLoopZero; part++) {
    hit = drawnAbove(shape, seed, part == 0 ? local - shadow.xy : local, pixel);
    if (part == 0) color = paperMix(color, uPaperInk, visible * shadow.z * hit.cover);
  }
  if (hit.cover <= 0.0) return color;
  vec3 crown = drawnPaint(hit, medium, seed, drawnForm(shape).y, drawnWash(medium, fill, uPaperInk), uPaperInk, uPaperColor, vec4(snow, uPaperSeason.z), DRAWN_SUN, pixel, radius);
  return paperMix(color, crown, visible * hit.cover);
}
