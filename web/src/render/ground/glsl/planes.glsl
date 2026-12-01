// Output of the final tile pass: the three RGBA8 ground planes of planes.rs encode().
layout(location = 0) out vec4 oPlane0;
layout(location = 1) out vec4 oPlane1;
layout(location = 2) out vec4 oPlane2;

// planes.rs unorm: quantize here so the RGBA8 attachment receives an exact byte whatever the driver's own rounding.
float unorm(float value) {
  return floor(clamp(value, 0.0, 1.0) * 255.0 + 0.5) / 255.0;
}

// planes.rs encode(); the 16-bit height goes big-endian into plane 1 blue/alpha.
void encodeMaterial(Material m) {
  float elevation = floor(clamp((m.height - uBakeHeight.x) / uBakeHeight.y, 0.0, 1.0) * 65535.0 + 0.5);
  float high = floor(elevation / 256.0);
  oPlane0 = vec4(unorm(m.albedo.r), unorm(m.albedo.g), unorm(m.albedo.b), unorm(m.canopy));
  oPlane1 = vec4(unorm(0.5 + 0.5 * m.normal.x), unorm(0.5 + 0.5 * m.normal.y), high / 255.0, (elevation - high * 256.0) / 255.0);
  oPlane2 = vec4(unorm(m.liquid), unorm(m.ice), unorm(m.snow), unorm(m.roughness));
}
