// paper.rs bake_paper after the wood symbols: the cavern rock ink (CavernInk::rock) and the coast blend to the bare sheet.

uniform vec4 uPaperCavern; // rock ink rgb, 1 with a cavern ink (and a cave grid)
uniform int uPaperMinerals; // Minerals: 0 natural, 1 blue, 2 none

// CavernInk::rock's noise: detail fades out once the footprint reaches the feature scale.
float paperRockNoise(vec2 world, float fp, float scale, uint salt) {
  float detail = 1.0 - sm(0.6 * scale, 2.0 * scale, fp);
  return (2.0 * paperTexture(world, scale, uPaperSeed ^ salt) - 1.0) * detail;
}

// paper.rs CavernInk::rock
vec3 paperRock(vec2 world, float fp) {
  float coarse = paperRockNoise(world, fp, uPaperRock_coarseWavelength, uPaperRock_coarseSalt);
  float fracture = 1.0 - abs(paperRockNoise(world, fp, uPaperRock_fractureWavelength, uPaperRock_fractureSalt));
  float seam = paperRockNoise(world, fp, uPaperRock_seamWavelength, uPaperRock_seamSalt);
  float brightness = (coarse * 5.0 + fracture * 12.0 + seam * 9.0) / 255.0;
  float bed = paperRockNoise(world, fp, uPaperRock_bedWavelength, uPaperRock_bedSalt);
  float flecks = paperRockNoise(world, fp, uPaperRock_flecksWavelength, uPaperRock_flecksSalt);
  vec3 minerals = uPaperMinerals == 0 ? vec3(bed * 5.0 - flecks, flecks * 2.0, -bed * 4.0 + flecks * 2.0) : uPaperMinerals == 1 ? vec3(-bed, bed, 3.0 * bed) : vec3(0.0);
  return clamp(uPaperCavern.rgb + brightness + minerals / 255.0, 7.0 / 255.0, 48.0 / 255.0);
}

// The tail of bake_paper's closure on a land pixel (land > 0).
void paperFinish(vec2 world, float fp, float land, inout Material m) {
  const vec3 up = vec3(0.0, 0.0, 1.0);
  if (uPaperCavern.w > 0.0) {
    float rock = sm(0.42, 0.58, mCave(world));
    if (rock > 0.0) {
      m.albedo = paperMix(m.albedo, paperRock(world, fp), rock);
      m.normal = paperUnit(paperMix(m.normal, up, rock));
    }
  }
  if (land < 1.0) {
    m.albedo = paperMix(uPaperColor, m.albedo, land);
    m.normal = paperUnit(paperMix(up, m.normal, land));
  }
}
