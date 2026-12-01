// Shared state of the water passes (water/mod.rs, water/winter.rs). Satellite's WaterInputs: natural water, no city water,
// no inlet raster, device pixel ratio 1, painted inland water from lakeCoverage, no authored WaterLook.
uniform vec4 uWaterSwitch; // visible, coastal (coast grid), sea in material, river mouths
uniform vec4 uWaterLakes; // painted inland water, lake field, procedural lake shore, lake drawdown
uniform vec4 uWaterFresh; // FreshWaterPalette seasonal rgb + weight
uniform vec3 uWaterReach;
uniform vec3 uWaterBed;
uniform vec4 uWaterCoast; // swell direction turn (cos, sin), wavelength, strength (0 = no surf)
uniform vec2 uWaterMap; // map width, dry bed through crowns
uniform vec4 uWaterClimate; // Winter: warmest, coldest, rainfall, phase
uniform vec4 uWaterIce; // thaw, sea ice potential (< 0 = none), coast snow, unused
// Seed as two exact 16-bit halves: a float uniform cannot hold every u32.
uniform vec2 uWaterSeed;

uint waterSeed() {
  return uint(uWaterSeed.x) | (uint(uWaterSeed.y) << 16);
}

// coast.rs sea_cover: the sea level crosses the pixel over its height ramp; zero without a coast or with the sea outside the material.
float waterSeaCover(LandSite s) {
  return uWaterSwitch.y > 0.0 && uWaterSwitch.z > 0.0 ? 1.0 - clamp(s.height / max(s.footprint * length(s.gradient), 1e-4) + 0.5, 0.0, 1.0) : 0.0;
}

float waterCrown(LandSite s) {
  return 1.0 - clamp(s.resolvedCrown, 0.0, 1.0);
}

// Winter::fresh_freeze: Winter::snow(altitude, false) through the fresh-water threshold.
float winterFreshFreeze(float altitude) {
  float cooling = 0.0065 * max(altitude, 0.0);
  float warm = uWaterClimate.x - cooling, cold = uWaterClimate.y - cooling;
  float retention = sm(0.12, 0.7, uWaterClimate.z / max(10.0 * (warm + cold) + 280.0, 120.0));
  return sm(0.52, 0.8, sm(2.0, -5.0, mix(cold, warm, uWaterClimate.w) + uWaterIce.x) * retention * (1.0 - sm(0.5, 0.8, uWaterClimate.w)));
}

float winterShelf(float freeze) {
  return 2.0 + 90.0 * freeze * freeze + 600.0 * sm(0.85, 1.0, freeze);
}

struct FreshIce {
  float freeze, channel, still, shore, edge;
};

float freshIceCoverage(FreshIce s) {
  float closed = sm(0.91, 0.99, s.freeze);
  return mix(max(closed, (1.0 - s.channel) * sm(0.0, 0.08, s.freeze)), max(closed, sm(-0.05, 0.05, s.freeze - 0.92 * s.shore)), s.still);
}

struct Fresh {
  float wet, depth, transmission, light, foam, inlet;
  FreshIce ice;
  float bank, fitRiver;
};

// The fresh-water stage's result, carried from the water-fresh pass to the later passes.
struct WaterFresh {
  bool touched; // false where apply() returns the land unchanged
  bool interior; // lake interior (Kind::Lake) rather than a river
  Fresh f;
  vec3 inland; // inland_base albedo after dry beds, bank damp and drawdown rings
  float lakeDistance; // LakeSite distance (m) for lake_surface
  float channelLiquid; // unfiltered channel liquid for the estuary mix
};

// Three RGBA32UI words: halves throughout (depths and distances in metres keep three significant digits), flags as bits.
void waterFreshPack(WaterFresh w, out uvec4 a, out uvec4 b, out uvec4 c) {
  Fresh f = w.f;
  a = uvec4(packHalf2x16(vec2(f.wet, f.depth)), packHalf2x16(vec2(f.transmission, f.light)), packHalf2x16(vec2(f.foam, f.inlet)), packHalf2x16(vec2(f.bank, f.fitRiver)));
  b = uvec4(packHalf2x16(vec2(f.ice.freeze, f.ice.channel)), packHalf2x16(vec2(f.ice.still, f.ice.shore)), packHalf2x16(vec2(f.ice.edge, w.channelLiquid)), uint(w.touched) | uint(w.interior) << 1);
  c = uvec4(packHalf2x16(w.inland.rg), packHalf2x16(vec2(w.inland.b, w.lakeDistance)), 0u, 0u);
}

WaterFresh waterFreshUnpack(uvec4 a, uvec4 b, uvec4 c) {
  vec2 a0 = unpackHalf2x16(a.x), a1 = unpackHalf2x16(a.y), a2 = unpackHalf2x16(a.z), a3 = unpackHalf2x16(a.w);
  vec2 b0 = unpackHalf2x16(b.x), b1 = unpackHalf2x16(b.y), b2 = unpackHalf2x16(b.z), c1 = unpackHalf2x16(c.y);
  Fresh f = Fresh(a0.x, a0.y, a1.x, a1.y, a2.x, a2.y, FreshIce(b0.x, b0.y, b1.x, b1.y, b2.x), a3.x, a3.y);
  return WaterFresh((b.w & 1u) != 0u, (b.w & 2u) != 0u, f, vec3(unpackHalf2x16(c.x), c1.x), c1.y, b2.y);
}

// Water::optical (sea 0, lake 1, river 2).
vec3 waterOptical(int kind, float depth, float cover, LandSite s) {
  bool sea = kind == 0;
  float m = s.mineral;
  vec3 mineral = mix(mix(vec3(0.19, 0.19, 0.175), vec3(0.39, 0.335, 0.27), sm(0.08, 0.35, m)), mix(vec3(0.68, 0.655, 0.57), vec3(0.49, 0.37, 0.285), sm(0.68, 0.94, m)), sm(0.34, 0.66, m));
  vec3 shallow = mix(mix(mineral * 0.65, vec3(0.2, 0.33, 0.24), sea ? sm(0.1, 0.9, s.sand) * sm(0.1, 1.0, s.moisture) : 0.5), vec3(0.12, 0.31, 0.32), 0.6);
  vec3 deep = sea ? mix(vec3(0.045, 0.16, 0.27), vec3(0.018, 0.065, 0.15), sm(150.0, 3000.0, depth)) : vec3(0.025, 0.12, 0.21);
  float optical = sea ? max(depth, 0.0) : kind == 1 ? clamp(depth, 2.5, 12.0) : max(depth, 2.5);
  float share = sea ? cover : 1.0;
  return mix(shallow, deep, 1.0 - exp(-optical * (sea ? 0.035 : 0.15) * max(share * share, 0.08)));
}
