// The Season and ZoneArt resolved once per recipe (climate.ts), plus the LandInputs world constants.
// A season or style change re-binds these uniforms; nothing here recompiles.

uniform vec4 uClimateSeason; // date, broadleaf, thaw, rain
uniform vec4 uClimateYear; // winter_cooling, larch, wet, snow_patches
uniform vec4 uClimateWorld; // crown_snow, zone index (-1 for None), LandInputs temperature, rainfall
uniform vec3 uClimateHerb;
// Seed as two exact 16-bit halves: a float uniform cannot hold every u32.
uniform vec2 uClimateSeed;
// ZoneArt rows: forest, soil, sward, bare, canopy, wet, landforms, pavement, gravel, pan.
uniform vec4 uClimateArt[10];
uniform vec4 uClimateCrown; // broadleaf and needle radius, young and suppressed shares
uniform vec3 uClimateGiant; // share, crown widening; table of the stands (vegetation/species.ts standTable)

uint landSeed() {
  return uint(uClimateSeed.x) | uint(uClimateSeed.y) << 16;
}

// ClimateZone discriminant, -1 when the recipe has no zone.
int zone() {
  return int(uClimateWorld.y);
}

float temperature() {
  return uClimateWorld.z;
}

float rainfall() {
  return uClimateWorld.w;
}
