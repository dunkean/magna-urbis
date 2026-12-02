# Live WebGL2 compositor

Start at [compositor.ts](compositor.ts) and [contract.ts](contract.ts). The compositor owns the visible WebGL2 context, frame targets and submission fences. A layer owns the resources it creates on that context. Release them when the layer is removed and rebuild them for a new context generation.

Work slices advance preparation, then a presentation draws the available layers. The compositor uses actual GPU submissions to decide when another slice can run. [isolatedGroup.ts](isolatedGroup.ts) resolves groups that contribute pixels, with shared depth where the tilted scene needs it.

[groundLayer.ts](groundLayer.ts) requests bakes from [ground](../ground/README.md). [groundPages.ts](groundPages.ts) owns the tile pages. A successful current root can be presented while higher-resolution tiles catch up. The overview reads its miniature through [groundMiniature.ts](groundMiniature.ts).

[V2 display](../../v2/display/README.md) installs the layers and consumes their readiness events. [City](../city/README.md) and [world](../world/README.md) contribute town and tilted geometry. See [work pacing](../../../tests/render.workPacing.test.ts), [render targets](../../../tests/render.compositorTargets.test.ts) and [material ground](../../../tests/liveMaterialGround.test.ts) for the corresponding checks.

[Ground style authoring and qualification](../../../../docs/GROUND_STYLE_AUTHORING.md)
