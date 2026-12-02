// The authored water pigments of this pixel, from the water-look words (look0, look1) of the Physical looks family.
// Same functions as waterLookNone.glsl, which Satellite's water passes take instead so they carry no look code.

bool waterLookOn() {
  return uWaterLookKind > 0;
}

vec3 waterLookSea() {
  uvec4 a = tLook0();
  return vec3(unpackHalf2x16(a.x), unpackHalf2x16(a.y).x);
}

vec3 waterLookEstuary() {
  uvec4 a = tLook0();
  return vec3(unpackHalf2x16(a.y).y, unpackHalf2x16(a.z));
}

vec3 waterLookFreshPigment() {
  uvec4 a = tLook0(), b = tLook1();
  return vec3(unpackHalf2x16(a.w), unpackHalf2x16(b.x).x);
}

vec3 waterLookSheet() {
  uvec4 b = tLook1();
  return vec3(unpackHalf2x16(b.x).y, unpackHalf2x16(b.y));
}
