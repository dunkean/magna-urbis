# Ground tile baking

Start at [registry.ts](registry.ts) to find the family selected for a material recipe, then read its list in [families/](families). [moduleRegistry.ts](moduleRegistry.ts) discovers named modules and [assemble.ts](assemble.ts) expands dependencies, inputs and explicit reads into shaders. [baker.ts](baker.ts) prepares source grids and module textures, builds the world fields and draws each tile into the caller's page.

```mermaid
flowchart LR
    recipe --> family --> module --> pass --> target --> root --> display
```

The baker uses the layer's WebGL2 context. The context owns the program cache, while the baker manages its references, uniforms, world fields, scratch storage and uploads. The live ground layer owns the final pages. The final pass writes albedo and canopy, normal and packed height, and liquid, ice, snow and roughness to three [RGBA8 planes](glsl/planes.glsl). Gutters supply neighbouring texels at tile edges so filtering and pass sampling stay continuous.

[V2 display](../../v2/display/README.md) supplies a revision's grids and recipe. The [live layer](../live/README.md) publishes the first usable root and presents refinements. Use [family selection](../../../tests/groundFamilies.test.ts), [assembly](../../../tests/groundAssemble.test.ts), [baker behaviour](../../../tests/groundBaker.test.ts) and [program budgets](../../../tests/groundProgramBudget.test.ts) to check those boundaries.

[Ground style authoring and qualification](../../../../docs/GROUND_STYLE_AUTHORING.md)
