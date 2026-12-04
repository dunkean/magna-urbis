// The packed Holding: one RGBA32UI word set written by land-holding and read by land-paint (sampler uHolding0).

void holdingPack(Holding h, out uvec4 w0) {
  w0 = uvec4(packHalf2x16(h.color.xy), packHalf2x16(vec2(h.color.z, h.signedEdge)), packHalf2x16(h.slope), pk4(vec4(h.roughness, h.crop, h.hasCrop ? 1.0 : 0.0, 0.0)));
}
