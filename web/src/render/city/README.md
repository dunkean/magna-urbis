# Town rendering

Start at [live/townLayer.ts](live/townLayer.ts) for the overhead town and [gl/renderer.ts](gl/renderer.ts) for its retained vector geometry. [gl/triangulator.ts](gl/triangulator.ts) submits CPU triangulation jobs linked to the layer's lifetime. [gl/packs.ts](gl/packs.ts) uploads feature style tables, whose row layout is shared with the shaders.

The town layer prepares visible towns in slices and draws the usable products. [live/farRasters.ts](live/farRasters.ts) manages mipmapped roof textures for distant towns, with the vector product available when a roof texture is absent. Town-owned GL buffers, tables, instances and roof textures use the compositor's context and are released with their owners. [model/](model) supplies building geometry used for tilted views and picking.

[V2 town products](../../v2/display/townProducts.ts) determine what to retain. The [live compositor](../live/README.md) presents the layer, and [world](../world/README.md) seats and draws the tilted buildings. See [context lifetime](../../../tests/cityGlContext.test.ts), [worker settlement](../../../tests/cityGlTriangulator.test.ts) and [buffer layout](../../../tests/cityDisplayBuffers.test.ts).

[Ground style authoring and qualification](../../../../docs/GROUND_STYLE_AUTHORING.md)
