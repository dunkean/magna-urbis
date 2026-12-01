// The packed LandGround intermediate: four RGBA32UI attachments (16 words), written by land-ground and read by land-paint and land-cover
// at the same pixel (samplers uLand0..3, declared by the assembler). Heights keep f32, colours and gradients half floats, unit shares 8-bit unorm (see B-passes.md).
void landPack(LandGround g, out uvec4 w0, out uvec4 w1, out uvec4 w2, out uvec4 w3) {
  // Outside the height grid every word is zero, which reads back as ao = 0 and so as outside.
  if (!g.inside) {
    w0 = w1 = w2 = w3 = uvec4(0u);
    return;
  }
  w0 = uvec4(floatBitsToUint(g.height), floatBitsToUint(g.landHeight), pk4(vec4(g.woods, g.beach, g.flats, g.water)), pk4(vec4(g.bare, g.wet, g.snow, g.grass)));
  w1 = uvec4(pk4(vec4(g.ao, g.tended, g.sand, g.roughness)), pk4(vec4(g.mineral, g.moisture / 4.0, g.regionalForest)), packHalf2x16(g.open.xy), packHalf2x16(vec2(g.open.z, g.closed.x)));
  w2 = uvec4(packHalf2x16(g.closed.yz), packHalf2x16(g.sediment.xy), packHalf2x16(vec2(g.sediment.z, g.micro.x)), packHalf2x16(g.micro.yz));
  w3 = uvec4(packHalf2x16(vec2(g.flr, g.temperature)), packHalf2x16(g.normal.xy), packHalf2x16(g.surfaceGradient), packHalf2x16(g.groundGradient));
}
