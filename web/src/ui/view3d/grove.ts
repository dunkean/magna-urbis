/** Same vertex inputs as GROVE_INSTANCE_GLSL and the prefix of the shared building parameter buffer. */
export const BENCH_GROVE_WGSL = `
struct Frame {
  matrix: mat4x4<f32>,
  offset: vec3<f32>,
  exaggeration: f32,
  sectorOrigin: vec2<f32>,
}
@group(0) @binding(0) var<storage,read> frame: Frame;
struct Output {
  @location(0) n: vec3<f32>,
  @location(1) base: vec3<f32>,
  @location(2) facadePosition: vec3<f32>,
  @location(3) grainPosition: vec3<f32>,
  @location(4) @interpolate(flat) materialClass: f32,
  @location(5) @interpolate(flat) houseLayer: f32,
  @location(6) @interpolate(flat) extra: vec3<f32>,
  @location(7) houseUv: vec3<f32>,
  @location(8) roofEdge: vec3<f32>,
  @builtin(position) clip: vec4<f32>,
}
fn groveLocal(p: vec4<f32>, scale: vec4<f32>, phase: vec2<f32>) -> vec3<f32> {
  let c = p.x;
  let s = p.y;
  let root = select(1., 1. + .35 * ((4.*c*c*c-3.*c)*phase.x-(3.*s-4.*s*s*s)*phase.y), p.w == 0.);
  return vec3<f32>(p.xy * (p.z * scale.x * root) + scale.zw * p.w, p.w * scale.y);
}
@vertex fn main(@location(0) point: vec4<f32>, @location(1) a: vec4<f32>, @location(2) b: vec4<f32>, @location(3) c: vec4<f32>,
  @location(5) seat: vec4<f32>, @location(6) scale: vec4<f32>, @location(7) rootColor: vec4<f32>) -> Output {
  let p = groveLocal(point, scale, rootColor.xy) + seat.xyz;
  var normal = a.xyz;
  if (rootColor.w > .5) {
    let pa = groveLocal(a, scale, rootColor.xy);
    normal = normalize(cross(groveLocal(b, scale, rootColor.xy)-pa, groveLocal(c, scale, rootColor.xy)-pa)).xzy;
  }
  let ground = min(p.z, seat.w);
  let h = p.z - ground;
  let heightScale = select(frame.exaggeration, 1., h > .01);
  let n = normalize(vec3<f32>(normal.x, normal.y/heightScale, normal.z));
  let rgb = u32(rootColor.z);
  let base = vec3<f32>(f32((rgb >> 16u) & 255u), f32((rgb >> 8u) & 255u), f32(rgb & 255u)) / 255.;
  let facade = vec3<f32>(p.x+frame.sectorOrigin.x, h, p.y+frame.sectorOrigin.y);
  var clip = frame.matrix * vec4<f32>(vec3<f32>(p.x, h+ground*frame.exaggeration, p.y) + frame.offset, 1.);
  clip.z = (clip.z+clip.w)*.5;
  return Output(n, base, facade, vec3<f32>(p.x,h,p.y), 0., 0., vec3<f32>(0.), vec3<f32>(0.), vec3<f32>(1.), clip);
}`;
