// Word packing for the RGBA32UI pass intermediates. GLSL ES 3.00 has packHalf2x16 but no packUnorm4x8.

uint pk4(vec4 v) {
  uvec4 b = uvec4(floor(clamp(v, 0.0, 1.0) * 255.0 + 0.5));
  return b.x | b.y << 8 | b.z << 16 | b.w << 24;
}

vec4 upk4(uint w) {
  return vec4(uvec4(w, w >> 8, w >> 16, w >> 24) & 255u) / 255.0;
}
