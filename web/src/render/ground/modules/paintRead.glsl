// Reads the LandPaint words for land-cover (samplers uPaint0..1).

LandPaint paintUnpack(ivec2 pixel, LandGround g) {
  uvec4 w0 = texelFetch(uPaint0, pixel, 0), w1 = texelFetch(uPaint1, pixel, 0);
  LandPaint p;
  vec2 a = unpackHalf2x16(w0.x), b = unpackHalf2x16(w0.y), n = vec2(b.y, unpackHalf2x16(w0.z).x), t = unpackHalf2x16(w1.y);
  vec4 r = upk4(w0.w);
  p.material = materialDefault();
  p.material.albedo = vec3(a, b.x);
  p.material.normal = vec3(n, sqrt(max(1.0 - dot(n, n), 0.0)));
  p.material.height = g.height;
  p.material.snow = g.landHeight > 0.0 ? g.snow : 0.0;
  p.material.roughness = r.x;
  p.paint.on = t.y > 0.5;
  p.paint.target = vec3(unpackHalf2x16(w1.x), t.x);
  p.paint.opacity = r.y;
  p.paint.extraSnow = r.z;
  p.paint.orchard = r.w;
  p.paint.heath = unpackHalf2x16(w1.z).x;
  return p;
}
