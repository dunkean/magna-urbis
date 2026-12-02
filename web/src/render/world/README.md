# Tilted world

Start at [terrainMesh.ts](terrainMesh.ts) and [terrainShader.ts](terrainShader.ts) for the terrain surface and at [mapDrape.ts](mapDrape.ts) for map overlays projected onto it. [heights.ts](heights.ts) and [groundShape.ts](groundShape.ts) share terrain shaping with picking and building placement. [groundShapeTexture.ts](groundShapeTexture.ts) encodes those shapes for GPU sampling.

The world layers share the compositor's context, depth conventions and camera. Each layer owns its terrain, drape or volume allocations for that context generation. The drape keeps coarse coverage while finer tiles arrive, and [volumes.ts](volumes.ts) submits buildings and other raised geometry.

[V2 composed view](../../v2/display/composedView.ts) installs these layers and supplies the camera and retained world. [Live ground](../live/groundLayer.ts) supplies material pages and [city](../city/README.md) provides building products. Start with [shape coverage](../../../tests/world.groundShape.test.ts), [drape budget](../../../tests/world.drapeBudget.test.ts) and [building picking](../../../tests/world.buildingsPick.test.ts).

[Ground style authoring and qualification](../../../../docs/GROUND_STYLE_AUTHORING.md)
