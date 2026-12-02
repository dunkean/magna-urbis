// variants/mod.rs Appearance of the Physical recipe as uniforms: one pass graph serves Satellite and its looks, and a look
// change re-binds uniforms. Kind: 0 none (Satellite), 1 Diagnostic, 2 Neural, 3 Multiscale, 4 PaperWash.
uniform int uPhysicalLookKind;
uniform int uPhysicalLookChannel; // Diagnostic: 0 substrate, 1 moisture, 2 vegetation, 3 snow
uniform int uPhysicalLookBrushes; // Multiscale forest brushes
uniform vec4 uPhysicalLookPaper; // PaperWash paper rgb and grain

// Neural and Multiscale replace the substrate and skip the occupation paint (land.rs variant_substrate).
bool lookVariantSubstrate() {
  return uPhysicalLookKind == 2 || uPhysicalLookKind == 3;
}

// land.rs woodland_appearance: Neural or brushed Multiscale over the forest floor keep the stand cover and land classes.
bool lookWoodland() {
  return uLandForest.x > 0.0 && (uPhysicalLookKind == 2 || (uPhysicalLookKind == 3 && uPhysicalLookBrushes != 0));
}

// land.rs physical_canopy: Satellite, or the paper wash over Nordic and Tropical forest floors.
bool lookPhysicalCanopy() {
  int z = zone();
  return uLandForest.x > 0.0 && (uPhysicalLookKind == 0 || (uPhysicalLookKind == 4 && (z == 3 || z == 9)));
}




// neural.rs macro_color (Neural with the stand woods, Multiscale with none).
vec3 lookMacro(vec3 open, vec3 closed, float woods, float flats, vec3 sediment, float beach, float tpi, float snow) {
  vec3 coast = mix(mix(mix(open, closed, woods), sediment * 0.9, flats), sediment, beach * 0.8);
  return mix(coast, vec3(0.94, 0.96, 0.97), snow) * (1.0 - 0.06 * sm(0.0, -0.12, tpi));
}
