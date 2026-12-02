// No authored water look (Satellite's zoned water): the look hooks of the water passes fold away at compile time.

bool waterLookOn() {
  return false;
}

vec3 waterLookSea() {
  return vec3(0.0);
}

vec3 waterLookEstuary() {
  return vec3(0.0);
}

vec3 waterLookFreshPigment() {
  return vec3(0.0);
}

vec3 waterLookSheet() {
  return vec3(0.0);
}
