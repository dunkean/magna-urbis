// The packed LandPaint intermediate: two RGBA32UI words written by land-paint and read by land-cover (samplers uPaint0..1).
// Material height and snow are unchanged by paint and come from the LandGround words.

void paintPack(LandPaint p, out uvec4 w0, out uvec4 w1) {
  Material m = p.material;
  w0 = uvec4(packHalf2x16(m.albedo.xy), packHalf2x16(vec2(m.albedo.z, m.normal.x)), packHalf2x16(vec2(m.normal.y, 0.0)), pk4(vec4(m.roughness, p.paint.opacity, p.paint.extraSnow, p.paint.orchard)));
  w1 = uvec4(packHalf2x16(p.paint.target.xy), packHalf2x16(vec2(p.paint.target.z, p.paint.on ? 1.0 : 0.0)), packHalf2x16(vec2(p.paint.heath, 0.0)), 0u);
}
